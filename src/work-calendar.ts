import { dayNumber } from "./dates";
import type { PlanSettings } from "./plan";

const firstDay = dayNumber("0000-01-01");
const lastDay = dayNumber("9999-12-31");
const weekday = (day: number) => ((((day + 3) % 7) + 7) % 7) + 1;

export function workCalendar(calendar: PlanSettings["calendar"]) {
  const weekdays = new Set(calendar.weekdays);
  const holidays = [...calendar.holidays, ...(calendar.companyHolidays ?? [])];
  const exceptions = new Map(holidays.map((date) => [dayNumber(date), false]));
  for (const date of calendar.workingDays)
    exceptions.set(dayNumber(date), true);

  let adjustment = 0;
  const changes = [...exceptions]
    .sort(([a], [b]) => a - b)
    .map(([day, working]) => {
      adjustment += Number(working) - Number(weekdays.has(weekday(day)));
      return { day, adjustment };
    });

  // The cumulative count makes even very large signed lags bounded in cost.
  function through(day: number) {
    const days = Math.max(0, Math.min(day, lastDay) - firstDay + 1);
    const weeks = Math.floor(days / 7);
    let count = weeks * weekdays.size;
    for (let rest = 0; rest < days % 7; rest++) {
      if (weekdays.has(weekday(firstDay + rest))) count++;
    }
    let low = 0;
    let high = changes.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (changes[middle].day <= day) low = middle + 1;
      else high = middle;
    }
    return count + (changes[low - 1]?.adjustment ?? 0);
  }

  function shift(day: number, offset: number) {
    if (!offset) return day;
    const target =
      offset > 0 ? through(day) + offset : through(day - 1) + offset + 1;
    if (target < 1 || target > through(lastDay)) return undefined;
    let low = firstDay;
    let high = lastDay;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (through(middle) >= target) high = middle;
      else low = middle + 1;
    }
    return low;
  }

  return {
    shift,
    onOrAfter: (day: number) => shift(day - 1, 1),
    onOrBefore: (day: number) => shift(day + 1, -1),
    difference: (start: number, finish: number) =>
      through(finish) - through(start),
    count: (start: number, finish: number) =>
      Math.max(0, through(finish) - through(start - 1)),
  };
}
