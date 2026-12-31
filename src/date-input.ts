import { datesBetween, isDate } from "./dates";

export type DateRange = { first: string; last: string };
export type DateProblem = {
  kind: "unreadable" | "wrongOrder" | "tooLong";
  text: string;
};
type DateReading = {
  ranges: DateRange[];
  /** Sorted, without duplicates. Empty when there is a problem. */
  dates: string[];
  problem?: DateProblem;
};

const longestRange = 366;
const day = String.raw`(?:(\d{4})[-/.年])?(\d{1,2})[-/.月](\d{1,2})日?`;
const single = new RegExp(`^${day}$`);
const range = new RegExp(`^${day}[-–—~〜]${day}$`);
const sameMonth = new RegExp(String.raw`^(${day})[-–—~〜](\d{1,2})日?$`);

const iso = (year: number, month: string, date: string) =>
  `${year}-${month.padStart(2, "0")}-${date.padStart(2, "0")}`;

/** Without a year, takes the first such date that is not before `from`. */
function resolve(
  year: string | undefined,
  month: string,
  date: string,
  from: string,
) {
  if (year) {
    const value = iso(Number(year), month, date);
    return isDate(value) ? value : undefined;
  }
  // February 29 can be up to eight years away.
  for (
    let next = Number(from.slice(0, 4)), end = next + 8;
    next <= end;
    next++
  ) {
    const value = iso(next, month, date);
    if (value >= from && isDate(value)) return value;
  }
  return undefined;
}

function readRange(text: string, today: string): DateRange | undefined {
  const one = single.exec(text);
  if (one) {
    const first = resolve(one[1], one[2], one[3], today);
    return first ? { first, last: first } : undefined;
  }
  const two = range.exec(text);
  if (two) {
    const first = resolve(two[1], two[2], two[3], today);
    const last = first && resolve(two[4], two[5], two[6], first);
    return first && last ? { first, last } : undefined;
  }
  const days = sameMonth.exec(text);
  if (days) {
    const first = resolve(days[2], days[3], days[4], today);
    const last =
      first && resolve(first.slice(0, 4), first.slice(5, 7), days[5], first);
    return first && last ? { first, last } : undefined;
  }
  return undefined;
}

/** Reads dates and ranges such as "1/11, 12/29-1/3", also when pasted. */
export function readDates(input: string, today: string): DateReading {
  const entries = input
    .normalize("NFKC")
    // Weekdays that spreadsheets and calendars add, such as "(金)".
    .replace(/\([^()]*\)/g, " ")
    .replace(/(\d日?)\s*([-–—~〜])\s*(?=\d)/g, "$1$2")
    .replace(/([年月])\s+(?=\d)/g, "$1")
    .split(/[\s,、;]+/)
    .filter(Boolean);
  const ranges: DateRange[] = [];
  const dates = new Set<string>();
  for (const text of entries) {
    const read = readRange(text, today);
    const kind = !read
      ? "unreadable"
      : read.first > read.last
        ? "wrongOrder"
        : undefined;
    if (!read || kind)
      return {
        ranges: [],
        dates: [],
        problem: { kind: kind ?? "unreadable", text },
      };
    const days = datesBetween(read.first, read.last);
    if (days.length > longestRange)
      return { ranges: [], dates: [], problem: { kind: "tooLong", text } };
    ranges.push(read);
    for (const date of days) dates.add(date);
  }
  return { ranges, dates: [...dates].sort() };
}
