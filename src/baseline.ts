import { dayNumber, isDate, isoDate } from "./dates";
import { orderTasks, type Plan, type Task } from "./plan";
import { taskWorkdays } from "./resource-schedule";
import { decodeAssignments, type Resource } from "./resources";
import { workCalendar } from "./work-calendar";

type WorkPeriod = { from: string; to: string; minutes: number };
type BaselineWork = {
  resourceId: string;
  kind: Resource["kind"];
  days: WorkPeriod[];
};
type BaselineTask = {
  id: string;
  parent?: string;
  wbs: string;
  status: NonNullable<Task["status"]>;
  start?: string;
  finish?: string;
  duration?: number;
  effortMinutes?: number;
  work: BaselineWork[];
};
export type Baseline = {
  version: 1;
  projectId: string;
  id: string;
  name: string;
  savedAt: string;
  tasks: BaselineTask[];
};
export type BaselineEntry = Pick<Baseline, "id" | "name" | "savedAt">;
export const baselineId = /^[a-zA-Z0-9_-]+$/;

export function captureBaseline(
  plan: Plan,
  id: string,
  name: string,
  savedAt: string,
): Baseline | undefined {
  const settings = plan.resources;
  const config = plan.settings?.config;
  if (
    !settings ||
    !config ||
    !baselineId.test(id) ||
    !name.trim() ||
    !Number.isFinite(Date.parse(savedAt))
  )
    return undefined;
  const resources = new Map(
    settings.resources.map((resource) => [resource.id, resource]),
  );
  const parents = new Set([...plan.tasks.values()].map(({ parent }) => parent));
  const calendar = workCalendar(config.calendar);
  const tasks: BaselineTask[] = [];
  for (const { task, wbs } of orderTasks(plan.tasks)) {
    const assignments = decodeAssignments(
      task.resourceAssignments ?? "",
      settings,
    );
    if (!assignments || task.number <= 0) return undefined;
    const work: BaselineWork[] = [];
    if (
      task.status !== "cancelled" &&
      task.duration !== 0 &&
      !parents.has(task.id)
    ) {
      const rate = assignments.reduce(
        (sum, { resourceId, percent }) =>
          resources.get(resourceId)?.kind === "person" ? sum + percent : sum,
        0,
      );
      const total = (settings.dayMinutes * rate) / 100;
      const effort = task.effortMinutes;
      if (
        effort !== undefined &&
        (!Number.isSafeInteger(effort) || effort <= 0 || !rate)
      )
        return undefined;
      const assigned = assignments.flatMap(({ resourceId, percent }) => {
        const kind = resources.get(resourceId)?.kind;
        if (!kind) return [];
        const record: BaselineWork = { resourceId, kind, days: [] };
        work.push(record);
        return [{ record, percent }];
      });
      let index = 0;
      for (const day of taskWorkdays(task, calendar)) {
        const date = isoDate(day);
        if (!date) continue;
        for (const { record, percent } of assigned) {
          const reserved = (settings.dayMinutes * percent) / 100;
          const minutes =
            record.kind === "person" && effort !== undefined
              ? Math.min(
                  reserved,
                  (Math.max(0, effort - total * index) * percent) / rate,
                )
              : reserved;
          if (!minutes) continue;
          const last = record.days.at(-1);
          if (
            last &&
            last.minutes === minutes &&
            dayNumber(last.to) + 1 === day
          )
            last.to = date;
          else record.days.push({ from: date, to: date, minutes });
        }
        index++;
      }
    }
    const { id, parent, start, finish, duration, effortMinutes } = task;
    tasks.push({
      id,
      parent,
      wbs,
      status: task.status ?? "open",
      start,
      finish,
      duration,
      effortMinutes,
      work,
    });
  }
  return {
    version: 1,
    projectId: plan.project.id,
    id,
    name: name.trim(),
    savedAt,
    tasks,
  };
}

export function parseBaseline(
  contents: string,
  projectId: string,
  id: string,
): Baseline | undefined {
  let value: Baseline | null;
  try {
    value = JSON.parse(contents);
  } catch {
    return undefined;
  }
  if (
    value?.version !== 1 ||
    value.projectId !== projectId ||
    value.id !== id ||
    !baselineId.test(id) ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    typeof value.savedAt !== "string" ||
    !Number.isFinite(Date.parse(value.savedAt)) ||
    !Array.isArray(value.tasks)
  )
    return undefined;
  const seen = new Set<string>();
  for (const task of value.tasks) {
    if (
      !task ||
      typeof task.id !== "string" ||
      !task.id ||
      seen.has(task.id) ||
      (task.parent !== undefined && typeof task.parent !== "string") ||
      typeof task.wbs !== "string" ||
      !["open", "completed", "cancelled"].includes(task.status) ||
      (task.start !== undefined && !isDate(task.start)) ||
      (task.finish !== undefined && !isDate(task.finish)) ||
      (task.duration !== undefined &&
        (!Number.isSafeInteger(task.duration) || task.duration < 0)) ||
      (task.effortMinutes !== undefined &&
        (!Number.isSafeInteger(task.effortMinutes) ||
          task.effortMinutes < 1)) ||
      !Array.isArray(task.work) ||
      task.work.some(
        (work: BaselineWork) =>
          !work ||
          typeof work.resourceId !== "string" ||
          (work.kind !== "person" && work.kind !== "equipment") ||
          !Array.isArray(work.days) ||
          work.days.some(
            (day: WorkPeriod) =>
              !day ||
              !isDate(day.from) ||
              !isDate(day.to) ||
              day.from > day.to ||
              !Number.isFinite(day.minutes) ||
              day.minutes <= 0,
          ),
      )
    )
      return undefined;
    seen.add(task.id);
  }
  return value;
}

const delta = (saved?: string, current?: string) =>
  saved && current ? dayNumber(current) - dayNumber(saved) : undefined;

export function compareBaseline(baseline: Baseline, current: Plan["tasks"]) {
  const saved = new Map(baseline.tasks.map((task) => [task.id, task]));
  return [...new Set([...current.keys(), ...saved.keys()])].map((id) => {
    const now = current.get(id);
    const then = saved.get(id);
    const kind:
      | "added"
      | "removed"
      | "cancelled"
      | "unscheduled"
      | "scheduled" = !then
      ? "added"
      : !now
        ? "removed"
        : now.status === "cancelled"
          ? "cancelled"
          : !now.start || !now.finish
            ? "unscheduled"
            : "scheduled";
    return {
      id,
      kind,
      saved: then,
      current: now,
      startDelta: delta(then?.start, now?.start),
      finishDelta: delta(then?.finish, now?.finish),
    };
  });
}
