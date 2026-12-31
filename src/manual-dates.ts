import { dayNumber, isoDate } from "./dates";
import type { PlanSettings, Task } from "./plan";
import { workCalendar } from "./work-calendar";

type Dates = Pick<Task, "start" | "finish" | "duration">;

/**
 * Keeps the dates and duration of a manual task consistent when one of them
 * changes. Returns undefined when the new value cannot be used.
 */
export function manualDates(
  task: Dates,
  change:
    | { duration: number }
    | { start: string | undefined }
    | { finish: string | undefined },
  calendar: PlanSettings["calendar"],
): Dates | undefined {
  const days = workCalendar(calendar);
  if ("duration" in change) {
    const { duration } = change;
    if (duration === 0) {
      const date = task.start ?? task.finish;
      return date ? { duration, start: date, finish: date } : { duration };
    }
    if (!task.start) return { duration };
    const first = days.onOrAfter(dayNumber(task.start));
    const last =
      first === undefined ? undefined : days.shift(first, duration - 1);
    const finish = isoDate(last);
    return finish ? { duration, finish } : undefined;
  }
  if (task.duration === 0) {
    const date = "start" in change ? change.start : change.finish;
    return { start: date, finish: date };
  }
  const { start, finish } = { ...task, ...change };
  if (!start || !finish) return change;
  if (finish < start) return undefined;
  return {
    ...change,
    duration: Math.max(1, days.count(dayNumber(start), dayNumber(finish))),
  };
}
