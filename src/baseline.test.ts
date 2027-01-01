import { expect, test } from "bun:test";
import { captureBaseline, compareBaseline, parseBaseline } from "./baseline";
import type { Plan, Task } from "./plan";

const task: Task = {
  id: "I1",
  number: 1,
  title: "Original",
  repository: "org/repo",
  blockedBy: [],
  start: "2027-01-04",
  finish: "2027-01-05",
  duration: 2,
  effortMinutes: 360,
  resourceAssignments: "a=50;b=100",
};
const plan: Plan = {
  project: { id: "P1", title: "Plan", number: 1 },
  tasks: new Map([[task.id, task]]),
  canInitialize: true,
  hasDrafts: false,
  availableDateFields: [],
  settings: {
    repository: "org/repo",
    config: {
      projectId: "P1",
      version: 2,
      defaultRepository: "org/repo",
      calendar: { weekdays: [1, 2, 3, 4, 5], holidays: [], workingDays: [] },
      anchor: { direction: "from-start", date: "2027-01-04" },
    },
  },
  resources: {
    version: 1,
    projectId: "P1",
    dayMinutes: 480,
    resources: [
      { id: "a", name: "Name", capacity: 100, kind: "person" },
      { id: "b", name: "Equipment", capacity: 100, kind: "equipment" },
    ],
  },
};

test("BAS-1 保存時の日程、工数最終日の作業量、設備利用量を保持する", () => {
  const saved = captureBaseline(plan, "r0", "January", "2027-01-02T12:00:00Z");
  expect(saved?.tasks[0].work).toEqual([
    {
      resourceId: "a",
      kind: "person",
      days: [
        { from: "2027-01-04", to: "2027-01-04", minutes: 240 },
        { from: "2027-01-05", to: "2027-01-05", minutes: 120 },
      ],
    },
    {
      resourceId: "b",
      kind: "equipment",
      days: [{ from: "2027-01-04", to: "2027-01-05", minutes: 480 }],
    },
  ]);
  expect(JSON.stringify(saved)).not.toContain("Original");
  expect(JSON.stringify(saved)).not.toContain('"Name"');
  expect(parseBaseline(JSON.stringify(saved), "P1", "r0")).toEqual(saved);
});

test("BAS-1 名前や WBS の移動後も ID で照合し、暦日差と除外・追加を区別する", () => {
  const saved = captureBaseline(plan, "r0", "January", "2027-01-02T12:00:00Z");
  if (!saved) throw new Error("No baseline");
  const changed = {
    ...task,
    title: "Renamed",
    parent: "I2",
    finish: "2027-01-07",
  };
  const added = { ...task, id: "I2", status: "cancelled" as const };
  const rows = compareBaseline(
    saved,
    new Map<string, Task>([
      [changed.id, changed],
      [added.id, added],
    ]),
  );
  expect(rows).toMatchObject([
    { id: "I1", finishDelta: 2, kind: "scheduled" },
    { id: "I2", kind: "added" },
  ]);
  expect(compareBaseline(saved, new Map())).toMatchObject([
    { id: "I1", kind: "removed" },
  ]);
});
