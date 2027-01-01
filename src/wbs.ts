import type { DateStyle } from "./dates";
import type { Delays } from "./leveling";
import type { Task } from "./plan";
import {
  sameValue,
  scheduleProperties,
  type ScheduleProperty,
  withProperty,
} from "./schedule-fields";
import { taskMode } from "./schedule";
import type { Scale } from "./timeline";
import type { Step } from "./wbs-apply";

export type Edit =
  | { kind: "confirmFinishes"; dates: ReadonlyMap<string, string> }
  | {
      kind: "schedule";
      id: string;
      patch: Partial<Pick<Task, ScheduleProperty>>;
    }
  | { kind: "add"; task: Task; after?: string }
  | { kind: "paste"; tasks: Task[]; after?: string }
  | { kind: "bulkDuration"; ids: ReadonlySet<string>; duration: number }
  | { kind: "rename"; id: string; title: string }
  | { kind: "up" | "down" | "indent" | "outdent"; id: string }
  | { kind: "remove"; ids: ReadonlySet<string> }
  | {
      kind: "move";
      id: string;
      target: string;
      where: "before" | "after" | "child";
    };

export function siblings(tasks: readonly Task[], parent?: string) {
  const ids = new Set(tasks.map(({ id }) => id));
  return tasks.filter(
    (task) => (ids.has(task.parent ?? "") ? task.parent : undefined) === parent,
  );
}

export const descendants = (tasks: readonly Task[], id: string) =>
  families(tasks, [id]);

export function families(tasks: readonly Task[], ids: Iterable<string>) {
  const found = new Set(ids);
  for (const parent of found) {
    for (const task of tasks) {
      if (task.parent === parent) found.add(task.id);
    }
  }
  return found;
}

export function editTasks(tasks: Task[], edit: Edit): Task[] {
  if (edit.kind === "add" || edit.kind === "paste") {
    const at = edit.after
      ? tasks.findIndex(({ id }) => id === edit.after)
      : tasks.length - 1;
    const added = edit.kind === "add" ? [edit.task] : edit.tasks;
    return [...tasks.slice(0, at + 1), ...added, ...tasks.slice(at + 1)];
  }
  if (edit.kind === "bulkDuration") {
    if (!Number.isSafeInteger(edit.duration) || edit.duration < 1) return tasks;
    const parents = new Set(tasks.map(({ parent }) => parent));
    const changed = tasks.map((task) =>
      edit.ids.has(task.id) &&
      !task.status &&
      !parents.has(task.id) &&
      taskMode(task) !== "manual" &&
      task.duration !== edit.duration
        ? { ...task, duration: edit.duration }
        : task,
    );
    return changed.some((task, index) => task !== tasks[index])
      ? changed
      : tasks;
  }
  if (edit.kind === "confirmFinishes") {
    return tasks.map((task) => {
      const actualFinish = edit.dates.get(task.id);
      return actualFinish && task.status === "completed" && !task.actualFinish
        ? { ...task, actualFinish }
        : task;
    });
  }
  if (edit.kind === "remove") {
    const removed = families(tasks, edit.ids);
    return tasks.some(({ id }) => removed.has(id))
      ? tasks.filter(({ id }) => !removed.has(id))
      : tasks;
  }
  const task = tasks.find(({ id }) => id === edit.id);
  if (!task) return tasks;
  if (edit.kind === "schedule") {
    const next = { ...task, ...edit.patch };
    return scheduleProperties.every((key) => sameValue(next[key], task[key]))
      ? tasks
      : tasks.map((entry) => (entry === task ? next : entry));
  }
  if (edit.kind === "rename") {
    const title = edit.title.trim();
    return title && title !== task.title
      ? tasks.map((entry) => (entry === task ? { ...task, title } : entry))
      : tasks;
  }

  const parent = tasks.find(({ id }) => id === task.parent);
  const group = siblings(tasks, parent?.id);
  const position = group.indexOf(task);
  let target: Task | undefined;
  let where: "before" | "after" | "child" = "after";
  switch (edit.kind) {
    case "up":
      target = group[position - 1];
      where = "before";
      break;
    case "down":
      target = group[position + 1];
      break;
    case "indent":
      target = group[position - 1];
      where = "child";
      break;
    case "outdent":
      target = parent;
      break;
    case "move":
      where = edit.where;
      target = tasks.find(({ id }) => id === edit.target);
      break;
  }
  if (!target || descendants(tasks, task.id).has(target.id)) return tasks;
  const targetParent = tasks.find(({ id }) => id === target.parent);
  const nextParent =
    where === "child"
      ? target.id
      : (targetParent?.id ?? (parent ? undefined : task.parent));
  const rest = tasks.filter((entry) => entry !== task);
  const anchor =
    where === "child" ? (siblings(rest, target.id).at(-1) ?? target) : target;
  const index = rest.indexOf(anchor) + (where === "before" ? 0 : 1);
  return [
    ...rest.slice(0, index),
    { ...task, parent: nextParent },
    ...rest.slice(index),
  ];
}

export function copyTasks(
  source: Task[],
  identities: ReadonlyMap<string, string>,
  repository: string,
  parent?: string,
): Task[] {
  return source.map((task) => {
    const id = identities.get(task.id);
    if (!id) throw new Error("Missing copied task identity");
    return {
      id,
      number: 0,
      title: task.title,
      repository,
      parent: identities.get(task.parent ?? "") ?? parent,
      blockedBy: task.blockedBy.flatMap((from) => {
        const copy = identities.get(from);
        return copy ? [copy] : [];
      }),
      dependencyDetails: task.dependencyDetails?.flatMap((dependency) => {
        const from = identities.get(dependency.from);
        return from ? [{ ...dependency, from }] : [];
      }),
      mode: task.mode,
      duration: task.duration,
      start: task.status ? undefined : task.start,
      finish: task.status ? undefined : task.finish,
      fixedStart: task.fixedStart,
      fixedFinish: task.fixedFinish,
      startNoEarlierThan: task.startNoEarlierThan,
      startNoLaterThan: task.startNoLaterThan,
      finishNoEarlierThan: task.finishNoEarlierThan,
      finishNoLaterThan: task.finishNoLaterThan,
      deadline: task.deadline,
    };
  });
}

export type Conflict = {
  key: string;
  kind:
    | "title"
    | "parent"
    | "presence"
    | "order"
    | "schedule"
    | "automaticDates";
  title: string;
  local: string;
  remote: string;
  remoteOrder?: string[];
  id?: string;
  property?: ScheduleProperty;
};

type Creation = { repository: string };

export type ApplyMode = "manual" | "automatic";

export type ColumnLayout = {
  order: string[];
  hidden: string[];
  /** In pixels. The other columns fit their content. */
  taskWidth?: number;
  dateStyle?: DateStyle;
};

export type Draft = {
  columnLayout?: ColumnLayout;
  /** The last chosen unit of the Gantt chart. */
  scale?: Scale;
  applyMode?: ApplyMode;
  base: Task[];
  tasks: Task[];
  past: Task[][];
  future: Task[][];
  conflicts: Conflict[];
  creations: Record<string, Creation>;
  pendingWrite?: Step;
  pendingLeveling?: { before: Delays; after: Delays; key: string };
};

export function newDraft(tasks: Task[]): Draft {
  return {
    base: tasks,
    tasks,
    past: [],
    future: [],
    conflicts: [],
    creations: {},
  };
}

// Successful writes are already part of the base, so they survive a partial apply.
export function discardDraft(draft: Draft): Draft {
  return {
    ...newDraft(draft.base),
    applyMode: draft.applyMode,
    columnLayout: draft.columnLayout,
    scale: draft.scale,
    // This choice is about dates changed in GitHub, not about a local edit.
    conflicts: draft.conflicts.filter(({ kind }) => kind === "automaticDates"),
  };
}

export function changeDraft(draft: Draft, tasks: Task[]): Draft {
  if (tasks === draft.tasks) return draft;
  return {
    ...draft,
    tasks,
    past: [...draft.past.slice(-49), draft.tasks],
    future: [],
  };
}

export function undoDraft(draft: Draft, redo: boolean): Draft {
  const from = redo ? draft.future : draft.past;
  const tasks = from.at(-1);
  if (!tasks) return draft;
  const remaining = from.slice(0, -1);
  return redo
    ? { ...draft, tasks, future: remaining, past: [...draft.past, draft.tasks] }
    : {
        ...draft,
        tasks,
        past: remaining,
        future: [...draft.future, draft.tasks],
      };
}

const indexTasks = (tasks: readonly Task[]) =>
  new Map(tasks.map((task) => [task.id, task]));
const sameOrder = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

export function withOrder(tasks: Task[], wanted: readonly string[]): Task[] {
  const taskById = indexTasks(tasks);
  const ordered = wanted.flatMap((id) => {
    const task = taskById.get(id);
    if (!task) return [];
    taskById.delete(id);
    return [task];
  });
  const selected = new Set(ordered.map(({ id }) => id));
  let index = 0;
  return tasks.map((task) => (selected.has(task.id) ? ordered[index++] : task));
}

function insertMissing(order: string[], source: string[]) {
  const result = [...order];
  const existing = new Set(result);
  let after = -1;
  for (const id of source) {
    if (!existing.has(id)) {
      result.splice(after + 1, 0, id);
      existing.add(id);
      after++;
    } else {
      after = result.indexOf(id);
    }
  }
  return result;
}

function describeProperty(task: Task, property: ScheduleProperty) {
  return property === "assignees"
    ? (task.assignees ?? []).map(({ login }) => `@${login}`).join(", ")
    : String(task[property] ?? "");
}

function rebase(base: Task[], local: Task[], remote: Task[]) {
  const before = indexTasks(base);
  const ours = indexTasks(local);
  const theirs = indexTasks(remote);
  const conflicts: Conflict[] = [];
  let tasks: Task[] = [];
  for (const id of new Set([...theirs.keys(), ...ours.keys()])) {
    const original = before.get(id);
    const edited = ours.get(id);
    const current = theirs.get(id);
    if (!original) {
      const task =
        current && edited
          ? { ...current, title: edited.title, parent: edited.parent }
          : (current ?? edited);
      if (task) tasks.push(task);
      continue;
    }
    if (!edited || !current) {
      const remaining = edited ?? current;
      if (!remaining) continue;
      const side = edited ? local : remote;
      const originalPeers = siblings(
        base,
        before.has(original.parent ?? "") ? original.parent : undefined,
      );
      const remainingPeers = siblings(
        side,
        side.some((task) => task.id === remaining.parent)
          ? remaining.parent
          : undefined,
      );
      const shared = new Set(remainingPeers.map((task) => task.id));
      const oldPeers = new Set(originalPeers.map((task) => task.id));
      const moved = !sameOrder(
        originalPeers
          .filter((task) => shared.has(task.id))
          .map((task) => task.id),
        remainingPeers
          .filter((task) => oldPeers.has(task.id))
          .map((task) => task.id),
      );
      if (
        original.title !== remaining.title ||
        original.parent !== remaining.parent ||
        moved ||
        scheduleProperties.some(
          (key) => !sameValue(original[key], remaining[key]),
        )
      ) {
        conflicts.push({
          key: `presence:${id}`,
          kind: "presence",
          title: remaining.title,
          local: edited?.title ?? "",
          remote: current?.title ?? "",
          id,
        });
        if (edited) tasks.push(edited);
      }
      continue;
    }

    let merged = { ...current };
    for (const key of ["title", "parent"] as const) {
      if (edited[key] === original[key]) continue;
      if (current[key] !== original[key] && edited[key] !== current[key]) {
        const label = (value: string | undefined, side: Map<string, Task>) =>
          key === "title"
            ? (value ?? "")
            : (side.get(value ?? "")?.title ?? value ?? "");
        conflicts.push({
          key: `${key}:${id}`,
          kind: key,
          title: edited.title,
          id,
          local: label(edited[key], ours),
          remote: label(current[key], theirs),
        });
      }
      if (key === "title") merged.title = edited.title;
      else merged.parent = edited.parent;
    }
    const remoteDates = [current.start, current.finish];
    const originalDates = [original.start, original.finish];
    if (
      taskMode(original) !== "manual" &&
      taskMode(current) !== "manual" &&
      !sameValue(remoteDates, originalDates)
    ) {
      conflicts.push({
        key: `automaticDates:${id}`,
        kind: "automaticDates",
        id,
        title: edited.title,
        local: originalDates.filter(Boolean).join(" – "),
        remote: remoteDates.filter(Boolean).join(" – "),
      });
    }
    for (const property of scheduleProperties) {
      if (sameValue(edited[property], original[property])) continue;
      if (
        !sameValue(current[property], original[property]) &&
        !sameValue(edited[property], current[property]) &&
        !(
          (property === "start" || property === "finish") &&
          taskMode(edited) !== "manual"
        )
      ) {
        conflicts.push({
          key: `${property}:${id}`,
          kind: "schedule",
          property,
          id,
          title: edited.title,
          local: describeProperty(edited, property),
          remote: describeProperty(current, property),
        });
      }
      merged = withProperty(merged, edited, property);
    }
    tasks.push(merged);
  }

  const mergedById = indexTasks(tasks);
  const parents = new Set<string | undefined>([undefined]);
  for (const task of tasks)
    if (mergedById.has(task.parent ?? "")) parents.add(task.parent);
  for (const parent of parents) {
    const ids = siblings(tasks, parent).map(({ id }) => id);
    const inGroup = new Set(ids);
    const order = (set: Task[], index: Map<string, Task>) =>
      set
        .filter(
          (t) =>
            inGroup.has(t.id) &&
            (index.has(t.parent ?? "") ? t.parent : undefined) === parent,
        )
        .map(({ id }) => id);
    const original = order(base, before);
    const edited = order(local, ours);
    const current = order(remote, theirs);
    const editedIds = new Set(edited);
    const currentIds = new Set(current);
    const shared = new Set(
      original.filter((id) => editedIds.has(id) && currentIds.has(id)),
    );
    const project = (order: string[]) => order.filter((id) => shared.has(id));
    const localChanged = !sameOrder(project(edited), project(original));
    const remoteChanged = !sameOrder(project(current), project(original));
    if (
      localChanged &&
      remoteChanged &&
      !sameOrder(project(edited), project(current))
    ) {
      const titles = (order: string[]) =>
        order.map((id) => mergedById.get(id)?.title).join(" → ");
      conflicts.push({
        key: `order:${parent ?? ""}`,
        kind: "order",
        id: parent,
        title: mergedById.get(parent ?? "")?.title ?? "",
        local: titles(edited),
        remote: titles(current),
        remoteOrder: current,
      });
    }
    // Retain locally inserted tasks at their insertion points when remote siblings move.
    const chosen = localChanged
      ? insertMissing(edited, current)
      : insertMissing(current, edited);
    tasks = withOrder(tasks, chosen);
  }
  return { tasks, conflicts };
}

function keepUnresolved(
  conflict: Conflict,
  local: Task[],
  remote: Task[],
): Conflict[] {
  const ours = local.find(({ id }) => id === conflict.id);
  const theirs = remote.find(({ id }) => id === conflict.id);
  switch (conflict.kind) {
    case "automaticDates":
      return ours && theirs && taskMode(theirs) !== "manual"
        ? [
            {
              ...conflict,
              remote: [theirs.start, theirs.finish].filter(Boolean).join(" – "),
            },
          ]
        : [];
    case "schedule": {
      const { property } = conflict;
      if (!ours || !theirs || !property) return [conflict];
      return sameValue(ours[property], theirs[property])
        ? []
        : [
            {
              ...conflict,
              local: describeProperty(ours, property),
              remote: describeProperty(theirs, property),
            },
          ];
    }
    case "presence":
      return Boolean(ours) === Boolean(theirs)
        ? []
        : [
            {
              ...conflict,
              local: ours?.title ?? "",
              remote: theirs?.title ?? "",
            },
          ];
    case "title":
      if (!ours || !theirs) return [conflict];
      return ours.title === theirs.title
        ? []
        : [{ ...conflict, local: ours.title, remote: theirs.title }];
    case "parent": {
      if (!ours || !theirs) return [conflict];
      const name = (tasks: Task[], parent?: string) =>
        tasks.find(({ id }) => id === parent)?.title ?? parent ?? "";
      return ours.parent === theirs.parent
        ? []
        : [
            {
              ...conflict,
              local: name(local, ours.parent),
              remote: name(remote, theirs.parent),
            },
          ];
    }
    case "order": {
      const edited = siblings(local, conflict.id);
      const current = siblings(remote, conflict.id);
      const editedIds = new Set(edited.map(({ id }) => id));
      const currentIds = new Set(current.map(({ id }) => id));
      const editedOrder = edited
        .filter(({ id }) => currentIds.has(id))
        .map(({ id }) => id);
      const currentOrder = current
        .filter(({ id }) => editedIds.has(id))
        .map(({ id }) => id);
      return sameOrder(editedOrder, currentOrder)
        ? []
        : [
            {
              ...conflict,
              local: edited.map(({ title }) => title).join(" → "),
              remote: current.map(({ title }) => title).join(" → "),
              remoteOrder: currentOrder,
            },
          ];
    }
  }
}

export function refreshDraft(draft: Draft, remote: Task[]): Draft {
  const current = rebase(draft.base, draft.tasks, remote);
  const unresolved = draft.conflicts.flatMap((conflict) =>
    current.conflicts.some(({ key }) => key === conflict.key)
      ? []
      : keepUnresolved(conflict, current.tasks, remote),
  );
  return {
    ...draft,
    base: remote,
    tasks: current.tasks,
    conflicts: [...unresolved, ...current.conflicts],
    past: draft.past.map((tasks) => rebase(draft.base, tasks, remote).tasks),
    future: draft.future.map(
      (tasks) => rebase(draft.base, tasks, remote).tasks,
    ),
  };
}

export function resolveConflict(
  draft: Draft,
  conflict: Conflict,
  keepLocal: boolean,
): Draft {
  let tasks = draft.tasks;
  if (!keepLocal) {
    const current = draft.base.find(({ id }) => id === conflict.id);
    switch (conflict.kind) {
      case "automaticDates":
        break;
      case "schedule":
        if (conflict.property && current) {
          const property = conflict.property;
          tasks = tasks.map((task) =>
            task.id === current.id
              ? withProperty(task, current, property)
              : task,
          );
        }
        break;
      case "order":
        tasks = withOrder(tasks, conflict.remoteOrder ?? []);
        break;
      case "presence":
        tasks = tasks.filter(({ id }) => id !== conflict.id);
        if (current)
          tasks = withOrder(
            [...tasks, current],
            draft.base.map(({ id }) => id),
          );
        break;
      case "parent":
        tasks = tasks.map((task) =>
          task.id === conflict.id ? { ...task, parent: current?.parent } : task,
        );
        break;
      case "title":
        tasks = tasks.map((task) =>
          task.id === conflict.id && current
            ? { ...task, title: current.title }
            : task,
        );
        break;
    }
  }
  return {
    ...changeDraft(draft, tasks),
    conflicts: draft.conflicts.filter(({ key }) => key !== conflict.key),
  };
}

export function resolveAutomaticDates(
  draft: Draft,
  conflict: Conflict,
  choice: "fixed" | "manual" | "recalculate",
): Draft {
  const current = draft.base.find(({ id }) => id === conflict.id);
  if (!current) return draft;
  const tasks = draft.tasks.map((task) => {
    if (task.id !== current.id) return task;
    if (choice === "fixed")
      return {
        ...task,
        fixedStart: current.start,
        fixedFinish: current.finish,
      };
    if (choice === "manual")
      return {
        ...task,
        mode: "manual" as const,
        start: current.start,
        finish: current.finish,
        startNoEarlierThan: undefined,
        fixedStart: undefined,
        fixedFinish: undefined,
      };
    return task;
  });
  return {
    ...changeDraft(draft, tasks),
    conflicts: draft.conflicts.filter(({ key }) => key !== conflict.key),
  };
}
