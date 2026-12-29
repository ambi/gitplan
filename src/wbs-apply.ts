import type { IssueIdentity, Task, TaskWrite } from "./plan";
import { descendants, type Draft, siblings } from "./wbs";

type Change =
  | { kind: "add" | "remove" | "title" | "parent"; task: Task; previous?: Task }
  | { kind: "order"; tasks: Task[]; parent?: Task };

export function changesBetween(base: Task[], tasks: Task[]): Change[] {
  const changes: Change[] = [];
  const original = new Map(base.map((task) => [task.id, task]));
  const desired = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    const previous = original.get(task.id);
    if (!previous) changes.push({ kind: "add", task });
    else {
      if (previous.title !== task.title)
        changes.push({ kind: "title", task, previous });
      if (previous.parent !== task.parent)
        changes.push({ kind: "parent", task, previous });
    }
  }
  for (const task of base)
    if (!desired.has(task.id)) changes.push({ kind: "remove", task });
  for (const parent of [
    undefined,
    ...tasks.filter((task) => tasks.some((child) => child.parent === task.id)),
  ]) {
    const before = siblings(base, parent?.id);
    const after = siblings(tasks, parent?.id);
    const beforeIds = new Set(before.map((task) => task.id));
    const afterIds = new Set(after.map((task) => task.id));
    const sharedBefore = before.filter((task) => afterIds.has(task.id));
    const sharedAfter = after.filter((task) => beforeIds.has(task.id));
    const reorders = sharedBefore.some(
      (task, index) => task.id !== sharedAfter[index]?.id,
    );
    const inserts = after
      .slice(0, -1)
      .some(
        (task, index) =>
          !beforeIds.has(task.id) &&
          after.slice(index + 1).some((next) => beforeIds.has(next.id)),
      );
    if (reorders || inserts)
      changes.push({ kind: "order", tasks: after, parent });
  }
  return changes;
}

export function cyclicTasks(tasks: Task[]) {
  const parents = new Map(tasks.map(({ id, parent }) => [id, parent]));
  const done = new Set<string>();
  for (const { id } of tasks) {
    const visited = new Set<string>();
    let next: string | undefined = id;
    while (next && !done.has(next) && parents.has(next)) {
      if (visited.has(next)) return true;
      visited.add(next);
      next = parents.get(next);
    }
    for (const id of visited) done.add(id);
  }
  return false;
}

export function identifyTask(
  draft: Draft,
  previous: string,
  issue: IssueIdentity,
): Draft {
  const identify = (tasks: Task[]) =>
    tasks.map((task) => {
      if (task.id === previous) return { ...task, ...issue };
      return task.parent === previous ? { ...task, parent: issue.id } : task;
    });
  const creations = { ...draft.creations };
  delete creations[previous];
  return {
    ...draft,
    creations,
    tasks: identify(draft.tasks),
    past: draft.past.map(identify),
    future: draft.future.map(identify),
  };
}

function requireItem(task: Task) {
  if (!task.itemId) throw new Error("Missing Project item identity");
  return task.itemId;
}

export type Step = {
  write: TaskWrite;
  task: Task;
  after?: Task;
  before?: Task;
};

export function nextTaskWrite(
  project: string,
  base: Task[],
  tasks: Task[],
): Step | undefined {
  const original = new Map(base.map((task) => [task.id, task]));
  const desired = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    if (!original.has(task.id))
      return { task, write: { kind: "add", project, issue: task.id } };
  }
  // Apply explicit outdents first. An atomic parent replacement preserves the
  // old relation if GitHub rejects the new parent.
  for (const task of tasks) {
    const previous = original.get(task.id);
    if (previous?.parent && !task.parent) {
      return {
        task,
        write: { kind: "unlink", parent: previous.parent, issue: task.id },
      };
    }
  }
  for (const task of tasks) {
    const previous = original.get(task.id);
    if (
      task.parent &&
      task.parent !== previous?.parent &&
      !descendants(base, task.id).has(task.parent)
    ) {
      return {
        task,
        write: { kind: "link", parent: task.parent, issue: task.id },
      };
    }
    if (previous && task.title !== previous.title) {
      return {
        task,
        write: { kind: "rename", issue: task.id, title: task.title },
      };
    }
  }
  for (const task of base) {
    if (!desired.has(task.id))
      return {
        task,
        write: { kind: "remove", project, item: requireItem(task) },
      };
  }

  for (const parent of [
    undefined,
    ...tasks.filter((task) => tasks.some((child) => child.parent === task.id)),
  ]) {
    const sorted = siblings(tasks, parent?.id);
    const current = siblings(base, parent?.id);
    const mismatch = sorted.findIndex(
      (task, index) => task.id !== current[index]?.id,
    );
    if (mismatch < 0) continue;
    const task = sorted[mismatch];
    const old = original.get(task.id);
    const after = original.get(sorted[mismatch - 1]?.id);
    const before = mismatch === 0 ? current[0] : undefined;
    if (!old) throw new Error("Missing Project task");
    if (parent) {
      return {
        task,
        after,
        before,
        write: {
          kind: "orderChild",
          parent: parent.id,
          issue: task.id,
          after: after?.id,
          before: before?.id,
        },
      };
    }
    return {
      task,
      after,
      before,
      write: {
        kind: "orderRoot",
        project,
        item: requireItem(old),
        after: after ? requireItem(after) : undefined,
      },
    };
  }
}

export function writtenTasks(
  base: Task[],
  step: Step,
  added?: { itemId: string; parent?: string; title?: string },
) {
  const { task, write } = step;
  switch (write.kind) {
    case "add":
      return [
        ...base,
        {
          ...task,
          itemId: added?.itemId,
          parent: added?.parent,
          title: added?.title ?? task.title,
        },
      ];
    case "remove":
      return base.filter(({ id }) => id !== task.id);
    case "rename":
      return base.map((entry) =>
        entry.id === task.id ? { ...entry, title: task.title } : entry,
      );
    case "unlink":
      return base.map((entry) =>
        entry.id === task.id ? { ...entry, parent: undefined } : entry,
      );
    case "link": {
      const moved = base.find(({ id }) => id === task.id);
      return moved
        ? [
            ...base.filter((entry) => entry !== moved),
            { ...moved, parent: write.parent },
          ]
        : base;
    }
    case "orderRoot":
    case "orderChild": {
      const moved = base.find(({ id }) => id === task.id);
      if (!moved) return base;
      const rest = base.filter((entry) => entry !== moved);
      const index = step.after
        ? rest.findIndex(({ id }) => id === step.after?.id) + 1
        : step.before
          ? rest.findIndex(({ id }) => id === step.before?.id)
          : 0;
      return [...rest.slice(0, index), moved, ...rest.slice(index)];
    }
  }
}

export function reconcileWrittenDraft(draft: Draft, remote: Task[]): Draft {
  const step = draft.pendingWrite;
  if (!step) return draft;
  const task = remote.find(({ id }) => id === step.task.id);
  const { write } = step;
  let completed: boolean;
  switch (write.kind) {
    case "add":
      completed = Boolean(task?.itemId);
      break;
    case "remove":
      completed = !task;
      break;
    case "rename":
      completed = task?.title === write.title;
      break;
    case "link":
      completed = task?.parent === write.parent;
      break;
    case "unlink":
      completed = Boolean(task && !task.parent);
      break;
    case "orderChild":
    case "orderRoot": {
      const group = siblings(
        remote,
        write.kind === "orderChild" ? write.parent : undefined,
      );
      const index = group.findIndex(({ id }) => id === step.task.id);
      completed =
        index >= 0 &&
        (step.after ? group[index - 1]?.id === step.after.id : index === 0);
      break;
    }
  }

  const added = task?.itemId
    ? { itemId: task.itemId, parent: task.parent, title: task.title }
    : undefined;
  return {
    ...draft,
    pendingWrite: undefined,
    base: completed ? writtenTasks(draft.base, step, added) : draft.base,
  };
}
