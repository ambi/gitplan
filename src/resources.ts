import { isDate } from "./dates";

export type Resource = {
  id: string;
  kind: "person" | "equipment";
  name: string;
  capacity: number;
  daysOff?: string[];
  disabled?: boolean;
};

export type ResourceSettings = {
  version: 1;
  projectId: string;
  dayMinutes: number;
  resources: Resource[];
};

export type Assignment = { resourceId: string; percent: number };

const resourceId = /^[a-zA-Z0-9_-]+$/;
const validRate = (rate: number) =>
  Number.isInteger(rate) && rate >= 1 && rate <= 100;

export function parseResources(
  json: string,
  projectId: string,
): ResourceSettings | undefined {
  let value: ResourceSettings | null;
  try {
    value = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (
    value?.version !== 1 ||
    value.projectId !== projectId ||
    !Number.isSafeInteger(value.dayMinutes) ||
    value.dayMinutes <= 0 ||
    !Array.isArray(value.resources)
  ) {
    return undefined;
  }
  const seen = new Set<string>();
  for (const resource of value.resources) {
    if (
      !resource ||
      typeof resource.id !== "string" ||
      !resourceId.test(resource.id) ||
      seen.has(resource.id) ||
      (resource.kind !== "person" && resource.kind !== "equipment") ||
      typeof resource.name !== "string" ||
      !resource.name.trim() ||
      !validRate(resource.capacity) ||
      (resource.disabled !== undefined &&
        typeof resource.disabled !== "boolean") ||
      (resource.daysOff !== undefined &&
        (resource.kind !== "person" ||
          !Array.isArray(resource.daysOff) ||
          !resource.daysOff.every(isDate)))
    ) {
      return undefined;
    }
    seen.add(resource.id);
  }
  return {
    ...value,
    resources: value.resources.map(
      ({ id, kind, name, capacity, daysOff, disabled }) => ({
        id,
        kind,
        name,
        capacity,
        daysOff: daysOff && [...new Set(daysOff)].sort(),
        disabled,
      }),
    ),
  };
}

export function encodeAssignments(assignments: readonly Assignment[]) {
  const ids = new Set<string>();
  for (const { resourceId: id, percent } of assignments) {
    if (!resourceId.test(id) || !validRate(percent) || ids.has(id))
      return undefined;
    ids.add(id);
  }
  const text = assignments
    .map(({ resourceId: id, percent }) => `${id}=${percent}`)
    .sort()
    .join(";");
  return new TextEncoder().encode(text).length <= 1024 ? text : undefined;
}

export function readAssignments(
  text: string,
  settings: ResourceSettings,
):
  | { assignments: Assignment[] }
  | { problem: "tooLong" | "invalid" | "unknown" | "duplicate" } {
  if (!text) return { assignments: [] };
  if (new TextEncoder().encode(text).length > 1024)
    return { problem: "tooLong" };
  const ids = new Set(settings.resources.map(({ id }) => id));
  const assignments: Assignment[] = [];
  const seen = new Set<string>();
  for (const entry of text.split(";").sort()) {
    const match = /^([a-zA-Z0-9_-]+)=(\d{1,3})$/.exec(entry);
    if (!match) return { problem: "invalid" };
    const [, resourceId, rate] = match;
    const percent = Number(rate);
    if (!ids.has(resourceId)) return { problem: "unknown" };
    if (seen.has(resourceId)) return { problem: "duplicate" };
    if (!validRate(percent)) return { problem: "invalid" };
    seen.add(resourceId);
    assignments.push({ resourceId, percent });
  }
  return { assignments };
}

export function decodeAssignments(text: string, settings: ResourceSettings) {
  const result = readAssignments(text, settings);
  return "assignments" in result ? result.assignments : undefined;
}
