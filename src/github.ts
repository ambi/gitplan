import { baselineId, captureBaseline, parseBaseline } from "./baseline";
import { isDate } from "./dates";
import { committedPlanKey, parseLeveling } from "./leveling";
import {
  type Assignee,
  type IssueIdentity,
  legacyDateNames,
  type Plan,
  type PlanDates,
  type PlanSettings,
  type PlanStore,
  plannedDateNames,
  type Project,
  type ResourceSetup,
  type ScheduleField,
  type SetupField,
  type SetupPreview,
  type Task,
  type TaskWrite,
} from "./plan";
import { parseResources } from "./resources";
import {
  decodeConstraints,
  decodeDependencies,
  sameValue,
} from "./schedule-fields";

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
  | "resourceVisibility"
  | "resourceSettings"
  | "planningVisibility"
  | "levelingChanged"
  | "baselineChanged"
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
  duration?: { number?: number } | null;
  mode?: { name?: string } | null;
  dependencyText?: { text?: string } | null;
  constraintText?: { text?: string } | null;
  deadline?: { date?: string } | null;
  actualFinish?: { date?: string } | null;
  progress?: { number?: number } | null;
  resourceAssignments?: { text?: string } | null;
  effortMinutes?: { number?: number } | null;
  content?: {
    __typename: string;
    id: string;
    title: string;
    bodyText?: string;
    state?: string;
    stateReason?: string | null;
    closedAt?: string | null;
    assignees?: { nodes: (Assignee | null)[] };
    number: number;
    repository: { nameWithOwner: string; isPrivate?: boolean };
    parent: { id: string } | null;
    blockedBy: {
      nodes: ({
        id: string;
        number?: number;
        repository?: { nameWithOwner: string };
      } | null)[];
    };
  } | null;
};

type GraphQLError = {
  type?: string;
  message?: string;
  path?: (string | number)[];
};
type Envelope<T> = { data?: T; errors?: GraphQLError[] };

const projectFields = `
  projectsV2(first: 100, after: $after) {
    nodes { id title number }
    pageInfo { hasNextPage endCursor }
  }
`;

const personalProjects = `
  query PersonalProjects($after: String) {
    viewer { id ${projectFields} }
  }
`;

const organizationProjects = `
  query OrganizationProjects($login: String!, $after: String) {
    viewer { id }
    organization(login: $login) { id ${projectFields} }
  }
`;

const projectItems = `
  query ProjectItems(
    $id: ID!, $after: String, $start: String!, $finish: String!, $duration: String!,
    $mode: String!, $dependencyText: String!, $constraintText: String!,
    $deadline: String!, $actualFinish: String!, $progress: String!,
    $resourceAssignments: String!, $effortMinutes: String!, $r2: Boolean!
  ) {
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
            duration: fieldValueByName(name: $duration) { ... on ProjectV2ItemFieldNumberValue { number } }
            mode: fieldValueByName(name: $mode) { ... on ProjectV2ItemFieldSingleSelectValue { name } }
            dependencyText: fieldValueByName(name: $dependencyText) { ... on ProjectV2ItemFieldTextValue { text } }
            constraintText: fieldValueByName(name: $constraintText) { ... on ProjectV2ItemFieldTextValue { text } }
            deadline: fieldValueByName(name: $deadline) { ... on ProjectV2ItemFieldDateValue { date } }
            actualFinish: fieldValueByName(name: $actualFinish) { ... on ProjectV2ItemFieldDateValue { date } }
            progress: fieldValueByName(name: $progress) { ... on ProjectV2ItemFieldNumberValue { number } }
            resourceAssignments: fieldValueByName(name: $resourceAssignments) @include(if: $r2) { ... on ProjectV2ItemFieldTextValue { text } }
            effortMinutes: fieldValueByName(name: $effortMinutes) @include(if: $r2) { ... on ProjectV2ItemFieldNumberValue { number } }
            content {
              __typename
              ... on Issue {
                id
                number
                title
                bodyText
                state
                stateReason
                closedAt
                assignees(first: 10) { nodes { id login } }
                repository { nameWithOwner isPrivate @include(if: $r2) }
                parent { id }
                blockedBy(first: 50) { nodes { id number repository { nameWithOwner } } }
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

const resourceField = {
  name: "GitPlan Resource Assignments",
  dataType: "TEXT",
} as const;
const effortField = {
  name: "GitPlan Effort (minutes)",
  dataType: "NUMBER",
} as const;
const resourceFields = [resourceField, effortField];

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
            ... on ProjectV2FieldCommon { id name dataType }
            ... on ProjectV2SingleSelectField { options { id name } }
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
      visibility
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
  id?: string;
  name: string;
  dataType: string;
  options?: { id?: string; name: string }[];
};
type ProjectSetup = {
  readme: string | null;
  url?: string;
  viewerCanUpdate: boolean;
};
type Repository = {
  nameWithOwner: string;
  viewerPermission: string | null;
  visibility?: ResourceSetup["visibility"];
  defaultBranchRef: {
    name: string;
    target: { oid: string };
  } | null;
};

const repositoryPattern = /^[a-z0-9-]+\/[a-z0-9_.-]+$/i;

function settingsPath(project: Project) {
  return `.gitplan/${encodeURIComponent(project.id)}/plan.json`;
}

const resourcesPath = (project: Project) =>
  settingsPath(project).replace(/plan\.json$/, "resources.json");
const levelingPath = (project: Project) =>
  settingsPath(project).replace(/plan\.json$/, "leveling.json");
const baselinePath = (project: Project) =>
  settingsPath(project).replace(/plan\.json$/, "baselines");

export function settingsLocation({
  project,
  settings,
}: Pick<Plan, "project" | "settings">) {
  if (!settings) return undefined;
  const { repository } = settings;
  const path = settingsPath(project);
  // The path contains an escaped project ID, so its percent signs need escaping.
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return {
    repository,
    path,
    url: `https://github.com/${repository}/blob/HEAD/${encoded}`,
  };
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
    (settings?.version !== 1 && settings?.version !== 2) ||
    settings.projectId !== projectId ||
    !defaultRepository ||
    typeof defaultRepository !== "string" ||
    !repositoryPattern.test(defaultRepository) ||
    !Array.isArray(calendar?.weekdays) ||
    !calendar.weekdays.every(
      (day) => Number.isInteger(day) && day >= 1 && day <= 7,
    ) ||
    !Array.isArray(calendar.holidays) ||
    (calendar.companyHolidays !== undefined &&
      (!Array.isArray(calendar.companyHolidays) ||
        !calendar.companyHolidays.every(isDate))) ||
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
    version: settings.version,
    projectId,
    calendar,
    anchor,
    defaultRepository,
    dateFields,
  };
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
    case "addDependency":
    case "removeDependency": {
      const add = change.kind === "addDependency";
      return {
        field: add ? "addBlockedBy" : "removeBlockedBy",
        inputType: add ? "AddBlockedByInput" : "RemoveBlockedByInput",
        input: { issueId: change.issue, blockingIssueId: change.predecessor },
        selection: "issue { id }",
      };
    }
    case "scheduleField":
      return {
        field: change.value
          ? "updateProjectV2ItemFieldValue"
          : "clearProjectV2ItemFieldValue",
        inputType: change.value
          ? "UpdateProjectV2ItemFieldValueInput"
          : "ClearProjectV2ItemFieldValueInput",
        input: {
          projectId: change.project,
          itemId: change.item,
          fieldId: change.field,
          value: change.value,
        },
        selection: "projectV2Item { id }",
      };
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
    case "issueStatus": {
      const reopen = change.status === "open";
      return {
        field: reopen ? "reopenIssue" : "closeIssue",
        inputType: reopen ? "ReopenIssueInput" : "CloseIssueInput",
        input: reopen
          ? { issueId: change.issue }
          : {
              issueId: change.issue,
              stateReason: "COMPLETED",
            },
        selection: "issue { id }",
      };
    }
    case "setAssignees":
      return {
        field: "updateIssue",
        inputType: "UpdateIssueInput",
        input: {
          id: change.issue,
          assigneeIds: change.assignees.map(({ id }) => id),
        },
        selection: "issue { id }",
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
    allowMissingIssueNodes = false,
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
    const nodes = allowMissingIssueNodes
      ? (body?.data as { nodes?: unknown[] } | undefined)?.nodes
      : undefined;
    const errors = body?.errors ?? [];
    const missingNodesOnly =
      Array.isArray(nodes) &&
      errors.every(
        ({ type, path }) =>
          (type === "NOT_FOUND" || type === "FORBIDDEN") &&
          path?.length === 2 &&
          path[0] === "nodes" &&
          typeof path[1] === "number" &&
          nodes[path[1]] === null,
      );
    if (
      !response.ok ||
      (errors.length > 0 && !missingNodesOnly) ||
      !body?.data
    ) {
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
    return {
      repository: repo.nameWithOwner,
      permission: repo.viewerPermission,
      visibility: repo.visibility,
      branch: branch.name,
      head: branch.target.oid,
      contents: await readFile(
        repo.nameWithOwner,
        branch.target.oid,
        path,
        signal,
      ),
    };
  }

  // Repository.object resolves a missing path to null and reads at a known revision.
  async function readFile(
    repository: string,
    head: string,
    path: string,
    signal?: AbortSignal,
  ) {
    const [owner, name] = repository.split("/");
    const { repository: files } = await request<{
      repository: {
        object: { text?: string | null; isTruncated?: boolean } | null;
      } | null;
    }>(settingsFile, { owner, name, expression: `${head}:${path}` }, signal);
    if (!files) throw new GitHubError("permissions");
    const file = files.object;
    if (file && (typeof file.text !== "string" || file.isTruncated)) {
      throw new GitHubError("config");
    }
    return file?.text ?? null;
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

  async function saveSettings(
    storage: Awaited<ReturnType<typeof readSettingsRepository>>,
    path: string,
    contents: string,
    headline: string,
    signal?: AbortSignal,
    additions: { path: string; contents: string }[] = [],
  ) {
    await request(
      `mutation SavePlanSettings($input: CreateCommitOnBranchInput!) {
        createCommitOnBranch(input: $input) { commit { oid } }
      }`,
      {
        input: {
          branch: {
            repositoryNameWithOwner: storage.repository,
            branchName: storage.branch,
          },
          expectedHeadOid: storage.head,
          message: { headline },
          fileChanges: {
            additions: [{ path, contents }, ...additions].map(
              ({ path, contents }) => ({
                path,
                contents: btoa(
                  Array.from(new TextEncoder().encode(contents), (byte) =>
                    String.fromCharCode(byte),
                  ).join(""),
                ),
              }),
            ),
          },
        },
      },
      signal,
      "file",
    );
  }

  async function createField(
    project: Project,
    field: SetupField,
    signal?: AbortSignal,
  ) {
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
            description: "",
            color: "GRAY",
          })),
        },
      },
      signal,
      "field",
      field.name,
    );
  }

  async function inspectResources(plan: Plan, signal?: AbortSignal) {
    if (!plan.viewerId || !plan.settings) throw new GitHubError("config");
    const path = settingsPath(plan.project);
    const [snapshot, storage] = await Promise.all([
      readProjectSetup(plan.project, signal),
      readSettingsRepository(plan.settings.repository, path, signal),
    ]);
    if (
      snapshot.viewerId !== plan.viewerId ||
      !snapshot.viewerCanUpdate ||
      linkedRepository(snapshot.readme, path)?.toLowerCase() !==
        storage.repository.toLowerCase()
    )
      throw new GitHubError("projectWrite");
    if (!["ADMIN", "MAINTAIN", "WRITE"].includes(storage.permission ?? ""))
      throw new GitHubError("repositoryWrite");
    if (
      storage.visibility !== "PRIVATE" &&
      storage.visibility !== "PUBLIC" &&
      storage.visibility !== "INTERNAL"
    )
      throw new GitHubError("resourceVisibility");
    if (storage.contents === null) throw new GitHubError("config");
    const config = parseSettings(storage.contents, plan.project.id);
    const preview: ResourceSetup = {
      repository: storage.repository,
      branch: storage.branch,
      path: resourcesPath(plan.project),
      visibility: storage.visibility,
      fields: missingFields(snapshot.fields, resourceFields),
    };
    return { storage, config, preview };
  }

  async function readBaselineStorage(plan: Plan, signal?: AbortSignal) {
    if (!plan.settings || !plan.viewerId) throw new GitHubError("config");
    const path = settingsPath(plan.project);
    const { readme, viewerId } = await readProjectSetup(plan.project, signal);
    if (
      viewerId !== plan.viewerId ||
      linkedRepository(readme, path)?.toLowerCase() !==
        plan.settings.repository.toLowerCase()
    )
      throw new GitHubError("permissions");
    const storage = await readSettingsRepository(
      plan.settings.repository,
      path,
      signal,
    );
    if (
      storage.contents === null ||
      parseSettings(storage.contents, plan.project.id).version !== 2
    )
      throw new GitHubError("config");
    return storage;
  }

  async function accessibleIssues(
    viewerId: string,
    ids: string[],
    signal?: AbortSignal,
  ) {
    const batches: string[][] = [];
    for (let offset = 0; offset < ids.length; offset += 100) {
      batches.push(ids.slice(offset, offset + 100));
    }
    const allowed = await Promise.all(
      batches.map(async (batch) => {
        const { viewer, nodes } = await request<{
          viewer: { id: string } | null;
          nodes: ({ id: string } | null)[];
        }>(
          `query CachedIssueAccess($ids: [ID!]!) {
          viewer { id }
          nodes(ids: $ids) { ... on Issue { id } }
        }`,
          { ids: batch },
          signal,
          undefined,
          undefined,
          true,
        );
        if (viewer?.id !== viewerId) return [];
        const requested = new Set(batch);
        return nodes.flatMap((node) =>
          node && requested.has(node.id) ? [node.id] : [],
        );
      }),
    );
    return new Set(allowed.flat());
  }

  const store: PlanStore = {
    async listProjects(organization, signal) {
      type Owner = { id: string; projectsV2: Page<Project> };
      let identity: { viewerId: string; ownerId: string } | undefined;
      const projects = await collectPages(async (after) => {
        const data = await request<{
          viewer?: { id: string; projectsV2?: Page<Project> };
          organization?: Owner | null;
        }>(
          organization ? organizationProjects : personalProjects,
          organization ? { login: organization, after } : { after },
          signal,
        );
        const owner = organization ? data.organization : data.viewer;
        const viewerId = data.viewer?.id;
        if (
          !viewerId ||
          !owner?.id ||
          !owner.projectsV2 ||
          (identity &&
            (identity.viewerId !== viewerId || identity.ownerId !== owner.id))
        ) {
          throw new GitHubError("permissions");
        }
        identity = { viewerId, ownerId: owner.id };
        return owner.projectsV2;
      });
      if (!identity) throw new GitHubError("permissions");
      return { ...identity, projects };
    },

    async verifyIssueAccess(viewerId, ids, signal) {
      const allowed = await accessibleIssues(viewerId, ids, signal);
      return ids.every((id) => allowed.has(id));
    },

    async readPlan(project, signal, onAccess) {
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
      let resources: Plan["resources"];
      let leveling: Plan["leveling"];
      if (repository) {
        const stored = await readSettingsRepository(repository, path, signal);
        if (stored.contents === null) throw new GitHubError("config");
        settings = {
          repository: stored.repository,
          config: parseSettings(stored.contents, project.id),
        };
        if (settings.config.version === 2) {
          const file = await readFile(
            stored.repository,
            stored.head,
            resourcesPath(project),
            signal,
          );
          resources = file ? parseResources(file, project.id) : undefined;
          if (
            missingFields(snapshot.fields, resourceFields).length ||
            !resources
          )
            throw new GitHubError("resourceSettings");
          const saved = await readFile(
            stored.repository,
            stored.head,
            levelingPath(project),
            signal,
          );
          if (saved !== null) {
            leveling = parseLeveling(saved, project.id);
            if (!leveling) throw new GitHubError("config");
          }
        }
      }
      if (snapshot.viewerId && settings?.config.version !== 2)
        onAccess?.({ viewerId: snapshot.viewerId, settings });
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
      const schedulingNames = {
        ...dates,
        duration: "",
        mode: "",
        dependencyText: "",
        constraintText: "",
        progress: "",
        deadline: "",
        actualFinish: "",
        resourceAssignments: "",
        effortMinutes: "",
      };
      const scheduleFields: NonNullable<Plan["scheduleFields"]> = {};
      if (settings) {
        const fields = [
          ["start", dates.start, dates.start, "DATE"],
          ["finish", dates.finish, dates.finish, "DATE"],
          ...(resources
            ? [
                [
                  "resourceAssignments",
                  resourceField.name,
                  resourceField.name,
                  resourceField.dataType,
                ] as const,
                [
                  "effortMinutes",
                  effortField.name,
                  effortField.name,
                  effortField.dataType,
                ] as const,
              ]
            : []),
          ...(
            [
              "dependencyText",
              "duration",
              "progress",
              "mode",
              "constraintText",
              "deadline",
              "actualFinish",
            ] as const
          ).map((key, index) => {
            const field = taskFields[index];
            return [key, field.name, field.legacy, field.dataType] as const;
          }),
        ] as const;
        for (const [key, name, legacy, type] of fields) {
          const field = [name, legacy].flatMap((name) =>
            snapshot.fields.filter(
              (field) => field.name === name && field.dataType === type,
            ),
          )[0];
          if (!field) continue;
          schedulingNames[key] = field.name;
          if (field.id)
            scheduleFields[key as ScheduleField] = {
              id: field.id,
              options: Object.fromEntries(
                field.options?.flatMap(({ id, name }) =>
                  id ? [[name, id]] : [],
                ) ?? [],
              ),
            };
        }
      }
      const items = await collectPages(async (after) => {
        const data = await request<{
          node?: { items: Page<IssueItem> } | null;
        }>(
          projectItems,
          { id: project.id, after, r2: Boolean(resources), ...schedulingNames },
          signal,
        );
        if (!data.node?.items) throw new GitHubError("permissions");
        return data.node.items;
      });

      const tasks = new Map<string, Task>();
      for (const item of items) {
        if (item.type === "REDACTED") throw new GitHubError("permissions");
        if (item.type !== "ISSUE") continue;
        const issue = item.content;
        if (issue?.__typename !== "Issue") throw new GitHubError("permissions");
        const mode = item.mode?.name;
        const duration = item.duration?.number;
        const task: Task = {
          id: issue.id,
          itemId: item.id,
          title: issue.title,
          number: issue.number,
          repository: issue.repository.nameWithOwner,
          ...(resources
            ? { repositoryPrivate: issue.repository.isPrivate }
            : {}),
          parent: issue.parent?.id,
          ...(issue.bodyText ? { description: issue.bodyText } : {}),
          ...(issue.assignees?.nodes.some(Boolean)
            ? {
                assignees: issue.assignees.nodes
                  .filter((entry): entry is Assignee => Boolean(entry))
                  .sort((a, b) => a.id.localeCompare(b.id)),
              }
            : {}),
          ...(issue.state === "CLOSED"
            ? {
                status:
                  issue.stateReason === "NOT_PLANNED"
                    ? "cancelled"
                    : "completed",
                closedDate: issue.closedAt?.slice(0, 10),
              }
            : {}),
          blockedBy: issue.blockedBy.nodes
            .flatMap((node) => (node ? [node.id] : []))
            .sort(),
          start: item.start?.date,
          finish: item.finish?.date,
        };
        if (settings) {
          task.deadline = item.deadline?.date;
          task.actualFinish = item.actualFinish?.date;
          const progress = item.progress?.number;
          task.progress =
            typeof progress === "number" && progress >= 0 && progress <= 100
              ? progress
              : undefined;
          task.mode =
            mode === "asap" || mode === "alap" || mode === "manual"
              ? mode
              : undefined;
          task.duration =
            typeof duration === "number" &&
            Number.isSafeInteger(duration) &&
            duration >= 0
              ? duration
              : undefined;
          task.predecessorRefs = issue.blockedBy.nodes.flatMap((node) =>
            node?.repository && node.number
              ? [
                  {
                    id: node.id,
                    repository: node.repository.nameWithOwner,
                    number: node.number,
                  },
                ]
              : [],
          );
          task.dependencyText = item.dependencyText?.text || undefined;
          task.constraintText = item.constraintText?.text || undefined;
          task.dependencyDetails = decodeDependencies(
            task,
            task.predecessorRefs,
          );
          Object.assign(task, decodeConstraints(task.constraintText));
          if (resources && item.resourceAssignments?.text)
            task.resourceAssignments = item.resourceAssignments.text;
          if (resources && typeof item.effortMinutes?.number === "number")
            task.effortMinutes = item.effortMinutes.number;
        }
        tasks.set(issue.id, task);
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
        resources,
        leveling,
        scheduleFields,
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

    async findAssignees(repository, logins, signal) {
      const [owner, name] = repository.split("/");
      const matches: Assignee[] = [];
      for (const login of logins) {
        const data = await request<{
          repository: {
            assignableUsers: { nodes: (Assignee | null)[] };
          } | null;
        }>(
          `query AssignableUsers($owner: String!, $name: String!, $login: String!) {
            repository(owner: $owner, name: $name) {
              assignableUsers(first: 20, query: $login) { nodes { id login } }
            }
          }`,
          { owner, name, login },
          signal,
        );
        const match = data.repository?.assignableUsers.nodes.find(
          (user) => user?.login.toLowerCase() === login.toLowerCase(),
        );
        if (match) matches.push(match);
      }
      return matches;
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

    async previewResources(plan, signal) {
      return (await inspectResources(plan, signal)).preview;
    },

    async enableResources(plan, approved, signal) {
      const { config, preview } = await inspectResources(plan, signal);
      if (
        preview.repository !== approved.repository ||
        preview.branch !== approved.branch ||
        preview.visibility !== approved.visibility ||
        preview.fields.some(
          ({ name }) => !approved.fields.some((field) => field.name === name),
        )
      )
        throw new GitHubError("setupChanged");
      if (config.version === 1) {
        for (const field of preview.fields)
          await createField(plan.project, field, signal);
        const latest = await inspectResources(plan, signal);
        if (
          latest.preview.fields.length ||
          latest.preview.branch !== approved.branch ||
          latest.preview.repository !== approved.repository ||
          latest.preview.visibility !== approved.visibility
        )
          throw new GitHubError("setupChanged");
        if (latest.config.version === 1) {
          const { storage } = latest;
          const prior = await readFile(
            storage.repository,
            storage.head,
            preview.path,
            signal,
          );
          const initial = {
            version: 1,
            projectId: plan.project.id,
            dayMinutes: 480,
            resources: [],
          };
          if (
            prior !== null &&
            !sameValue(parseResources(prior, plan.project.id), initial)
          )
            throw new GitHubError("resourceSettings");
          await saveSettings(
            storage,
            settingsPath(plan.project),
            `${JSON.stringify({ ...latest.config, version: 2 }, null, 2)}\n`,
            "Enable GitPlan resource management",
            signal,
            prior === null
              ? [
                  {
                    path: preview.path,
                    contents: `${JSON.stringify(initial, null, 2)}\n`,
                  },
                ]
              : [],
          );
        }
      }
      return store.readPlan(plan.project, signal);
    },

    async writeResources(plan, input, signal) {
      const { storage, config, preview } = await inspectResources(plan, signal);
      const next = parseResources(JSON.stringify(input), plan.project.id);
      const file = await readFile(
        storage.repository,
        storage.head,
        preview.path,
        signal,
      );
      const current =
        file === null ? undefined : parseResources(file, plan.project.id);
      if (config.version !== 2 || preview.fields.length || !current || !next)
        throw new GitHubError("resourceSettings");
      if (
        preview.visibility === "PUBLIC" &&
        next.resources.some(({ kind }) => kind === "person")
      )
        throw new GitHubError("resourceVisibility");
      if (sameValue(current, next)) return current;
      if (!sameValue(plan.resources, current))
        throw new GitHubError("setupChanged");
      if (
        current.resources.some(
          ({ id, kind }) =>
            !next.resources.some(
              (entry) => entry.id === id && entry.kind === kind,
            ),
        )
      )
        throw new GitHubError("resourceSettings");
      await saveSettings(
        storage,
        preview.path,
        `${JSON.stringify(next, null, 2)}\n`,
        "Update GitPlan resources",
        signal,
      );
      return next;
    },

    async writeLeveling(plan, delays, signal) {
      const { storage, config, preview } = await inspectResources(plan, signal);
      if (
        config.version !== 2 ||
        preview.fields.length ||
        !sameValue(config, plan.settings?.config)
      )
        throw new GitHubError("levelingChanged");
      if (
        preview.visibility === "PUBLIC" &&
        [...plan.tasks.values()].some(
          (task) => task.repositoryPrivate !== false,
        )
      )
        throw new GitHubError("planningVisibility");
      const resourceFile = await readFile(
        storage.repository,
        storage.head,
        preview.path,
        signal,
      );
      if (
        resourceFile === null ||
        !sameValue(
          parseResources(resourceFile, plan.project.id),
          plan.resources,
        )
      )
        throw new GitHubError("levelingChanged");
      const path = levelingPath(plan.project);
      const file = await readFile(
        storage.repository,
        storage.head,
        path,
        signal,
      );
      const current =
        file === null ? undefined : parseLeveling(file, plan.project.id);
      if (file !== null && !current) throw new GitHubError("config");
      if (current && sameValue(current.delays, delays)) return current;
      if (!sameValue(current, plan.leveling))
        throw new GitHubError("levelingChanged");
      const next = parseLeveling(
        JSON.stringify({
          version: 1,
          projectId: plan.project.id,
          delays,
          previous: current?.delays ?? {},
        }),
        plan.project.id,
      );
      if (!next) throw new GitHubError("config");
      await saveSettings(
        storage,
        path,
        `${JSON.stringify(next, null, 2)}\n`,
        "Save GitPlan resource leveling",
        signal,
      );
      return next;
    },

    async listBaselines(plan, signal) {
      const storage = await readBaselineStorage(plan, signal);
      const path = baselinePath(plan.project);
      const [owner, name] = storage.repository.split("/");
      const { repository } = await request<{
        repository: {
          object: {
            __typename: string;
            entries?: { name: string; type: string }[];
          } | null;
        } | null;
      }>(
        `query BaselineDirectory($owner: String!, $name: String!, $expression: String!) {
          repository(owner: $owner, name: $name) {
            object(expression: $expression) {
              __typename
              ... on Tree { entries { name type } }
            }
          }
        }`,
        { owner, name, expression: `${storage.head}:${path}` },
        signal,
      );
      if (!repository) throw new GitHubError("permissions");
      if (repository.object === null) return [];
      if (repository.object.__typename !== "Tree" || !repository.object.entries)
        throw new GitHubError("config");
      const baselines = [];
      for (const entry of repository.object.entries) {
        const id = entry.name.endsWith(".json") ? entry.name.slice(0, -5) : "";
        if (entry.type !== "blob" || !baselineId.test(id)) continue;
        const text = await readFile(
          storage.repository,
          storage.head,
          `${path}/${id}.json`,
          signal,
        );
        const record = text && parseBaseline(text, plan.project.id, id);
        if (!record) throw new GitHubError("config");
        baselines.push({ id, name: record.name, savedAt: record.savedAt });
      }
      return baselines.sort(
        (a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt),
      );
    },

    async readBaseline(plan, id, signal) {
      if (!baselineId.test(id) || !plan.viewerId)
        throw new GitHubError("config");
      const storage = await readBaselineStorage(plan, signal);
      const text = await readFile(
        storage.repository,
        storage.head,
        `${baselinePath(plan.project)}/${id}.json`,
        signal,
      );
      const record = text && parseBaseline(text, plan.project.id, id);
      if (!record) throw new GitHubError("config");
      const allowed = await accessibleIssues(
        plan.viewerId,
        record.tasks.map(({ id }) => id),
        signal,
      );
      return {
        ...record,
        tasks: record.tasks
          .filter(({ id }) => allowed.has(id))
          .map((task) =>
            task.parent && !allowed.has(task.parent)
              ? { ...task, parent: undefined }
              : task,
          ),
      };
    },

    async writeBaseline(plan, preview, key, signal) {
      const remote = await store.readPlan(plan.project, signal);
      if (
        !remote.viewerId ||
        remote.viewerId !== plan.viewerId ||
        !remote.canInitialize
      )
        throw new GitHubError("projectWrite");
      const current = captureBaseline(
        remote,
        preview.id,
        preview.name,
        preview.savedAt,
      );
      if (
        !current ||
        (await committedPlanKey(remote)) !== key ||
        !sameValue(remote.leveling, plan.leveling) ||
        !sameValue(preview, current)
      )
        throw new GitHubError("baselineChanged");
      const {
        storage,
        config,
        preview: location,
      } = await inspectResources(remote, signal);
      if (
        location.visibility === "PUBLIC" &&
        [...remote.tasks.values()].some(
          (task) => task.repositoryPrivate !== false,
        )
      )
        throw new GitHubError("planningVisibility");
      const [resourceFile, levelingFile] = await Promise.all([
        readFile(storage.repository, storage.head, location.path, signal),
        readFile(
          storage.repository,
          storage.head,
          levelingPath(plan.project),
          signal,
        ),
      ]);
      if (
        !sameValue(config, remote.settings?.config) ||
        !sameValue(
          resourceFile
            ? parseResources(resourceFile, plan.project.id)
            : undefined,
          remote.resources,
        ) ||
        !sameValue(
          levelingFile === null
            ? undefined
            : parseLeveling(levelingFile, plan.project.id),
          remote.leveling,
        )
      )
        throw new GitHubError("baselineChanged");
      const path = `${baselinePath(plan.project)}/${current.id}.json`;
      const prior = await readFile(
        storage.repository,
        storage.head,
        path,
        signal,
      );
      if (prior === null)
        await saveSettings(
          storage,
          path,
          `${JSON.stringify(current, null, 2)}\n`,
          "Save GitPlan baseline",
          signal,
        );
      else if (
        !sameValue(parseBaseline(prior, plan.project.id, current.id), current)
      )
        throw new GitHubError("baselineChanged");
      return { id: current.id, name: current.name, savedAt: current.savedAt };
    },

    async writeCalendar(plan, calendar, anchor, signal) {
      if (!plan.settings) throw new GitHubError("config");
      const path = settingsPath(plan.project);
      const snapshot = await readProjectSetup(plan.project, signal);
      if (
        !snapshot.viewerCanUpdate ||
        snapshot.viewerId !== plan.viewerId ||
        linkedRepository(snapshot.readme, path)?.toLowerCase() !==
          plan.settings.repository.toLowerCase()
      )
        throw new GitHubError("setupChanged");
      const storage = await readSettingsRepository(
        plan.settings.repository,
        path,
        signal,
      );
      if (storage.contents === null) throw new GitHubError("config");
      if (!["ADMIN", "MAINTAIN", "WRITE"].includes(storage.permission ?? ""))
        throw new GitHubError("repositoryWrite");
      const current = parseSettings(storage.contents, plan.project.id);
      const next = parseSettings(
        JSON.stringify({ ...current, calendar, anchor }),
        plan.project.id,
      );
      const fields = (settings: PlanSettings) =>
        JSON.stringify([settings.calendar, settings.anchor]);
      if (fields(current) !== fields(next)) {
        if (fields(current) !== fields(plan.settings.config))
          throw new GitHubError("setupChanged");
        await saveSettings(
          storage,
          path,
          `${JSON.stringify(next, null, 2)}\n`,
          "Update GitPlan work calendar",
          signal,
        );
      }
      return { repository: storage.repository, config: next };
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
        await saveSettings(
          storage,
          preview.path,
          preview.file.contents,
          "Initialize GitPlan settings",
          signal,
        );
      }
      for (const field of preview.fields)
        await createField(project, field, signal);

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
  return store;
}
