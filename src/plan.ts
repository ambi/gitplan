export type Project = { id: string; title: string; number: number };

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
  version: 1;
  projectId: string;
  calendar: { weekdays: number[]; holidays: string[]; workingDays: string[] };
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

export type Plan = {
  project: Project;
  tasks: ReadonlyMap<string, Task>;
  projectUrl?: string;
  viewerId?: string;
  canInitialize: boolean;
  hasDrafts: boolean;
  availableDateFields: string[];
  settings?: { repository: string; config: PlanSettings };
};

export type IssueIdentity = Pick<Task, "id" | "number" | "repository">;

export type TaskWrite =
  | { kind: "add"; project: string; issue: string }
  | { kind: "remove"; project: string; item: string }
  | { kind: "rename"; issue: string; title: string }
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

export interface PlanStore {
  listProjects(organization: string, signal?: AbortSignal): Promise<Project[]>;
  readPlan(project: Project, signal?: AbortSignal): Promise<Plan>;
  createIssue(task: Task, signal?: AbortSignal): Promise<IssueIdentity>;
  findCreatedIssue(
    task: Task,
    signal?: AbortSignal,
  ): Promise<IssueIdentity | undefined>;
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
