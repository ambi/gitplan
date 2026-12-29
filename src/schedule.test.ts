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

test("SCH-5、CPM-1: 終了日から逆算し、最早と最遅の配置を選ぶ", () => {
  const tasks = [
    task("long", { duration: 5 }),
    task("early", { duration: 2, mode: "asap" }),
    task("late", { duration: 2, mode: "alap" }),
  ];
  const result = calculateSchedule(
    new Map(tasks.map((task) => [task.id, task])),
    calendar,
    { direction: "from-finish", date: "2027-01-17" },
  );
  expect(result.dates.get("long")?.start).toBe("2027-01-08");
  expect(result.dates.get("early")?.start).toBe("2027-01-08");
  expect(result.dates.get("late")?.start).toBe("2027-01-14");
  expect(result.slack.get("early")).toBe(3);
  expect(result.slack.get("long")).toBe(0);
});

test("SCH-3、EDT-3: 休日の固定日を守り、不足日数と先行タスクを返す", () => {
  const result = calculate(
    task("a", { duration: 6 }),
    task("b", { fixedStart: "2027-01-09", blockedBy: ["a"] }),
  );
  expect(result.dates.get("b")?.start).toBe("2027-01-09");
  expect(result.problems).toContainEqual({
    kind: "dependency",
    id: "b",
    from: "a",
    days: 2,
  });
  expect(result.slack.get("a")).toBeLessThan(0);
});

test("SCH-4、EDT-3: 終了日の下限、開始日の上限、期限と依存の矛盾を返す", () => {
  const result = calculate(
    task("a", { duration: 2, finishNoEarlierThan: "2027-01-07" }),
    task("b", {
      startNoLaterThan: "2027-01-06",
      finishNoLaterThan: "2027-01-07",
      duration: 2,
      deadline: "2027-01-06",
      blockedBy: ["a"],
    }),
  );
  expect(result.dates.get("a")?.finish).toBe("2027-01-07");
  expect(result.dates.get("b")).toMatchObject({
    start: "2027-01-06",
    finish: "2027-01-07",
  });
  expect(result.problems).toContainEqual({
    kind: "deadline",
    id: "b",
    days: 1,
  });
  expect(result.problems).toContainEqual({
    kind: "dependency",
    id: "b",
    from: "a",
    days: 2,
  });
});

test("SCH-5: 逆算で FS・FF・SS のラグを逆にたどる", () => {
  const tasks = [
    task("a", { duration: 3, mode: "alap" }),
    task("b", {
      duration: 2,
      mode: "alap",
      blockedBy: ["a"],
      dependencyDetails: [{ from: "a", type: "FS", lag: 1 }],
    }),
    task("c", {
      duration: 2,
      mode: "alap",
      blockedBy: ["b"],
      dependencyDetails: [{ from: "b", type: "FF", lag: 1 }],
    }),
    task("d", {
      duration: 3,
      mode: "alap",
      blockedBy: ["c"],
      dependencyDetails: [{ from: "c", type: "SS", lag: -1 }],
    }),
  ];
  const result = calculateSchedule(
    new Map(tasks.map((task) => [task.id, task])),
    calendar,
    { direction: "from-finish", date: "2027-01-15" },
  );
  expect(result.problems).toEqual([]);
  expect(result.dates.get("a")).toMatchObject({
    start: "2027-01-06",
    finish: "2027-01-08",
  });
  expect(result.dates.get("b")).toMatchObject({
    start: "2027-01-13",
    finish: "2027-01-14",
  });
  expect(result.dates.get("c")).toMatchObject({
    start: "2027-01-14",
    finish: "2027-01-15",
  });
  expect(result.dates.get("d")).toMatchObject({
    start: "2027-01-13",
    finish: "2027-01-15",
  });
});

test("TRK-1〜3、WBS-2: 着手日と実績を使い、中止を除いて子の進捗を集計する", () => {
  const tasks = [
    task("group"),
    task("active", {
      parent: "group",
      mode: "asap",
      progress: 40,
      start: "2027-01-06",
      duration: 3,
    }),
    task("done", {
      parent: "group",
      mode: "asap",
      status: "completed",
      start: "2027-01-07",
      finish: "2027-01-08",
      duration: 2,
      actualFinish: "2027-01-12",
      closedDate: "2027-01-13",
    }),
    task("cancel", {
      parent: "group",
      status: "cancelled",
      duration: 80,
      fixedFinish: "2027-02-20",
    }),
    task("next", { blockedBy: ["done", "cancel"] }),
    task("external", {
      status: "completed",
      start: "2027-01-13",
      closedDate: "2027-01-12",
    }),
  ];
  const result = calculate(...tasks);
  expect(result.dates.get("active")?.start).toBe("2027-01-06");
  expect(result.dates.get("done")?.finish).toBe("2027-01-12");
  expect(result.dates.get("next")?.start).toBe("2027-01-13");
  expect(result.dates.has("cancel")).toBe(false);
  expect(result.progress.get("group")).toBe(64);
  expect(result.problems).toContainEqual({
    kind: "provisional",
    id: "external",
    date: "2027-01-13",
  });
});
