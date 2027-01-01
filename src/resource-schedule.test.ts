import { expect, test } from "bun:test";
import type { PlanSettings, Task } from "./plan";
import { effortDuration, resourceLoad } from "./resource-schedule";
import type { ResourceSettings } from "./resources";

const settings: ResourceSettings = {
  version: 1,
  projectId: "P1",
  dayMinutes: 480,
  resources: [
    { id: "a", kind: "person", name: "A", capacity: 100 },
    { id: "b", kind: "person", name: "B", capacity: 100 },
    { id: "c", kind: "equipment", name: "C", capacity: 100 },
  ],
};
const calendar: PlanSettings["calendar"] = {
  weekdays: [1, 2, 3, 4, 5],
  holidays: [],
  workingDays: [],
};
const task: Task = {
  id: "I1",
  repository: "org/repo",
  number: 1,
  title: "A",
  blockedBy: [],
  mode: "asap",
  start: "2027-01-04",
  finish: "2027-01-04",
};

test("RES-2 工数12時間を人員50%なら3日、2人なら2日とし、設備で工数を割らない", () => {
  const effortMinutes = 720;
  expect(
    effortDuration(
      { ...task, effortMinutes, resourceAssignments: "a=50;c=100" },
      settings,
    ),
  ).toBe(3);
  expect(
    effortDuration(
      { ...task, effortMinutes, resourceAssignments: "a=50;b=50" },
      settings,
    ),
  ).toBe(2);
  expect(
    effortDuration(
      { ...task, effortMinutes, resourceAssignments: "c=100" },
      settings,
    ),
  ).toBeUndefined();
  expect(
    effortDuration(
      { ...task, effortMinutes, progress: 50, resourceAssignments: "a=50" },
      settings,
    ),
  ).toBeUndefined();
  expect(
    effortDuration({ ...task, resourceAssignments: "a=50" }, settings),
  ).toBeUndefined();
});

test("RES-3 60%を2件割り当てると20ポイント、全日休暇にすると120ポイント超過する", () => {
  const tasks = [
    { ...task, resourceAssignments: "a=60;c=100" },
    { ...task, id: "I2", resourceAssignments: "a=60;c=100" },
    {
      ...task,
      id: "I3",
      start: undefined,
      finish: undefined,
      resourceAssignments: "a=60",
    },
  ];
  const normal = resourceLoad(tasks, settings, calendar);
  expect(normal.days).toEqual([
    {
      resourceId: "a",
      date: "2027-01-04",
      available: 100,
      assigned: 120,
      excess: 20,
      tasks: ["I1", "I2"],
    },
    {
      resourceId: "c",
      date: "2027-01-04",
      available: 100,
      assigned: 200,
      excess: 100,
      tasks: ["I1", "I2"],
    },
  ]);
  expect(normal.excluded).toEqual([{ id: "I3", reason: "unscheduled" }]);
  const onLeave = {
    ...settings,
    resources: settings.resources.map((resource) => ({
      ...resource,
      daysOff: resource.id === "a" ? ["2027-01-04"] : undefined,
    })),
  };
  expect(resourceLoad(tasks, onLeave, calendar).days[0]?.excess).toBe(120);
});

test("RES-3 手動・固定で指定した休日は利用可能量 0% として集計する", () => {
  const tasks: Task[] = [
    {
      ...task,
      id: "I1",
      mode: "manual",
      start: "2027-01-02",
      finish: "2027-01-04",
      resourceAssignments: "a=100",
    },
    {
      ...task,
      id: "I2",
      start: "2027-01-03",
      fixedStart: "2027-01-03",
      resourceAssignments: "a=25",
    },
  ];
  expect(
    resourceLoad(tasks, settings, calendar).days.map(
      ({ date, available, assigned }) => [date, available, assigned],
    ),
  ).toEqual([
    ["2027-01-02", 0, 100],
    ["2027-01-03", 0, 25],
    ["2027-01-04", 100, 125],
  ]);
});
