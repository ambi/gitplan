import {
  type IssueIdentity,
  legacyDateNames,
  type PlanDates,
  type PlanSettings,
  type PlanStore,
  plannedDateNames,
  type Project,
  type SetupField,
  type SetupPreview,
  type Task,
  type TaskWrite,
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
  | "sameDateField"
  | "fieldConflict"
  | "fieldLimit"
  | "config"
  | "setupChanged"
  | "writeRejected"
  | "creationUncertain";

export type SetupStep = "file" | "field" | "readme" | "issue";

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
  id?: string;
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
  query ProjectItems($id: ID!, $after: String, $start: String!, $finish: String!) {
    node(id: $id) {
      ... on ProjectV2 {
        items(first: 100, after: $after, orderBy: {field: POSITION, direction: ASC}) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            type
            start: fieldValueByName(name: $start) {
              ... on ProjectV2ItemFieldDateValue { date }
            }
            finish: fieldValueByName(name: $finish) {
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

const taskFields: readonly (SetupField & { legacy: string })[] = [
  {
    name: "GitPlan Dependency Type and Lag",
    dataType: "TEXT",
    legacy: "GP Dependencies",
  },
  { name: "Duration (workdays)", dataType: "NUMBER", legacy: "GP Duration" },
  { name: "Progress (%)", dataType: "NUMBER", legacy: "GP Progress" },
  {
    name: "Scheduling Mode",
    dataType: "SINGLE_SELECT",
    options: ["asap", "alap", "manual"],
    legacy: "GP Mode",
  },
  {
    name: "GitPlan Schedule Constraints",
    dataType: "TEXT",
    legacy: "GP Constraint",
  },
  { name: "Deadline", dataType: "DATE", legacy: "GP Deadline" },
  { name: "Actual Finish", dataType: "DATE", legacy: "GP Actual Finish" },
];

const reservedDateNames = new Set(
  taskFields
    .filter(({ dataType }) => dataType === "DATE")
    .flatMap(({ name, legacy }) => [name.toLowerCase(), legacy.toLowerCase()]),
);

const projectSetup = `
  query ProjectSetup($id: ID!, $after: String) {
    viewer { id }
    node(id: $id) {
      ... on ProjectV2 {
        readme
        url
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
type ProjectSetup = {
  readme: string | null;
  url?: string;
  viewerCanUpdate: boolean;
};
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
  const { calendar, anchor, defaultRepository, dateFields } = settings ?? {};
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
    (anchor.date !== null && !isDate(anchor.date)) ||
    (dateFields !== undefined &&
      (typeof dateFields?.start !== "string" ||
        !dateFields.start ||
        typeof dateFields?.finish !== "string" ||
        !dateFields.finish ||
        dateFields.start.toLowerCase() === dateFields.finish.toLowerCase()))
  ) {
    throw new GitHubError("config");
  }
  return {
    ...settings,
    version: 1,
    projectId,
    calendar,
    anchor,
    defaultRepository,
    dateFields,
  };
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

function requiredFields(
  existing: ProjectField[],
  dates: PlanDates,
): SetupField[] {
  return [
    { name: dates.start, dataType: "DATE" },
    { name: dates.finish, dataType: "DATE" },
    ...taskFields.map(({ legacy, ...field }) => {
      const hasNewName = existing.some(
        ({ name }) => name.toLowerCase() === field.name.toLowerCase(),
      );
      const hasOldName = existing.some(({ name }) => name === legacy);
      return hasNewName || !hasOldName ? field : { ...field, name: legacy };
    }),
  ];
}

function missingFields(existing: ProjectField[], requiredFields: SetupField[]) {
  const missing = requiredFields.filter((required) => {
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

const issueIdentity = "id number repository { nameWithOwner }";
type WrittenIssue = {
  id: string;
  number: number;
  repository: { nameWithOwner: string };
};

function creationMarker(id: string) {
  return `<!-- gitplan-task:${id} -->`;
}

function writtenIssue(issue: WrittenIssue): IssueIdentity {
  return {
    id: issue.id,
    number: issue.number,
    repository: issue.repository.nameWithOwner,
  };
}

function taskMutation(change: TaskWrite) {
  switch (change.kind) {
    case "add":
      return {
        field: "addProjectV2ItemById",
        inputType: "AddProjectV2ItemByIdInput",
        input: { projectId: change.project, contentId: change.issue },
        selection:
          "item { id content { ... on Issue { title parent { id } } } }",
      };
    case "remove":
      return {
        field: "deleteProjectV2Item",
        inputType: "DeleteProjectV2ItemInput",
        input: { projectId: change.project, itemId: change.item },
        selection: "deletedItemId",
      };
    case "rename":
      return {
        field: "updateIssue",
        inputType: "UpdateIssueInput",
        input: { id: change.issue, title: change.title },
        selection: "issue { id }",
      };
    case "link":
      return {
        field: "addSubIssue",
        inputType: "AddSubIssueInput",
        input: {
          issueId: change.parent,
          subIssueId: change.issue,
          replaceParent: true,
        },
        selection: "issue { id }",
      };
    case "unlink":
      return {
        field: "removeSubIssue",
        inputType: "RemoveSubIssueInput",
        input: { issueId: change.parent, subIssueId: change.issue },
        selection: "issue { id }",
      };
    case "orderRoot":
      return {
        field: "updateProjectV2ItemPosition",
        inputType: "UpdateProjectV2ItemPositionInput",
        input: {
          projectId: change.project,
          itemId: change.item,
          afterId: change.after,
        },
        selection: "clientMutationId",
      };
    case "orderChild":
      return {
        field: "reprioritizeSubIssue",
        inputType: "ReprioritizeSubIssueInput",
        input: {
          issueId: change.parent,
          subIssueId: change.issue,
          afterId: change.after,
          beforeId: change.before,
        },
        selection: "issue { id }",
      };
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
        error.kind === "network" &&
        body?.errors?.length &&
        (!query.includes("mutation WbsCreateIssue") ||
          body.errors.every(
            ({ type }) =>
              type === "UNPROCESSABLE" || type === "VALIDATION_FAILED",
          ))
          ? "writeRejected"
          : error.kind;
      throw new GitHubError(kind, error.retryAt, step, field);
    }
    return body.data;
  }

  async function readProjectSetup(project: Project, signal?: AbortSignal) {
    let info: ProjectSetup | undefined;
    let viewerId: string | undefined;
    const fields = await collectPages(async (after) => {
      const { node, viewer } = await request<{
        viewer?: { id: string };
        node: (ProjectSetup & { fields: Page<ProjectField> }) | null;
      }>(projectSetup, { id: project.id, after }, signal);
      if (!node?.fields) throw new GitHubError("permissions");
      info ??= node;
      viewerId ??= viewer?.id;
      return node.fields;
    });
    return {
      fields,
      readme: info?.readme ?? "",
      url: info?.url,
      viewerCanUpdate: info?.viewerCanUpdate ?? false,
      viewerId,
    };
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
    dateSelection: PlanDates,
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
    if (!snapshot.viewerCanUpdate) throw new GitHubError("projectWrite");

    const dateFields: PlanDates = {
      start: dateSelection.start || plannedDateNames.start,
      finish: dateSelection.finish || plannedDateNames.finish,
    };
    if (
      dateFields.start.toLowerCase() === dateFields.finish.toLowerCase() ||
      Object.values(dateFields).some((name) =>
        reservedDateNames.has(name.toLowerCase()),
      )
    ) {
      throw new GitHubError("sameDateField");
    }
    for (const name of Object.values(dateSelection)) {
      if (
        name &&
        !snapshot.fields.some(
          (field) => field.name === name && field.dataType === "DATE",
        )
      ) {
        throw new GitHubError("setupChanged");
      }
    }
    const required = requiredFields(snapshot.fields, dateFields);
    const fields = missingFields(snapshot.fields, required);
    const previous = storage.contents;
    if (linked && previous === null) throw new GitHubError("config");
    const stored =
      previous === null
        ? initialSettings(project.id, storage.repository)
        : parseSettings(previous, project.id);
    const sameDates =
      stored.dateFields?.start === dateFields.start &&
      stored.dateFields.finish === dateFields.finish;
    if (linked && !sameDates) throw new GitHubError("setupChanged");
    if (
      !sameDates &&
      !["ADMIN", "MAINTAIN", "WRITE"].includes(storage.permission ?? "")
    ) {
      throw new GitHubError("repositoryWrite");
    }
    const config = { ...stored, dateFields };
    const contents =
      sameDates && previous !== null
        ? previous
        : `${JSON.stringify(config, null, 2)}\n`;
    const preview: SetupPreview = {
      project,
      repository: storage.repository,
      branch: storage.branch,
      path,
      file: { contents, previous },
      readmeLine: linked ? null : `GitPlan: \`${storage.repository}/${path}\``,
      fields,
      dateSelection,
      dateFields,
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
      const snapshot = await readProjectSetup(project, signal);
      const path = settingsPath(project);
      const repository = linkedRepository(snapshot.readme, path);
      const availableDateFields = snapshot.fields
        .filter(
          ({ dataType, name }) =>
            dataType === "DATE" && !reservedDateNames.has(name.toLowerCase()),
        )
        .map(({ name }) => name);
      let settings: { repository: string; config: PlanSettings } | undefined;
      if (repository) {
        const stored = await readSettingsRepository(repository, path, signal);
        if (stored.contents === null) throw new GitHubError("config");
        settings = {
          repository: stored.repository,
          config: parseSettings(stored.contents, project.id),
        };
      }
      const dates = settings
        ? (settings.config.dateFields ?? legacyDateNames)
        : {
            start: availableDateFields.includes(plannedDateNames.start)
              ? plannedDateNames.start
              : legacyDateNames.start,
            finish: availableDateFields.includes(plannedDateNames.finish)
              ? plannedDateNames.finish
              : legacyDateNames.finish,
          };
      const items = await collectPages(async (after) => {
        const data = await request<{
          node?: { items: Page<IssueItem> } | null;
        }>(projectItems, { id: project.id, after, ...dates }, signal);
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
          itemId: item.id,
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
      const parents = new Set<string>();
      for (const task of tasks.values()) {
        if (task.parent && tasks.has(task.parent)) parents.add(task.parent);
      }
      const ordered = new Map<string, Task>();
      const parentIds = [...parents];
      for (
        let offset = 0;
        snapshot.viewerId && offset < parentIds.length;
        offset += 25
      ) {
        const { nodes } = await request<{
          nodes: ({
            id: string;
            subIssues: { nodes: ({ id: string } | null)[] };
          } | null)[];
        }>(
          `query WbsChildOrder($ids: [ID!]!) {
            nodes(ids: $ids) { ... on Issue { id subIssues(first: 100) { nodes { id } } } }
          }`,
          { ids: parentIds.slice(offset, offset + 25) },
          signal,
        );
        for (const parent of nodes) {
          for (const child of parent?.subIssues.nodes ?? []) {
            const task = child && tasks.get(child.id);
            if (task && task.parent === parent?.id) ordered.set(task.id, task);
          }
        }
      }
      for (const [id, task] of tasks) ordered.set(id, task);
      return {
        project,
        tasks: ordered,
        viewerId: snapshot.viewerId,
        projectUrl: snapshot.url,
        canInitialize: snapshot.viewerCanUpdate,
        availableDateFields,
        hasDrafts: items.some((item) => item.type === "DRAFT_ISSUE"),
        settings,
      };
    },

    async createIssue(task, signal) {
      const [owner, name] = task.repository.split("/");
      const { repository } = await request<{
        repository: { id: string } | null;
      }>(
        `query WbsIssueRepository($owner: String!, $name: String!) {
          repository(owner: $owner, name: $name) { id }
        }`,
        { owner, name },
        signal,
      );
      if (!repository) throw new GitHubError("permissions");
      const { createIssue } = await request<{
        createIssue: { issue: WrittenIssue | null } | null;
      }>(
        `mutation WbsCreateIssue($input: CreateIssueInput!) {
          createIssue(input: $input) { issue { ${issueIdentity} } }
        }`,
        {
          input: {
            repositoryId: repository.id,
            title: task.title,
            body: creationMarker(task.id),
          },
        },
        signal,
        "issue",
      ).catch((error: unknown) => {
        if (error instanceof GitHubError && error.kind === "network") {
          throw new GitHubError("creationUncertain");
        }
        throw error;
      });
      if (!createIssue?.issue) throw new GitHubError("creationUncertain");
      return writtenIssue(createIssue.issue);
    },

    async findCreatedIssue(task, signal) {
      const [owner, name] = task.repository.split("/");
      let after: string | null = null;
      const cursors = new Set<string>();
      while (true) {
        const result: {
          repository: { issues: Page<WrittenIssue & { body: string }> } | null;
        } = await request(
          `query WbsFindCreatedIssue($owner: String!, $name: String!, $after: String) {
              repository(owner: $owner, name: $name) {
                issues(first: 100, after: $after, orderBy: {field: CREATED_AT, direction: DESC}) {
                  nodes { ${issueIdentity} body }
                  pageInfo { hasNextPage endCursor }
                }
              }
            }`,
          { owner, name, after },
          signal,
        );
        if (!result.repository) throw new GitHubError("permissions");
        const { nodes, pageInfo } = result.repository.issues;
        const match = nodes.find((issue) =>
          issue?.body.includes(creationMarker(task.id)),
        );
        if (match) return writtenIssue(match);
        if (!pageInfo.hasNextPage) return undefined;
        after = pageInfo.endCursor;
        if (!after || cursors.has(after)) throw new GitHubError("network");
        cursors.add(after);
      }
    },

    async writeTask(change, signal) {
      const { field, inputType, input, selection } = taskMutation(change);
      const result = await request<
        Record<
          string,
          {
            item?: {
              id: string;
              content?: { title?: string; parent?: { id: string } };
            };
          } | null
        >
      >(
        `mutation WbsWriteTask($input: ${inputType}!) {
          ${field}(input: $input) { ${selection} }
        }`,
        { input },
        signal,
        "issue",
      );
      const written = result[field];
      if (!written) throw new GitHubError("network");
      if (change.kind === "add" && !written.item?.id)
        throw new GitHubError("network");
      return written.item
        ? {
            itemId: written.item.id,
            parent: written.item.content?.parent?.id,
            title: written.item.content?.title,
          }
        : undefined;
    },

    async previewSetup(project, repository, dateSelection, signal) {
      return (await inspectSetup(project, repository, dateSelection, signal))
        .preview;
    },

    async initializePlan(approved, signal) {
      const { project, repository } = approved;
      const { preview, storage, config } = await inspectSetup(
        project,
        repository,
        approved.dateSelection,
        signal,
      );
      if (
        preview.repository !== repository ||
        preview.branch !== approved.branch ||
        preview.file.contents !== approved.file.contents ||
        (preview.file.previous !== approved.file.previous &&
          preview.file.previous !== approved.file.contents) ||
        (preview.readmeLine && preview.readmeLine !== approved.readmeLine) ||
        preview.fields.some(
          (field) => !approved.fields.some(({ name }) => name === field.name),
        )
      ) {
        throw new GitHubError("setupChanged");
      }

      if (preview.file.previous !== preview.file.contents) {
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
        missingFields(
          latest.fields,
          requiredFields(latest.fields, preview.dateFields),
        ).length ||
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
