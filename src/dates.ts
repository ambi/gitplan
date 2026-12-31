const millisecondsPerDay = 86_400_000;

export function dayNumber(date: string) {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / millisecondsPerDay);
}

export function dateOf(day: number) {
  return new Date(day * millisecondsPerDay);
}

export function isoDate(day: number | undefined) {
  if (day === undefined) return undefined;
  const date = dateOf(day);
  const year = date.getUTCFullYear();
  return year >= 0 && year <= 9999
    ? date.toISOString().slice(0, 10)
    : undefined;
}

/** Includes both ends. Empty when they are in the wrong order. */
export function datesBetween(from: string, to: string) {
  const dates: string[] = [];
  for (let day = dayNumber(from); day <= dayNumber(to); day++) {
    const date = isoDate(day);
    if (date) dates.push(date);
  }
  return dates;
}

const weekdays = {
  ja: ["日", "月", "火", "水", "木", "金", "土"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

export const weekdayOf = (day: number, language: "ja" | "en") =>
  weekdays[language][dateOf(day).getUTCDay()];

export const dateStyles = ["iso", "weekday", "short"] as const;
/** How the table shows dates: 2027-01-08, 2027-01-08 (Fri), or 1/8 (Fri). */
export type DateStyle = (typeof dateStyles)[number];

export function dateParts(
  date: string,
  style: DateStyle,
  language: "ja" | "en",
) {
  if (style === "iso") return { date, weekday: "" };
  const [, month, day] = date.split("-").map(Number);
  return {
    date: style === "short" ? `${month}/${day}` : date,
    weekday: ` (${weekdayOf(dayNumber(date), language)})`,
  };
}

export function formatDate(
  value: string,
  style: DateStyle,
  language: "ja" | "en",
) {
  const { date, weekday } = dateParts(value, style, language);
  return date + weekday;
}

export function isDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(dayNumber(value)) &&
    isoDate(dayNumber(value)) === value
  );
}
