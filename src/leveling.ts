import { dayNumber, isDate } from "./dates";
import { orderTasks, type Plan, type PlanSettings, type Task } from "./plan";
import { resourceLoad, withEffortDurations } from "./resource-schedule";
import { decodeAssignments, type ResourceSettings } from "./resources";
import {
  calculateSchedule,
  hasStarted,
  keepsStoredDates,
  type ScheduleProblem,
  taskMode,
} from "./schedule";
import { sameValue } from "./schedule-fields";
import { workCalendar } from "./work-calendar";

export type Delays = Record<string, number>;
export type LevelingSettings = {
  version: 1;
  projectId: string;
  delays: Delays;
  previous: Delays;
};

type Tasks = Plan["tasks"];
type Schedule = ReturnType<typeof calculateSchedule>;
type Failure = "anchor" | "reverse" | "input" | "horizon";

export function parseLeveling(contents: string, projectId: string) {
  let value: LevelingSettings | null;
  try {
    value = JSON.parse(contents);
  } catch {
    return undefined;
  }
  if (value?.version !== 1 || value.projectId !== projectId) return undefined;
  const entries = [value.delays, value.previous ?? {}];
  if (
    entries.some(
      (entry) =>
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry) ||
        Object.values(entry).some(
          (days) => !Number.isSafeInteger(days) || days <= 0,
        ),
    )
  )
    return undefined;
  return {
    version: 1 as const,
    projectId,
    delays: value.delays,
    previous: value.previous ?? {},
  };
}

function mover(task: Task, parents: Set<string | undefined>) {
  return (
    !parents.has(task.id) &&
    !task.status &&
    !hasStarted(task) &&
    task.duration !== 0 &&
    !task.fixedStart &&
    !task.fixedFinish &&
    taskMode(task) === "asap" &&
    !keepsStoredDates(task)
  );
}

function predecessors(tasks: Tasks, candidates: Task[]) {
  const children = Map.groupBy(tasks.values(), ({ parent }) => parent);
  return new Map(
    candidates.map(({ id }) => {
      const ancestors = new Set([id]);
      for (const child of ancestors) {
        const parent = tasks.get(child)?.parent;
        if (parent && tasks.has(parent)) ancestors.add(parent);
      }
      const dependencies = new Set(
        [...ancestors].flatMap((key) => tasks.get(key)?.blockedBy ?? []),
      );
      for (const predecessor of dependencies) {
        for (const child of children.get(predecessor) ?? [])
          dependencies.add(child.id);
      }
      dependencies.delete(id);
      return [id, [...dependencies]];
    }),
  );
}

function levelSchedule(
  tasks: Tasks,
  config: Pick<PlanSettings, "calendar" | "anchor">,
  base: Schedule,
  delays: Delays,
) {
  if (
    config.anchor.direction === "from-finish" ||
    !config.anchor.date ||
    !Object.keys(delays).length
  )
    return base;
  const work = workCalendar(config.calendar);
  const parents = new Set([...tasks.values()].map(({ parent }) => parent));
  const lower = new Map<string, number>();
  const fixed = new Map<
    string,
    NonNullable<ReturnType<Schedule["dates"]["get"]>>
  >();
  for (const [id, task] of tasks) {
    const dates = base.dates.get(id);
    if (!parents.has(id) && taskMode(task) === "alap" && dates)
      fixed.set(id, dates);
    if (
      hasStarted(task) &&
      task.start &&
      task.finish &&
      !parents.has(id) &&
      !task.status
    ) {
      fixed.set(id, {
        start: task.start,
        finish: task.finish,
        milestone: task.duration === 0,
      });
    }
    if (!dates?.start || !Object.hasOwn(delays, id) || !mover(task, parents))
      continue;
    const start = work.shift(dayNumber(dates.start), delays[id]);
    if (start !== undefined) lower.set(id, start);
  }
  return calculateSchedule(tasks, config.calendar, config.anchor, {
    lower,
    fixed,
  });
}

export function scheduleWithLeveling(
  tasks: Tasks,
  config: Pick<PlanSettings, "calendar" | "anchor">,
  resources?: ResourceSettings,
  delays: Delays = {},
) {
  const prepared = withEffortDurations(tasks, resources);
  const base = calculateSchedule(prepared, config.calendar, config.anchor);
  return levelSchedule(prepared, config, base, delays);
}

export async function committedPlanKey(plan: Plan, tasks: Tasks = plan.tasks) {
  const input = JSON.stringify([
    plan.settings,
    plan.resources,
    [...tasks.values()].map(
      ({
        title: _title,
        description: _description,
        assignees: _assignees,
        ...task
      }) => task,
    ),
  ]);
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

const violationKey = (problem: ScheduleProblem) =>
  JSON.stringify([
    problem.id,
    problem.kind,
    problem.kind === "dependency" ? problem.from : undefined,
  ]);
const relevant = (problem: ScheduleProblem) =>
  problem.kind === "constraint" || problem.kind === "dependency";

export function scheduledWork(tasks: Tasks, schedule: Schedule) {
  return [...tasks.values()].map((task) =>
    hasStarted(task) || task.status
      ? task
      : {
          ...task,
          start: schedule.dates.get(task.id)?.start,
          finish: schedule.dates.get(task.id)?.finish,
        },
  );
}

export function createLeveling(
  tasks: Tasks,
  config: PlanSettings,
  resources: ResourceSettings,
  saved: Delays,
  horizon?: string,
  restore?: Delays,
) {
  const prepared = withEffortDurations(tasks, resources);
  const base = calculateSchedule(prepared, config.calendar, config.anchor);
  const before = levelSchedule(prepared, config, base, saved);
  const last = [...before.dates.values()].reduce(
    (end, { finish }) => (finish && finish > end ? finish : end),
    "",
  );
  const end = horizon ?? last;
  const unplaced = new Map<string, "capacity" | "constraint">();
  const loadBefore = resourceLoad(
    scheduledWork(prepared, before),
    resources,
    config.calendar,
  );
  let failure: Failure | undefined;
  if (!config.anchor.date) failure = "anchor";
  else if (config.anchor.direction === "from-finish") failure = "reverse";
  else if (
    base.cycles.length ||
    loadBefore.excluded.length ||
    [...tasks.values()].some(
      (task) =>
        (!!task.dependencyText && !task.dependencyDetails) ||
        (task.effortMinutes !== undefined &&
          prepared.get(task.id)?.mode === "manual") ||
        (task.resourceAssignments &&
          !decodeAssignments(task.resourceAssignments, resources)),
    )
  )
    failure = "input";
  else if (!isDate(end) || end < config.anchor.date) failure = "horizon";
  const work = workCalendar(config.calendar);
  const parents = new Set([...prepared.values()].map(({ parent }) => parent));
  const candidates = orderTasks(prepared)
    .map(({ task }) => task)
    .filter((task) => mover(task, parents) && base.dates.get(task.id)?.start);
  const dependencies = predecessors(prepared, candidates);
  const baselineProblems = new Map(
    before.problems
      .filter(relevant)
      .map((problem) => [
        violationKey(problem),
        "days" in problem ? problem.days : 0,
      ]),
  );
  const preservesConstraints = (next: Schedule) =>
    next.problems.every(
      (problem) =>
        !relevant(problem) ||
        ("days" in problem &&
          problem.days <= (baselineProblems.get(violationKey(problem)) ?? 0)),
    );
  const fallback = new Set<string>();
  let delays: Delays = { ...(restore ?? saved) };
  let after = restore ? levelSchedule(prepared, config, base, restore) : before;
  if (!failure && !restore) {
    let restart: boolean;
    do {
      restart = false;
      delays = Object.fromEntries(
        [...fallback].flatMap((id) =>
          Object.hasOwn(saved, id) ? [[id, saved[id]]] : [],
        ),
      );
      after = levelSchedule(prepared, config, base, delays);
      const pending = new Set(
        candidates.filter(({ id }) => !fallback.has(id)).map(({ id }) => id),
      );
      const reserved = new Set(
        [...prepared.keys()].filter((id) => !pending.has(id)),
      );
      while (pending.size) {
        const ready = candidates.filter(
          ({ id }) =>
            pending.has(id) &&
            dependencies
              .get(id)
              ?.every((predecessor) => !pending.has(predecessor)),
        );
        const ordered = ready.length
          ? ready
          : candidates.filter(({ id }) => pending.has(id));
        ordered.sort(
          (a, b) =>
            (base.slack.get(a.id) ?? Infinity) -
            (base.slack.get(b.id) ?? Infinity),
        );
        const task = ordered[0];
        const id = task.id;
        const baseStart = base.dates.get(id)?.start;
        const possible = after.dates.get(id)?.start;
        let reason: "capacity" | "constraint" = "capacity";
        let accepted = false;
        for (
          let day = possible ? work.onOrAfter(dayNumber(possible)) : undefined;
          day !== undefined && day <= dayNumber(end);
          day = work.shift(day, 1)
        ) {
          const proposed = { ...delays };
          const delay = baseStart
            ? work.difference(dayNumber(baseStart), day)
            : 0;
          if (delay > 0 && possible && day > dayNumber(possible))
            proposed[id] = delay;
          const result = levelSchedule(prepared, config, base, proposed);
          const dates = result.dates.get(id);
          if (dates?.start && dayNumber(dates.start) < day) {
            reason = "constraint";
            break;
          }
          if (
            !dates?.start ||
            !dates.finish ||
            dayNumber(dates.start) !== day ||
            dates.finish > end ||
            !preservesConstraints(result) ||
            [...reserved].some(
              (key) =>
                !parents.has(key) &&
                !sameValue(result.dates.get(key), after.dates.get(key)),
            )
          ) {
            reason = "constraint";
            continue;
          }
          const occupied = scheduledWork(prepared, result).filter(
            (entry) =>
              !parents.has(entry.id) &&
              (entry.id === id || reserved.has(entry.id)),
          );
          const clashes = resourceLoad(
            occupied,
            resources,
            config.calendar,
          ).days;
          if (
            clashes.some((load) => load.excess > 0 && load.tasks.includes(id))
          )
            continue;
          delays = proposed;
          after = result;
          pending.delete(id);
          reserved.add(id);
          accepted = true;
          break;
        }
        if (!accepted) {
          fallback.add(id);
          unplaced.set(id, reason);
          restart = true;
          break;
        }
      }
    } while (restart);
    if (
      !preservesConstraints(after) ||
      [...fallback].some(
        (id) => !sameValue(after.dates.get(id), before.dates.get(id)),
      )
    ) {
      delays = { ...saved };
      after = before;
    }
  }
  const remaining = resourceLoad(
    scheduledWork(prepared, after),
    resources,
    config.calendar,
  ).days.filter(({ excess }) => excess > 0);
  const resolved = loadBefore.days.filter(
    ({ resourceId, date, excess }) =>
      excess > 0 &&
      !remaining.some(
        (row) => row.resourceId === resourceId && row.date === date,
      ),
  );
  return {
    before,
    after,
    delays,
    unplaced,
    remaining,
    resolved,
    horizon: end,
    failure,
  };
}
