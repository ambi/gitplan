import type { Task } from "./plan";
import {
  sameValue,
  scheduleProperties,
  type ScheduleProperty,
} from "./schedule-fields";
import { siblings } from "./wbs";
import type { Change } from "./wbs-apply";

export type DiffField =
  | "title"
  | "repository"
  | "parent"
  | Exclude<ScheduleProperty, "dependencyDetails">;

type TaskGroup = {
  kind: "add" | "remove" | "change";
  task: Task;
  previous?: Task;
  fields: DiffField[];
};

export type ChangeGroup =
  | TaskGroup
  | { kind: "order"; parent?: Task; before: string[]; after: string[] };

// Dependency types and lags are shown together with their predecessors.
const scheduleFields = scheduleProperties.filter(
  (key) => key !== "dependencyDetails",
);

function changedScheduleFields(task: Task, previous?: Task): DiffField[] {
  return scheduleFields.filter((key) =>
    key === "blockedBy"
      ? !sameValue(task.blockedBy, previous?.blockedBy ?? []) ||
        !sameValue(
          task.dependencyDetails ?? [],
          previous?.dependencyDetails ?? [],
        )
      : !sameValue(task[key], previous?.[key]),
  );
}

export function groupChanges(
  changes: readonly Change[],
  base: Task[],
): ChangeGroup[] {
  const groups: ChangeGroup[] = [];
  const edited = new Map<string, TaskGroup>();
  for (const change of changes) {
    if (change.kind === "order") {
      groups.push({
        kind: "order",
        parent: change.parent,
        before: siblings(base, change.parent?.id).map(({ title }) => title),
        after: change.tasks.map(({ title }) => title),
      });
      continue;
    }
    const { kind, task, previous } = change;
    if (kind === "add") {
      groups.push({
        kind,
        task,
        fields: [
          "repository",
          ...(task.parent ? (["parent"] as const) : []),
          ...changedScheduleFields(task),
        ],
      });
      continue;
    }
    if (kind === "remove") {
      groups.push({ kind, task, previous: task, fields: [] });
      continue;
    }
    let group = edited.get(task.id);
    if (!group) {
      group = { kind: "change", task, previous, fields: [] };
      edited.set(task.id, group);
      groups.push(group);
    }
    if (kind === "schedule")
      group.fields.push(...changedScheduleFields(task, previous));
    else group.fields.push(kind);
  }
  return groups;
}

export function changedSpan(before: string[], after: string[]) {
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < shortest - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  const from = Math.max(0, start - 1);
  const kept = Math.max(0, end - 1);
  return [before, after].map((order) => [
    ...(from ? ["…"] : []),
    ...order.slice(from, order.length - kept),
    ...(kept ? ["…"] : []),
  ]);
}
