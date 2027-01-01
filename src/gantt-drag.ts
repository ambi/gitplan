import { dayNumber, isoDate } from "./dates";
import { type Delays, scheduleWithLeveling } from "./leveling";
import type { PlanSettings, Task } from "./plan";
import { effortDuration, withEffortDurations } from "./resource-schedule";
import type { ResourceSettings } from "./resources";
import {
  cyclicLinks,
  hasStarted,
  keepsStoredDates,
  shownDates,
  taskDependencies,
  taskMode,
} from "./schedule";
import { dependencyPatch } from "./schedule-fields";
import { workCalendar } from "./work-calendar";

export type DragKind = "move" | "resize";
export type DragConfig = Pick<PlanSettings, "calendar" | "anchor"> & {
  resources?: ResourceSettings;
  delays?: Delays;
};
export type Bar = { start: number; finish: number };
type Bars = ReadonlyMap<string, Bar>;
type Tasks = ReadonlyMap<string, Task>;

export type DragReason =
  | "holiday"
  | "minimum"
  | "dependency"
  | "planStart"
  | "constraint"
  | "latest"
  | "finishDriven"
  | "manualHoliday"
  | "conflict"
  | "noAnchor";

export type DragPreview = {
  patch: Partial<Task>;
  start: string;
  finish: string;
  reasons: DragReason[];
  /** Bars that the edit moves, including the dragged one. */
  moved: Map<string, Bar>;
};

export type DragBlock =
  "summary" | "closed" | "started" | "fixed" | "unreadable";

export function dragBlock(task: Task, summary: boolean): DragBlock | undefined {
  if (summary) return "summary";
  if (task.status) return "closed";
  if (hasStarted(task)) return "started";
  if (task.fixedStart || task.fixedFinish) return "fixed";
  if (taskMode(task) !== "manual" && keepsStoredDates(task))
    return "unreadable";
  return undefined;
}

export type LinkBlock = "self" | "linked" | "unreadable" | "cycle" | "limit";

/** Tells why a task cannot take the other end of a new FS dependency. */
export function linkBlock(
  tasks: Tasks,
  calendar: PlanSettings["calendar"],
  end: { from: string } | { to: string },
): (other: string) => LinkBlock | undefined {
  const cyclic = cyclicLinks(tasks, calendar, end);
  return (other) => {
    const [from, to] = "from" in end ? [end.from, other] : [other, end.to];
    const successor = tasks.get(to);
    if (from === to || !successor) return "self";
    if (successor.blockedBy.includes(from)) return "linked";
    if (successor.dependencyText && !successor.dependencyDetails)
      return "unreadable";
    if (cyclic.has(other)) return "cycle";
    return linkPatch(tasks, from, successor) ? undefined : "limit";
  };
}

export function linkPatch(tasks: Tasks, from: string, successor: Task) {
  return dependencyPatch(
    successor,
    [...taskDependencies(successor), { from, type: "FS", lag: 0 }],
    tasks,
  );
}

/** The bars that change position when a task is edited. */
export function movedBars(
  tasks: Tasks,
  config: DragConfig,
  bars: Bars,
  id: string,
  patch: Partial<Task>,
) {
  const edited = new Map(tasks);
  const task = tasks.get(id);
  if (task) {
    const duration = config.resources
      ? effortDuration(task, config.resources)
      : undefined;
    const resizing =
      duration !== undefined &&
      patch.duration !== undefined &&
      patch.duration !== duration;
    edited.set(id, {
      ...task,
      ...patch,
      ...(resizing ? { effortMinutes: undefined } : {}),
    });
  }
  const schedule = scheduleWithLeveling(
    edited,
    config,
    config.resources,
    config.delays,
  );
  const prepared = withEffortDurations(edited, config.resources);
  const moved = new Map<string, Bar>();
  for (const [id, bar] of bars) {
    const task = prepared.get(id);
    if (!task) continue;
    const dates = shownDates(task, schedule, config.anchor.date);
    if (!dates.start || !dates.finish) continue;
    const start = dayNumber(dates.start);
    const finish = dayNumber(dates.finish);
    if (start !== bar.start || finish !== bar.finish)
      moved.set(id, { start, finish });
  }
  return { edited, schedule, moved };
}

/**
 * Calculates what dropping a bar would do. Returns undefined when the dates
 * cannot be represented, so nothing may be dropped there.
 */
export function previewDrag({
  tasks,
  config,
  bars,
  id,
  kind,
  delta,
}: {
  tasks: Tasks;
  config: DragConfig;
  bars: Bars;
  id: string;
  kind: DragKind;
  /** Calendar days between the bar and the pointer. */
  delta: number;
}): DragPreview | undefined {
  const task = tasks.get(id);
  const bar = bars.get(id);
  if (!task || !bar) return undefined;
  const work = workCalendar(config.calendar);
  const manual = taskMode(task) === "manual";
  const wanted = {
    start: kind === "move" ? bar.start + delta : bar.start,
    finish: Math.max(
      kind === "move" ? -Infinity : bar.start,
      bar.finish + delta,
    ),
  };
  const start = isoDate(wanted.start);
  const finish = isoDate(wanted.finish);
  if (!start || !finish) return undefined;
  let patch: Partial<Task>;
  if (kind === "resize")
    patch = {
      duration: Math.max(1, work.count(wanted.start, wanted.finish)),
      ...(manual ? { finish } : {}),
    };
  else patch = manual ? { start, finish } : { startNoEarlierThan: start };

  const { edited, schedule, moved } = movedBars(tasks, config, bars, id, patch);
  const dates = shownDates(
    edited.get(id) ?? task,
    schedule,
    config.anchor.date,
  );
  if (!dates.start || !dates.finish) return undefined;
  const placed = {
    start: dayNumber(dates.start),
    finish: dayNumber(dates.finish),
  };
  const nonworking = (day: number) => work.count(day, day) === 0;

  function reasons(): DragReason[] {
    if (!config.anchor.date && !manual) return ["noAnchor"];
    const shortened =
      kind === "resize" && bar && bar.finish + delta < bar.start
        ? (["minimum"] as const)
        : [];
    if (manual)
      return [
        ...shortened,
        ...(nonworking(wanted.start) || nonworking(wanted.finish)
          ? (["manualHoliday"] as const)
          : []),
        ...(schedule.warnings.has(id) ? (["conflict"] as const) : []),
      ];
    if (kind === "resize") {
      if (placed.start !== wanted.start) return ["finishDriven"];
      if (shortened.length) return [...shortened];
      return placed.finish === wanted.finish ? [] : ["holiday"];
    }
    if (placed.start === wanted.start) return [];
    const next = work.onOrAfter(wanted.start);
    if (placed.start === next) return ["holiday"];
    if (next === undefined || placed.start < next) return ["constraint"];
    return [laterReason()];
  }

  function laterReason(): DragReason {
    const free = new Map(edited);
    const seen = new Set<string>();
    for (
      let current = free.get(id);
      current && !seen.has(current.id);
      current = free.get(current.parent ?? "")
    ) {
      seen.add(current.id);
      free.set(current.id, { ...current, blockedBy: [] });
    }
    const independent = scheduleWithLeveling(
      free,
      config,
      config.resources,
      config.delays,
    ).dates.get(id)?.start;
    if (independent && dayNumber(independent) < placed.start)
      return "dependency";
    if (task && taskMode(task) === "alap") return "latest";
    const finishBound = task?.finishNoEarlierThan;
    const lower = finishBound
      ? work.shift(
          work.onOrAfter(dayNumber(finishBound)) ?? dayNumber(finishBound),
          -Math.max(0, (task.duration ?? 1) - 1),
        )
      : undefined;
    return lower === placed.start ? "constraint" : "planStart";
  }

  return {
    patch,
    start: dates.start,
    finish: dates.finish,
    reasons: reasons(),
    moved,
  };
}
