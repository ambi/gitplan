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

export function isDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(dayNumber(value)) &&
    isoDate(dayNumber(value)) === value
  );
}
