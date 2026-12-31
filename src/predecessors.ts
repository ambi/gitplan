import type { Dependency, TaskRow } from "./plan";
import { dependencyTypes } from "./schedule-fields";

export type PredecessorReading =
  | { dependencies: Dependency[] }
  | { part: string; problem: "format" | "unknown" | "duplicate" };

/** Reads text such as "3FS+2d, 4". Task numbers are looked up in `ids`. */
export function readPredecessors(
  value: string,
  ids: ReadonlyMap<string, string>,
): PredecessorReading {
  const dependencies: Dependency[] = [];
  const parts = value
    .split(/[,;、，]/)
    .map((part) => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    const match =
      /^([0-9]+(?:\.[0-9]+)*)\s*(FS|SS|FF|SF)?\s*(?:([+-]\d+)\s*d?)?$/i.exec(
        part,
      );
    const lag = Number(match?.[3] ?? 0);
    const type = dependencyTypes.find(
      (type) => type === (match?.[2] ?? "FS").toUpperCase(),
    );
    if (!match || !type || !Number.isSafeInteger(lag))
      return { part, problem: "format" };
    const from = ids.get(match[1]);
    if (!from) return { part, problem: "unknown" };
    if (dependencies.some((known) => known.from === from))
      return { part, problem: "duplicate" };
    dependencies.push({ from, type, lag });
  }
  return { dependencies };
}

/** A finish-to-start dependency without a lag needs only the task's number. */
export function formatDependencies(
  dependencies: readonly Dependency[],
  wbs: ReadonlyMap<string, string>,
) {
  return dependencies
    .flatMap(({ from, type, lag }) => {
      const number = wbs.get(from);
      if (!number) return [];
      if (type === "FS" && !lag) return [number];
      return [`${number}${type}${lag ? `${lag > 0 ? "+" : ""}${lag}d` : ""}`];
    })
    .join(", ");
}

/** Tasks whose number or name matches, with an exact number first. */
export function findTasks(rows: readonly TaskRow[], query: string) {
  const words = query.trim().toLowerCase();
  const exact = rows.filter(({ wbs }) => wbs === words);
  return [
    ...exact,
    ...rows.filter(
      (row) =>
        !exact.includes(row) && row.task.title.toLowerCase().includes(words),
    ),
  ];
}
