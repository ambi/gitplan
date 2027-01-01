import { dateOf, dayNumber } from "./dates";
import type { PlanSettings, TaskRow } from "./plan";
import { taskDependencies } from "./schedule";
import { workCalendar } from "./work-calendar";

export function localToday(now: Date) {
  return dayNumber(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
  );
}

function monthStart(day: number, offset = 0) {
  const date = dateOf(day);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return Math.floor(date.getTime() / 86_400_000);
}

export type Scale = "day" | "week" | "month";
export const dayWidths: Record<Scale, number> = { day: 42, week: 15, month: 4 };

export function timeline(
  rows: TaskRow[],
  today: number,
  comparison: Iterable<{ start?: string; finish?: string }> = [],
) {
  const bars = new Map<
    string,
    { start: number; finish: number; row: number }
  >();
  let first = today;
  let last = today;
  let firstTask = Infinity;
  rows.forEach(({ task }, row) => {
    if (task.status === "cancelled" || !task.start || !task.finish) return;
    const start = dayNumber(task.start);
    const finish = dayNumber(task.finish);
    if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start)
      return;
    bars.set(task.id, { start, finish, row });
    first = Math.min(first, start);
    last = Math.max(last, finish);
    firstTask = Math.min(firstTask, start);
  });
  for (const { start, finish } of comparison) {
    if (start && finish && finish >= start) {
      first = Math.min(first, dayNumber(start));
      last = Math.max(last, dayNumber(finish));
    }
  }

  const arrows = rows.flatMap(({ task }) => {
    const to = bars.get(task.id);
    if (!to) return [];
    return taskDependencies(task).flatMap((dependency) => {
      const from = bars.get(dependency.from);
      return from ? [{ from, to, type: dependency.type }] : [];
    });
  });

  return {
    first: monthStart(first, -1),
    end: monthStart(last, 2),
    initial: Number.isFinite(firstTask) ? firstTask : today,
    bars,
    arrows,
  };
}

export function ticks(from: number, to: number, scale: Scale) {
  const weekday = dateOf(from).getUTCDay();
  const first =
    scale === "month"
      ? monthStart(from)
      : scale === "week"
        ? from - ((weekday + 6) % 7)
        : from;
  const dates: { day: number; date: Date; length: number }[] = [];
  for (let day = first; day < to; ) {
    const next =
      scale === "month" ? monthStart(day, 1) : day + (scale === "week" ? 7 : 1);
    dates.push({ day, date: dateOf(day), length: next - day });
    day = next;
  }
  return dates;
}

const ordinaryWeek: PlanSettings["calendar"] = {
  weekdays: [1, 2, 3, 4, 5],
  holidays: [],
  workingDays: [],
};

/** Runs of days off. Holidays are kept apart from the weekly days off. */
export function offDays(
  from: number,
  to: number,
  calendar: PlanSettings["calendar"] = ordinaryWeek,
) {
  const work = workCalendar(calendar);
  const holidays = new Set(
    [...calendar.holidays, ...(calendar.companyHolidays ?? [])].map(dayNumber),
  );
  const runs: { day: number; length: number; holiday: boolean }[] = [];
  for (let day = from; day < to; day++) {
    if (work.count(day, day)) continue;
    const holiday = holidays.has(day);
    const last = runs.at(-1);
    if (last?.holiday === holiday && last.day + last.length === day)
      last.length++;
    else runs.push({ day, length: 1, holiday });
  }
  return runs;
}
