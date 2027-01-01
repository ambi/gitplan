import { dayNumber, isDate, isoDate } from "./dates";
import type { PlanSettings, Task } from "./plan";
import {
  decodeAssignments,
  type Resource,
  type ResourceSettings,
} from "./resources";
import { hasStarted, keepsStoredDates, taskMode } from "./schedule";
import { workCalendar } from "./work-calendar";

export function canUseEffort(task: Task) {
  return (
    !task.status &&
    !hasStarted(task) &&
    task.duration !== 0 &&
    !task.fixedStart &&
    !task.fixedFinish &&
    !keepsStoredDates(task)
  );
}

export function effortDuration(task: Task, settings: ResourceSettings) {
  if (
    !canUseEffort(task) ||
    !task.effortMinutes ||
    !Number.isSafeInteger(task.effortMinutes) ||
    task.effortMinutes <= 0
  )
    return undefined;
  const assigned = decodeAssignments(task.resourceAssignments ?? "", settings);
  if (!assigned) return undefined;
  const people = new Set(
    settings.resources
      .filter(({ kind }) => kind === "person")
      .map(({ id }) => id),
  );
  const rate = assigned.reduce(
    (sum, { percent, resourceId }) =>
      people.has(resourceId) ? sum + percent : sum,
    0,
  );
  if (!rate) return undefined;
  const perDay = BigInt(settings.dayMinutes) * BigInt(rate);
  return Number((BigInt(task.effortMinutes) * 100n + perDay - 1n) / perDay);
}

export function withEffortDurations(
  tasks: PlanTasks,
  settings?: ResourceSettings,
): PlanTasks {
  if (!settings) return tasks;
  const parents = new Set([...tasks.values()].map(({ parent }) => parent));
  return new Map(
    [...tasks].map(([id, task]) => {
      if (task.effortMinutes === undefined || parents.has(id))
        return [id, task];
      const duration = effortDuration(task, settings);
      return [
        id,
        duration === undefined
          ? { ...task, mode: "manual" }
          : { ...task, duration },
      ];
    }),
  );
}

type PlanTasks = ReadonlyMap<string, Task>;
type Calendar = ReturnType<typeof workCalendar>;

export function* taskWorkdays(task: Task, calendar: Calendar) {
  if (!isDate(task.start) || !isDate(task.finish) || task.start > task.finish)
    return;
  const start = dayNumber(task.start);
  const finish = dayNumber(task.finish);
  const manual = taskMode(task) === "manual";
  if (
    (manual || task.fixedStart === task.start) &&
    calendar.count(start, start) === 0
  )
    yield start;
  for (
    let day = calendar.onOrAfter(start);
    day !== undefined && day <= finish;
    day = calendar.shift(day, 1)
  ) {
    yield day;
  }
  if (
    (manual || task.fixedFinish === task.finish) &&
    calendar.count(finish, finish) === 0 &&
    (finish !== start || !(manual || task.fixedStart === task.start))
  )
    yield finish;
}

export function availableRate(
  resource: Resource,
  day: number,
  calendar: Calendar,
) {
  return calendar.count(day, day) &&
    !resource.daysOff?.includes(isoDate(day) ?? "")
    ? resource.capacity
    : 0;
}

export type LoadDay = {
  resourceId: string;
  date: string;
  available: number;
  assigned: number;
  excess: number;
  tasks: string[];
};

export function resourceLoad(
  tasks: Iterable<Task>,
  settings: ResourceSettings,
  calendar: PlanSettings["calendar"],
) {
  const all = [...tasks];
  const parents = new Set(all.map(({ parent }) => parent));
  const work = workCalendar(calendar);
  const resources = new Map(
    settings.resources.map((resource) => [resource.id, resource]),
  );
  const days = new Map<string, LoadDay>();
  const excluded: { id: string; reason: "assignments" | "unscheduled" }[] = [];
  for (const task of all) {
    if (
      task.status ||
      parents.has(task.id) ||
      task.duration === 0 ||
      !task.resourceAssignments
    )
      continue;
    const assigned = decodeAssignments(task.resourceAssignments, settings);
    if (!assigned) {
      excluded.push({ id: task.id, reason: "assignments" });
      continue;
    }
    if (
      !isDate(task.start) ||
      !isDate(task.finish) ||
      task.start > task.finish
    ) {
      excluded.push({ id: task.id, reason: "unscheduled" });
      continue;
    }
    for (const day of taskWorkdays(task, work)) {
      const date = isoDate(day);
      if (!date) continue;
      for (const { resourceId, percent } of assigned) {
        const resource = resources.get(resourceId);
        if (!resource) continue;
        const key = `${day}:${resourceId}`;
        const load = days.get(key) ?? {
          resourceId,
          date,
          available: availableRate(resource, day, work),
          assigned: 0,
          excess: 0,
          tasks: [],
        };
        load.assigned += percent;
        load.excess = Math.max(0, load.assigned - load.available);
        load.tasks.push(task.id);
        days.set(key, load);
      }
    }
  }
  return {
    days: [...days.values()].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.resourceId.localeCompare(b.resourceId),
    ),
    excluded,
  };
}
