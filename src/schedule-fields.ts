import { isDate } from "./dates";
import type { Dependency, IssueIdentity, Task } from "./plan";

export const dependencyTypes = ["FS", "SS", "FF", "SF"] as const;
export const scheduleProperties = [
  "start",
  "finish",
  "mode",
  "duration",
  "blockedBy",
  "dependencyDetails",
  "startNoEarlierThan",
  "fixedStart",
  "fixedFinish",
] as const;
export type ScheduleProperty = (typeof scheduleProperties)[number];

export function sameValue(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function withProperty<K extends ScheduleProperty>(
  task: Task,
  source: Task,
  key: K,
) {
  return { ...task, [key]: source[key] };
}

export function scheduleValues(task: Task) {
  return scheduleProperties.map((key) => task[key]);
}

export function decodeDependencies(
  task: Pick<Task, "repository" | "blockedBy" | "dependencyText">,
  predecessors: readonly IssueIdentity[],
): Dependency[] | undefined {
  if (!task.dependencyText) return [];
  const references = new Map(
    predecessors.map((issue) => [
      reference(task.repository, issue).toLowerCase(),
      issue.id,
    ]),
  );
  const seen = new Set<string>();
  const result: Dependency[] = [];
  for (const token of task.dependencyText.split(";")) {
    const match =
      /^((?:[\w.-]+\/[\w.-]+)?#\d+)\s+(FS|SS|FF|SF)([+-]\d+)?$/i.exec(
        token.trim(),
      );
    if (!match) return undefined;
    const key = match[1].toLowerCase();
    const lag = Number(match[3] ?? 0);
    const type = dependencyTypes.find(
      (type) => type === match[2].toUpperCase(),
    );
    if (!type || !Number.isSafeInteger(lag) || seen.has(key)) return undefined;
    seen.add(key);
    const from = references.get(key);
    if (from && task.blockedBy.includes(from)) result.push({ from, type, lag });
  }
  return result.sort((a, b) => a.from.localeCompare(b.from));
}

function reference(repository: string, issue: IssueIdentity) {
  return `${repository.toLowerCase() === issue.repository.toLowerCase() ? "" : issue.repository}#${issue.number}`;
}

export function encodeDependencies(
  task: Task,
  tasks: ReadonlyMap<string, Task>,
) {
  const references = new Map(
    task.predecessorRefs?.map((issue) => [issue.id, issue]),
  );
  const tokens = (task.dependencyDetails ?? []).flatMap(
    ({ from, type, lag }) => {
      if (!task.blockedBy.includes(from) || (lag === 0 && type === "FS"))
        return [];
      const issue = tasks.get(from) ?? references.get(from);
      if (!issue?.number) return [];
      return [
        `${reference(task.repository, issue)} ${type}${lag > 0 ? "+" : ""}${lag || ""}`,
      ];
    },
  );
  return tokens.sort().join("; ") || undefined;
}

export function decodeConstraints(text?: string) {
  const constraints: Pick<
    Task,
    "startNoEarlierThan" | "fixedStart" | "fixedFinish"
  > = {
    startNoEarlierThan: undefined,
    fixedStart: undefined,
    fixedFinish: undefined,
  };
  for (const entry of text?.split(";") ?? []) {
    const match = /^(start|finish)(>=|=)(\d{4}-\d{2}-\d{2})$/.exec(
      entry.trim(),
    );
    if (!match || !isDate(match[3])) continue;
    if (match[1] === "start") {
      if (match[2] === "=") constraints.fixedStart = match[3];
      else constraints.startNoEarlierThan = match[3];
    } else if (match[2] === "=") constraints.fixedFinish = match[3];
  }
  return constraints;
}

export function encodeConstraints(task: Task) {
  const retained =
    task.constraintText
      ?.split(";")
      .map((part) => part.trim())
      .filter(
        (part) =>
          part && !/^(?:start>=|start=|finish=)\d{4}-\d{2}-\d{2}$/.test(part),
      ) ?? [];
  if (task.startNoEarlierThan)
    retained.push(`start>=${task.startNoEarlierThan}`);
  if (task.fixedStart) retained.push(`start=${task.fixedStart}`);
  if (task.fixedFinish) retained.push(`finish=${task.fixedFinish}`);
  return retained.join("; ") || undefined;
}
