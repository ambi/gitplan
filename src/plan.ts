import type { ResourceSettings } from "./resources";
import type { Delays, LevelingSettings } from "./leveling";
import type { Baseline, BaselineEntry } from "./baseline";

export type Project = { id: string; title: string; number: number };
export type ProjectCatalog = {
  viewerId: string;
  ownerId: string;
  projects: Project[];
};

export type Dependency = {
  from: string;
  type: "FS" | "SS" | "FF" | "SF";
  lag: number;
};

export type Assignee = { id: string; login: string };
export type TaskStatus = "open" | "completed" | "cancelled";

export type Task = {
  id: string;
  title: string;
  number: number;
  repository: string;
  itemId?: string;
  parent?: string;
  blockedBy: string[];
  start?: string;
  finish?: string;
  duration?: number;
  mode?: "asap" | "alap" | "manual";
  dependencyDetails?: Dependency[];
  startNoEarlierThan?: string;
  startNoLaterThan?: string;
  finishNoEarlierThan?: string;
  finishNoLaterThan?: string;
  deadline?: string;
  progress?: number;
  actualFinish?: string;
  closedDate?: string;
  status?: TaskStatus;
  assignees?: Assignee[];
  description?: string;
  fixedStart?: string;
  fixedFinish?: string;
  dependencyText?: string;
  predecessorRefs?: IssueIdentity[];
  constraintText?: string;
  resourceAssignments?: string;
  effortMinutes?: number;
  repositoryPrivate?: boolean;
};

export type PlanDates = { start: string; finish: string };

export const plannedDateNames: PlanDates = {
  start: "Planned Start",
  finish: "Planned Finish",
};

export const legacyDateNames: PlanDates = {
  start: "Start date",
  finish: "Target date",
};

export type PlanSettings = {
  version: 1 | 2;
  projectId: string;
  calendar: {
    weekdays: number[];
    holidays: string[];
    companyHolidays?: string[];
    workingDays: string[];
  };
  anchor: { direction: "from-start" | "from-finish"; date: string | null };
  defaultRepository: string;
  dateFields?: PlanDates;
};

export type SetupField = {
  name: string;
  dataType: "DATE" | "NUMBER" | "TEXT" | "SINGLE_SELECT";
  options?: readonly string[];
};

export type SetupPreview = {
  project: Project;
  repository: string;
  branch: string;
  path: string;
  file: { contents: string; previous: string | null };
  readmeLine: string | null;
  fields: readonly SetupField[];
  dateSelection: PlanDates;
  dateFields: PlanDates;
};

export type ResourceSetup = {
  repository: string;
  branch: string;
  path: string;
  visibility: "PUBLIC" | "PRIVATE" | "INTERNAL";
  fields: SetupField[];
};

export type Plan = {
  project: Project;
  tasks: ReadonlyMap<string, Task>;
  projectUrl?: string;
  viewerId?: string;
  canInitialize: boolean;
  hasDrafts: boolean;
  availableDateFields: string[];
  settings?: { repository: string; config: PlanSettings };
  resources?: ResourceSettings;
  leveling?: LevelingSettings;
  scheduleFields?: Partial<
    Record<ScheduleField, { id: string; options?: Record<string, string> }>
  >;
};

export type IssueIdentity = Pick<Task, "id" | "number" | "repository">;
export type ScheduleField =
  | "start"
  | "finish"
  | "duration"
  | "deadline"
  | "progress"
  | "actualFinish"
  | "mode"
  | "dependencyText"
  | "constraintText"
  | "resourceAssignments"
  | "effortMinutes";

export function hasScheduleFields(fields: Plan["scheduleFields"]) {
  return Boolean(
    fields?.start &&
      fields.finish &&
      fields.duration &&
      fields.constraintText &&
      fields.mode?.options?.asap &&
      fields.mode.options.manual,
  );
}

export type TaskWrite =
  | {
      kind: "addDependency" | "removeDependency";
      issue: string;
      predecessor: string;
    }
  | {
      kind: "scheduleField";
      project: string;
      item: string;
      field: string;
      value?:
        | { date: string }
        | { number: number }
        | { text: string }
        | { singleSelectOptionId: string };
      key: ScheduleField;
    }
  | { kind: "add"; project: string; issue: string }
  | { kind: "remove"; project: string; item: string }
  | { kind: "rename"; issue: string; title: string }
  | { kind: "setAssignees"; issue: string; assignees: Assignee[] }
  | { kind: "issueStatus"; issue: string; status: "open" | "completed" }
  | { kind: "link"; parent: string; issue: string }
  | { kind: "unlink"; parent: string; issue: string }
  | { kind: "orderRoot"; project: string; item: string; after?: string }
  | {
      kind: "orderChild";
      parent: string;
      issue: string;
      after?: string;
      before?: string;
    };

export type PlanAccess = {
  viewerId: string;
  settings: Plan["settings"];
};

export interface PlanStore {
  listProjects(
    organization: string,
    signal?: AbortSignal,
  ): Promise<ProjectCatalog>;
  readPlan(
    project: Project,
    signal?: AbortSignal,
    onAccess?: (access: PlanAccess) => void,
  ): Promise<Plan>;
  verifyIssueAccess(
    viewerId: string,
    ids: string[],
    signal?: AbortSignal,
  ): Promise<boolean>;
  createIssue(task: Task, signal?: AbortSignal): Promise<IssueIdentity>;
  findCreatedIssue(
    task: Task,
    signal?: AbortSignal,
  ): Promise<IssueIdentity | undefined>;
  findAssignees?(
    repository: string,
    logins: string[],
    signal?: AbortSignal,
  ): Promise<Assignee[]>;
  writeTask(
    change: TaskWrite,
    signal?: AbortSignal,
  ): Promise<{ itemId: string; parent?: string; title?: string } | undefined>;
  previewSetup(
    project: Project,
    repository: string,
    dateSelection: PlanDates,
    signal?: AbortSignal,
  ): Promise<SetupPreview>;
  initializePlan(
    preview: SetupPreview,
    signal?: AbortSignal,
  ): Promise<NonNullable<Plan["settings"]>>;
  writeCalendar(
    plan: Plan,
    calendar: PlanSettings["calendar"],
    anchor: PlanSettings["anchor"],
    signal?: AbortSignal,
  ): Promise<NonNullable<Plan["settings"]>>;
  previewResources(plan: Plan, signal?: AbortSignal): Promise<ResourceSetup>;
  enableResources(
    plan: Plan,
    preview: ResourceSetup,
    signal?: AbortSignal,
  ): Promise<Plan>;
  writeResources(
    plan: Plan,
    resources: ResourceSettings,
    signal?: AbortSignal,
  ): Promise<ResourceSettings>;
  writeLeveling(
    plan: Plan,
    delays: Delays,
    signal?: AbortSignal,
  ): Promise<LevelingSettings>;
  listBaselines(plan: Plan, signal?: AbortSignal): Promise<BaselineEntry[]>;
  readBaseline(plan: Plan, id: string, signal?: AbortSignal): Promise<Baseline>;
  writeBaseline(
    plan: Plan,
    preview: Baseline,
    key: string,
    signal?: AbortSignal,
  ): Promise<BaselineEntry>;
}

export type TaskRow = { task: Task; wbs: string; depth: number };

export function orderTasks(tasks: Plan["tasks"]): TaskRow[] {
  const children = new Map<string, Task[]>();
  const roots: Task[] = [];
  for (const task of tasks.values()) {
    if (task.parent && task.parent !== task.id && tasks.has(task.parent)) {
      const siblings = children.get(task.parent) ?? [];
      siblings.push(task);
      children.set(task.parent, siblings);
    } else {
      roots.push(task);
    }
  }

  const rows: TaskRow[] = [];
  const visited = new Set<string>();
  let rootNumber = 0;

  function append(root: Task) {
    const pending = [{ task: root, wbs: String(++rootNumber), depth: 0 }];
    while (pending.length) {
      const row = pending.pop();
      if (!row || visited.has(row.task.id)) continue;
      visited.add(row.task.id);
      rows.push(row);
      const nested = children.get(row.task.id) ?? [];
      for (let index = nested.length - 1; index >= 0; index--) {
        pending.push({
          task: nested[index],
          wbs: `${row.wbs}.${index + 1}`,
          depth: row.depth + 1,
        });
      }
    }
  }

  for (const root of roots) append(root);
  // Keep all issues visible even if an imported hierarchy contains a cycle.
  for (const task of tasks.values()) {
    if (!visited.has(task.id)) append(task);
  }
  return rows;
}
