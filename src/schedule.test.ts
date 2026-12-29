import { expect, test } from "bun:test";
import type { Task } from "./plan";
import { calculateSchedule } from "./schedule";

const calendar = {
  weekdays: [1, 2, 3, 4, 5],
  holidays: ["2027-01-11"],
  workingDays: [],
};
const task = (id: string, options: Partial<Task> = {}): Task => ({
  id,
  title: id,
  repository: "example/work",
  number: 1,
  blockedBy: [],
  ...options,
});
const calculate = (...tasks: Task[]) =>
  calculateSchedule(
    new Map(tasks.map((task) => [task.id, task])),
    calendar,
    "2027-01-04",
  );

test.each([
  ["FS", 1, "2027-01-13", "2027-01-14"],
  ["SS", 2, "2027-01-06", "2027-01-07"],
  ["FF", -1, "2027-01-06", "2027-01-07"],
  ["SF", 4, "2027-01-07", "2027-01-08"],
] as const)(
  "SCH-1, DEP-1: %s %i を稼働日で計算する",
  (type, lag, start, finish) => {
    const result = calculate(
      task("a", { duration: 5 }),
      task("b", {
        duration: 2,
        blockedBy: ["a"],
        dependencyDetails: [{ from: "a", type, lag }],
      }),
    );
    expect(result.dates.get("b")).toMatchObject({ start, finish });
  },
);

test("SCH-2, WBS-2, WBS-3: 手動の日付を保ち、期間ゼロの子も親に集計する", () => {
  const result = calculate(
    task("group"),
    task("a", {
      parent: "group",
      start: "2027-01-07",
      finish: "2027-01-08",
      blockedBy: ["b"],
    }),
    task("b", {
      parent: "group",
      duration: 0,
      startNoEarlierThan: "2027-01-12",
    }),
  );
  expect(result.dates.get("a")).toMatchObject({
    start: "2027-01-07",
    finish: "2027-01-08",
  });
  expect(result.dates.get("b")).toEqual({
    start: "2027-01-12",
    finish: "2027-01-12",
    milestone: true,
  });
  expect(result.dates.get("group")).toMatchObject({
    start: "2027-01-07",
    finish: "2027-01-12",
  });
  expect(result.warnings.get("a")).toContain("b");
});

test("DEP-2: 親を経由する循環の経路を返し、別のタスクは計算する", () => {
  const result = calculate(
    task("group", { blockedBy: ["child"] }),
    task("child", { parent: "group" }),
    task("separate"),
  );
  expect(result.cycles[0]).toEqual(["group", "child", "group"]);
  expect(result.dates.get("child")).toBeUndefined();
  expect(result.dates.get("separate")).toMatchObject({
    start: "2027-01-04",
    finish: "2027-01-04",
  });
});

test("SCH-1、WBS-2: 親の終了日の下限まで自動の子を移動する", () => {
  const result = calculate(
    task("a", { duration: 4 }),
    task("group", {
      blockedBy: ["a"],
      dependencyDetails: [{ from: "a", type: "FF", lag: 0 }],
    }),
    task("child1", { parent: "group", duration: 1 }),
    task("child2", { parent: "group", duration: 2 }),
    task("next", { blockedBy: ["group"] }),
  );
  expect(result.dates.get("child1")).toMatchObject({
    start: "2027-01-04",
    finish: "2027-01-04",
  });
  expect(result.dates.get("child2")).toMatchObject({
    start: "2027-01-06",
    finish: "2027-01-07",
  });
  expect(result.dates.get("group")).toMatchObject({
    start: "2027-01-04",
    finish: "2027-01-07",
  });
  expect(result.dates.get("next")?.start).toBe("2027-01-08");
});
