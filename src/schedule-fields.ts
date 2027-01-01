import { isDate } from "./dates";
import type { Dependency, IssueIdentity, Task } from "./plan";

export const dependencyTypes = ["FS", "SS", "FF", "SF"] as const;
export const constraintProperties = {
  "start>=": "startNoEarlierThan",
  "start<=": "startNoLaterThan",
  "finish>=": "finishNoEarlierThan",
  "finish<=": "finishNoLaterThan",
  "start=": "fixedStart",
  "finish=": "fixedFinish",
} as const;

const constraintKeys = Object.values(constraintProperties);
export const scheduleProperties = [
  "start",
  "finish",
  "mode",
  "duration",
  "blockedBy",
  "dependencyDetails",
  ...constraintKeys,
  "deadline",
  "progress",
  "actualFinish",
  "status",
  "assignees",
  "resourceAssignments",
  "effortMinutes",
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

/** The edit that sets a task's predecessors, or undefined beyond GitHub's limits. */
export function dependencyPatch(
  task: Task,
  dependencies: readonly Dependency[],
  tasks: ReadonlyMap<string, Task>,
): Pick<Task, "blockedBy" | "dependencyDetails"> | undefined {
  const patch = {
    blockedBy: dependencies.map(({ from }) => from).sort(),
    dependencyDetails: dependencies
      .filter(({ type, lag }) => type !== "FS" || lag !== 0)
      .sort((a, b) => a.from.localeCompare(b.from)),
  };
  // An issue that does not exist yet could still receive the longest number.
  const references = new Map(
    [...tasks].map(([id, issue]) => [
      id,
      issue.number ? issue : { ...issue, number: Number.MAX_SAFE_INTEGER },
    ]),
  );
  const text = encodeDependencies({ ...task, ...patch }, references) ?? "";
  return dependencies.length > 50 ||
    new TextEncoder().encode(text).length > 1024
    ? undefined
    : patch;
}

function constraintToken(entry: string) {
  const match = /^(start|finish)(>=|<=|=)(\d{4}-\d{2}-\d{2})$/.exec(
    entry.trim(),
  );
  if (!match || !isDate(match[3])) return undefined;
  const operator =
    `${match[1]}${match[2]}` as keyof typeof constraintProperties;
  return [constraintProperties[operator], match[3]] as const;
}

export function decodeConstraints(text?: string) {
  const constraints: Partial<Pick<Task, (typeof constraintKeys)[number]>> = {};
  for (const key of constraintKeys) constraints[key] = undefined;
  for (const entry of text?.split(";") ?? []) {
    const token = constraintToken(entry);
    if (token) constraints[token[0]] = token[1];
  }
  return constraints;
}

export function encodeConstraints(task: Task) {
  const retained =
    task.constraintText
      ?.split(";")
      .map((part) => part.trim())
      .filter((part) => part && !constraintToken(part)) ?? [];
  for (const [operator, key] of Object.entries(constraintProperties)) {
    if (task[key]) retained.push(`${operator}${task[key]}`);
  }
  return retained.join("; ") || undefined;
}

export function constraintsChanged(task: Task, previous: Task) {
  return constraintKeys.some((key) => task[key] !== previous[key]);
}
