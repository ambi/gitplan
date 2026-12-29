import type {
  PlanSettings,
  PlanStore,
  Project,
  SetupField,
  SetupPreview,
  Task,
} from "./plan";

type Failure =
  | "token"
  | "permissions"
  | "rate"
  | "network"
  | "repository"
  | "projectWrite"
  | "repositoryWrite"
  | "emptyRepository"
  | "fieldConflict"
  | "fieldLimit"
  | "config"
  | "setupChanged"
  | "writeRejected";

export type SetupStep = "file" | "field" | "readme";

export class GitHubError extends Error {
  constructor(
    readonly kind: Failure,
    readonly retryAt?: number,
    readonly step?: SetupStep,
    readonly field?: string,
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
        readme
        url
        viewerCanUpdate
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

const setupFields: readonly SetupField[] = [
  { name: "Start date", dataType: "DATE" },
  { name: "Target date", dataType: "DATE" },
  { name: "GP Dependencies", dataType: "TEXT" },
  { name: "GP Duration", dataType: "NUMBER" },
  { name: "GP Progress", dataType: "NUMBER" },
  {
    name: "GP Mode",
    dataType: "SINGLE_SELECT",
    options: ["asap", "alap", "manual"],
  },
  { name: "GP Constraint", dataType: "TEXT" },
  { name: "GP Deadline", dataType: "DATE" },
  { name: "GP Actual Finish", dataType: "DATE" },
];

const projectSetup = `
  query ProjectSetup($id: ID!, $after: String) {
    node(id: $id) {
      ... on ProjectV2 {
        readme
        viewerCanUpdate
        fields(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            ... on ProjectV2FieldCommon { name dataType }
            ... on ProjectV2SingleSelectField { options { name } }
          }
        }
      }
    }
  }
`;

const settingsRepository = `
  query SettingsRepository($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      nameWithOwner
      viewerPermission
      defaultBranchRef { name target { oid } }
    }
  }
`;

const settingsFile = `
  query SettingsFile($owner: String!, $name: String!, $expression: String!) {
    repository(owner: $owner, name: $name) {
      object(expression: $expression) {
        __typename
        ... on Blob { text isTruncated }
      }
    }
  }
`;

type ProjectField = {
  name: string;
  dataType: string;
  options?: { name: string }[];
};
type ProjectSetup = { readme: string | null; viewerCanUpdate: boolean };
type Repository = {
  nameWithOwner: string;
  viewerPermission: string | null;
  defaultBranchRef: {
    name: string;
    target: { oid: string };
  } | null;
};

const repositoryPattern = /^[a-z0-9-]+\/[a-z0-9_.-]+$/i;

function settingsPath(project: Project) {
  return `.gitplan/${encodeURIComponent(project.id)}/plan.json`;
}

function linkedRepository(readme: string, path: string) {
  const lines = readme
    .split(/\r?\n/)
    .filter((line) => line.startsWith("GitPlan:"));
  if (!lines.length) return undefined;
  const match = /^GitPlan: `([^/]+\/[^/]+)\/(.+)`$/.exec(lines[0]);
  if (
    lines.length !== 1 ||
    !match ||
    !repositoryPattern.test(match[1]) ||
    match[2] !== path
  ) {
    throw new GitHubError("config");
  }
  return match[1];
}

function parseSettings(contents: string, projectId: string): PlanSettings {
  let settings: Partial<PlanSettings> | null;
  try {
    settings = JSON.parse(contents);
  } catch {
    throw new GitHubError("config");
  }
  const { calendar, anchor, defaultRepository } = settings ?? {};
  if (
    settings?.version !== 1 ||
    settings.projectId !== projectId ||
    !defaultRepository ||
    typeof defaultRepository !== "string" ||
    !repositoryPattern.test(defaultRepository) ||
    !Array.isArray(calendar?.weekdays) ||
    !calendar.weekdays.every(
      (day) => Number.isInteger(day) && day >= 1 && day <= 7,
    ) ||
    !Array.isArray(calendar.holidays) ||
    !Array.isArray(calendar.workingDays) ||
    ![...calendar.holidays, ...calendar.workingDays].every(isDate) ||
    (anchor?.direction !== "from-start" &&
      anchor?.direction !== "from-finish") ||
    (anchor.date !== null && !isDate(anchor.date))
  ) {
    throw new GitHubError("config");
  }
  return { version: 1, projectId, calendar, anchor, defaultRepository };
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function initialSettings(projectId: string, repository: string): PlanSettings {
  return {
    version: 1,
    projectId,
    calendar: { weekdays: [1, 2, 3, 4, 5], holidays: [], workingDays: [] },
    anchor: { direction: "from-start", date: null },
    defaultRepository: repository,
  };
}

function missingFields(existing: ProjectField[]) {
  const missing = setupFields.filter((required) => {
    const matches = existing.filter(
      (field) => field.name.toLowerCase() === required.name.toLowerCase(),
    );
    if (!matches.length) return true;
    const [field] = matches;
    if (
      matches.length !== 1 ||
      field.name !== required.name ||
      field.dataType !== required.dataType ||
      required.options?.some(
        (name) => !field.options?.some((option) => option.name === name),
      )
    ) {
      throw new GitHubError(
        "fieldConflict",
        undefined,
        undefined,
        required.name,
      );
    }
    return false;
  });
  if (existing.length + missing.length > 50)
    throw new GitHubError("fieldLimit");
  return missing;
}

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
    variables: Record<string, unknown>,
    signal?: AbortSignal,
    step?: SetupStep,
    field?: string,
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
      throw new GitHubError("network", undefined, step, field);
    }
    if (!response.ok || body?.errors?.length || !body?.data) {
      const error = failure(response, body?.errors ?? []);
      if (!step) throw error;
      const kind =
        error.kind === "network" && body?.errors?.length
          ? "writeRejected"
          : error.kind;
      throw new GitHubError(kind, error.retryAt, step, field);
    }
    return body.data;
  }

  async function readProjectSetup(project: Project, signal?: AbortSignal) {
    let readme = "";
    const fields = await collectPages(async (after) => {
      const { node } = await request<{
        node: (ProjectSetup & { fields: Page<ProjectField> }) | null;
      }>(projectSetup, { id: project.id, after }, signal);
      if (!node?.fields || !node.viewerCanUpdate)
        throw new GitHubError("projectWrite");
      readme = node.readme ?? "";
      return node.fields;
    });
    return { fields, readme };
  }

  async function readSettingsRepository(
    repository: string,
    path: string,
    signal?: AbortSignal,
  ) {
    if (!repositoryPattern.test(repository))
      throw new GitHubError("repository");
    const [owner, name] = repository.split("/");
    const data = await request<{ repository: Repository | null }>(
      settingsRepository,
      { owner, name },
      signal,
    );
    const repo = data.repository;
    if (!repo) throw new GitHubError("permissions");
    const branch = repo.defaultBranchRef;
    if (!branch?.target.oid) throw new GitHubError("emptyRepository");
    // GitHub reports a missing Commit.file as a GraphQL error. Repository.object
    // returns null and resolves the path at the same commit we use for writes.
    const { repository: files } = await request<{
      repository: {
        object: { text?: string | null; isTruncated?: boolean } | null;
      } | null;
    }>(
      settingsFile,
      { owner, name, expression: `${branch.target.oid}:${path}` },
      signal,
    );
    if (!files) throw new GitHubError("permissions");
    const file = files.object;
    if (file && (typeof file.text !== "string" || file.isTruncated)) {
      throw new GitHubError("config");
    }
    return {
      repository: repo.nameWithOwner,
      permission: repo.viewerPermission,
      branch: branch.name,
      head: branch.target.oid,
      contents: file?.text ?? null,
    };
  }

  async function inspectSetup(
    project: Project,
    repository: string,
    signal?: AbortSignal,
  ) {
    const path = settingsPath(project);
    const [snapshot, storage] = await Promise.all([
      readProjectSetup(project, signal),
      readSettingsRepository(repository, path, signal),
    ]);
    const linked = linkedRepository(snapshot.readme, path);
    if (linked && linked.toLowerCase() !== storage.repository.toLowerCase()) {
      throw new GitHubError("setupChanged");
    }
    const fields = missingFields(snapshot.fields);
    const config =
      storage.contents === null
        ? initialSettings(project.id, storage.repository)
        : parseSettings(storage.contents, project.id);
    if (
      storage.contents === null &&
      (linked ||
        !["ADMIN", "MAINTAIN", "WRITE"].includes(storage.permission ?? ""))
    ) {
      throw new GitHubError(linked ? "config" : "repositoryWrite");
    }
    const preview: SetupPreview = {
      project,
      repository: storage.repository,
      branch: storage.branch,
      path,
      file: {
        contents: storage.contents ?? `${JSON.stringify(config, null, 2)}\n`,
        create: storage.contents === null,
      },
      readmeLine: linked ? null : `GitPlan: \`${storage.repository}/${path}\``,
      fields,
      reusedDates: setupFields
        .slice(0, 2)
        .filter((date) => !fields.includes(date))
        .map(({ name }) => name),
    };
    return { preview, storage, config };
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
      let projectInfo: (ProjectSetup & { url?: string }) | undefined;
      const items = await collectPages(async (after) => {
        const data = await request<{
          node?:
            | (ProjectSetup & { url?: string; items: Page<IssueItem> })
            | null;
        }>(projectItems, { id: project.id, after }, signal);
        if (!data.node?.items) throw new GitHubError("permissions");
        projectInfo ??= data.node;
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
      const path = settingsPath(project);
      const repository = linkedRepository(projectInfo?.readme ?? "", path);
      let settings: { repository: string; config: PlanSettings } | undefined;
      if (repository) {
        const stored = await readSettingsRepository(repository, path, signal);
        if (stored.contents === null) throw new GitHubError("config");
        settings = {
          repository: stored.repository,
          config: parseSettings(stored.contents, project.id),
        };
      }
      return {
        project,
        tasks,
        projectUrl: projectInfo?.url,
        canInitialize: projectInfo?.viewerCanUpdate ?? false,
        hasDrafts: items.some((item) => item.type === "DRAFT_ISSUE"),
        settings,
      };
    },

    async previewSetup(project, repository, signal) {
      return (await inspectSetup(project, repository, signal)).preview;
    },

    async initializePlan(approved, signal) {
      const { project, repository } = approved;
      const { preview, storage, config } = await inspectSetup(
        project,
        repository,
        signal,
      );
      if (
        preview.repository !== repository ||
        preview.branch !== approved.branch ||
        preview.file.contents !== approved.file.contents ||
        (preview.file.create && !approved.file.create) ||
        (preview.readmeLine && preview.readmeLine !== approved.readmeLine) ||
        preview.fields.some(
          (field) => !approved.fields.some(({ name }) => name === field.name),
        )
      ) {
        throw new GitHubError("setupChanged");
      }

      if (preview.file.create) {
        await request(
          `mutation SavePlanSettings($input: CreateCommitOnBranchInput!) {
            createCommitOnBranch(input: $input) { commit { oid } }
          }`,
          {
            input: {
              branch: {
                repositoryNameWithOwner: repository,
                refName: `refs/heads/${preview.branch}`,
              },
              expectedHeadOid: storage.head,
              message: { headline: "Initialize GitPlan settings" },
              fileChanges: {
                additions: [
                  {
                    path: preview.path,
                    contents: btoa(
                      Array.from(
                        new TextEncoder().encode(preview.file.contents),
                        (byte) => String.fromCharCode(byte),
                      ).join(""),
                    ),
                  },
                ],
              },
            },
          },
          signal,
          "file",
        );
      }
      for (const field of preview.fields) {
        await request(
          `mutation AddPlanField($input: CreateProjectV2FieldInput!) {
            createProjectV2Field(input: $input) { projectV2Field { ... on ProjectV2FieldCommon { name } } }
          }`,
          {
            input: {
              projectId: project.id,
              name: field.name,
              dataType: field.dataType,
              singleSelectOptions: field.options?.map((name) => ({
                name,
                color: "GRAY",
                description: "",
              })),
            },
          },
          signal,
          "field",
          field.name,
        );
      }

      const latest = await readProjectSetup(project, signal);
      const linked = linkedRepository(latest.readme, preview.path);
      if (
        missingFields(latest.fields).length ||
        (linked && linked.toLowerCase() !== repository.toLowerCase()) ||
        (!linked && !preview.readmeLine)
      ) {
        throw new GitHubError("setupChanged");
      }
      if (!linked && preview.readmeLine) {
        await request(
          `mutation SavePlanReadme($input: UpdateProjectV2Input!) {
            updateProjectV2(input: $input) { projectV2 { id } }
          }`,
          {
            input: {
              projectId: project.id,
              readme: latest.readme
                ? `${latest.readme}${latest.readme.endsWith("\n") ? "\n" : "\n\n"}${preview.readmeLine}`
                : preview.readmeLine,
            },
          },
          signal,
          "readme",
        );
      }
      return { repository, config };
    },
  };
}
