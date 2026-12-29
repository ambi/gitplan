import type { PlanStore, Project, Task } from "./plan";

type Failure = "token" | "permissions" | "rate" | "network";

export class GitHubError extends Error {
  constructor(
    readonly kind: Failure,
    readonly retryAt?: number,
  ) {
    super(kind);
  }
}

type Page<T> = {
  nodes: (T | null)[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

type IssueItem = {
  type: string;
  start?: { date?: string } | null;
  finish?: { date?: string } | null;
  content?: {
    __typename: string;
    id: string;
    title: string;
    number: number;
    repository: { nameWithOwner: string };
    parent: { id: string } | null;
    blockedBy: { nodes: ({ id: string } | null)[] };
  } | null;
};

type GraphQLError = { type?: string; message?: string };
type Envelope<T> = { data?: T; errors?: GraphQLError[] };

const projectFields = `
  projectsV2(first: 100, after: $after) {
    nodes { id title number }
    pageInfo { hasNextPage endCursor }
  }
`;

const personalProjects = `
  query PersonalProjects($after: String) {
    viewer { ${projectFields} }
  }
`;

const organizationProjects = `
  query OrganizationProjects($login: String!, $after: String) {
    organization(login: $login) { ${projectFields} }
  }
`;

const projectItems = `
  query ProjectItems($id: ID!, $after: String) {
    node(id: $id) {
      ... on ProjectV2 {
        items(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            type
            start: fieldValueByName(name: "Start date") {
              ... on ProjectV2ItemFieldDateValue { date }
            }
            finish: fieldValueByName(name: "Target date") {
              ... on ProjectV2ItemFieldDateValue { date }
            }
            content {
              __typename
              ... on Issue {
                id
                number
                title
                repository { nameWithOwner }
                parent { id }
                blockedBy(first: 50) { nodes { id } }
              }
            }
          }
        }
      }
    }
  }
`;

function retryTime(headers: Headers): number | undefined {
  const retryAfter = headers.get("retry-after");
  if (retryAfter) {
    const delay = Number(retryAfter);
    const time = Number.isFinite(delay)
      ? Date.now() + delay * 1000
      : Date.parse(retryAfter);
    if (Number.isFinite(time)) return time;
  }
  const reset = headers.get("x-ratelimit-reset");
  if (headers.get("x-ratelimit-remaining") === "0" && reset) {
    const time = Number(reset) * 1000;
    if (Number.isFinite(time)) return time;
  }
}

function failure(response: Response, errors: GraphQLError[]): GitHubError {
  if (
    response.status === 401 ||
    errors.some((error) => error.type === "UNAUTHORIZED")
  ) {
    return new GitHubError("token");
  }
  if (
    response.status === 429 ||
    (response.headers.get("retry-after") !== null && response.status === 403) ||
    response.headers.get("x-ratelimit-remaining") === "0" ||
    errors.some(
      (error) =>
        error.type === "RATE_LIMITED" ||
        /rate limit/i.test(error.message ?? ""),
    )
  ) {
    return new GitHubError("rate", retryTime(response.headers));
  }
  if (
    response.status === 403 ||
    response.status === 404 ||
    errors.some(
      (error) => error.type === "FORBIDDEN" || error.type === "NOT_FOUND",
    )
  ) {
    return new GitHubError("permissions");
  }
  return new GitHubError("network");
}

async function collectPages<T>(
  read: (after: string | null) => Promise<Page<T>>,
): Promise<T[]> {
  const nodes: T[] = [];
  const cursors = new Set<string>();
  let after: string | null = null;
  while (true) {
    const page = await read(after);
    for (const node of page.nodes) {
      if (node !== null) nodes.push(node);
    }
    if (!page.pageInfo.hasNextPage) return nodes;
    after = page.pageInfo.endCursor;
    if (!after || cursors.has(after)) throw new GitHubError("network");
    cursors.add(after);
  }
}

export function createGitHubStore(
  token: string,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
): PlanStore {
  async function request<T>(
    query: string,
    variables: Record<string, string | null>,
    signal?: AbortSignal,
  ): Promise<T> {
    let response: Response;
    let body: Envelope<T> | null;
    try {
      const timeout = AbortSignal.timeout(15_000);
      response = await send("https://api.github.com/graphql", {
        method: "POST",
        mode: "cors",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query, variables }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      body = (await response.json().catch(() => null)) as Envelope<T> | null;
    } catch {
      throw new GitHubError("network");
    }
    if (!response.ok || body?.errors?.length || !body?.data) {
      throw failure(response, body?.errors ?? []);
    }
    return body.data;
  }

  return {
    listProjects(organization, signal) {
      return collectPages(async (after) => {
        const data = await request<{
          viewer?: { projectsV2: Page<Project> };
          organization?: { projectsV2: Page<Project> } | null;
        }>(
          organization ? organizationProjects : personalProjects,
          organization ? { login: organization, after } : { after },
          signal,
        );
        const owner = organization ? data.organization : data.viewer;
        if (!owner) throw new GitHubError("permissions");
        return owner.projectsV2;
      });
    },

    async readPlan(project, signal) {
      const items = await collectPages(async (after) => {
        const data = await request<{
          node?: { items: Page<IssueItem> } | null;
        }>(projectItems, { id: project.id, after }, signal);
        if (!data.node?.items) throw new GitHubError("permissions");
        return data.node.items;
      });

      const tasks = new Map<string, Task>();
      for (const item of items) {
        if (item.type === "REDACTED") throw new GitHubError("permissions");
        if (item.type !== "ISSUE") continue;
        const issue = item.content;
        if (issue?.__typename !== "Issue") throw new GitHubError("permissions");
        tasks.set(issue.id, {
          id: issue.id,
          title: issue.title,
          number: issue.number,
          repository: issue.repository.nameWithOwner,
          parent: issue.parent?.id,
          blockedBy: issue.blockedBy.nodes.flatMap((node) =>
            node ? [node.id] : [],
          ),
          start: item.start?.date,
          finish: item.finish?.date,
        });
      }
      return { project, tasks };
    },
  };
}
