export type Project = { id: string; title: string; number: number };

export type Task = {
  id: string;
  title: string;
  number: number;
  repository: string;
  parent?: string;
  blockedBy: string[];
  start?: string;
  finish?: string;
};

export type Plan = { project: Project; tasks: ReadonlyMap<string, Task> };

export interface PlanStore {
  listProjects(organization: string, signal?: AbortSignal): Promise<Project[]>;
  readPlan(project: Project, signal?: AbortSignal): Promise<Plan>;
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
