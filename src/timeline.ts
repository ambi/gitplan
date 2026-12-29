import type { TaskRow } from "./plan";

const millisecondsPerDay = 86_400_000;

export function dayNumber(date: string) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / millisecondsPerDay);
}

export function localToday(now: Date) {
  return dayNumber(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
  );
}

function dateOf(day: number) {
  return new Date(day * millisecondsPerDay);
}

function monthStart(day: number, offset = 0) {
  const date = dateOf(day);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.getTime() / millisecondsPerDay;
}

export type Scale = "day" | "week" | "month";
export const dayWidths: Record<Scale, number> = { day: 42, week: 15, month: 4 };

export function timeline(rows: TaskRow[], today: number) {
  const bars = new Map<
    string,
    { start: number; finish: number; row: number }
  >();
  let first = today;
  let last = today;
  let firstTask = Infinity;
  rows.forEach(({ task }, row) => {
    if (!task.start || !task.finish) return;
    const start = dayNumber(task.start);
    const finish = dayNumber(task.finish);
    if (!Number.isFinite(start) || !Number.isFinite(finish) || finish < start)
      return;
    bars.set(task.id, { start, finish, row });
    first = Math.min(first, start);
    last = Math.max(last, finish);
    firstTask = Math.min(firstTask, start);
  });

  const arrows = rows.flatMap(({ task }) => {
    const to = bars.get(task.id);
    if (!to) return [];
    return task.blockedBy.flatMap((id) => {
      const from = bars.get(id);
      return from ? [{ from, to }] : [];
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
