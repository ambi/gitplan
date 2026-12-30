import { expect, test } from "bun:test";
import { dayNumber } from "./dates";
import { type DragKind, dragBlock, linkBlock, previewDrag } from "./gantt-drag";
import type { PlanSettings, Task } from "./plan";
import { calculateSchedule } from "./schedule";

const config: Pick<PlanSettings, "calendar" | "anchor"> = {
  // 2027-01-08 is a Friday and the following Monday is a holiday.
  calendar: {
    weekdays: [1, 2, 3, 4, 5],
    holidays: ["2027-01-11"],
    workingDays: [],
  },
  anchor: { direction: "from-start", date: "2027-01-08" },
};
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  title: id,
  number: 1,
  repository: "octo/plan",
  blockedBy: [],
  mode: "asap",
  duration: 1,
  ...patch,
});
const plan = (...tasks: Task[]) =>
  new Map(tasks.map((entry) => [entry.id, entry]));

function drag(
  tasks: ReadonlyMap<string, Task>,
  id: string,
  kind: DragKind,
  delta: number,
  settings = config,
) {
  const { dates } = calculateSchedule(
    tasks,
    settings.calendar,
    settings.anchor,
  );
  const bars = new Map(
    [...dates].map(([id, { start = "", finish = "" }]) => [
      id,
      { start: dayNumber(start), finish: dayNumber(finish) },
    ]),
  );
  const result = previewDrag({
    tasks,
    config: settings,
    bars,
    id,
    kind,
    delta,
  });
  return (
    result && {
      patch: result.patch,
      start: result.start,
      finish: result.finish,
      reasons: result.reasons,
      moved: [...result.moved.keys()].sort(),
    }
  );
}

test("GNT-1: 移動先が休日なら、次の稼働日と動く後続タスクを示す", () => {
  const tasks = plan(task("a"), task("b", { blockedBy: ["a"] }), task("c"));
  expect(drag(tasks, "a", "move", 1)).toEqual({
    patch: { startNoEarlierThan: "2027-01-09" },
    start: "2027-01-12",
    finish: "2027-01-12",
    reasons: ["holiday"],
    moved: ["a", "b"],
  });
  expect(drag(tasks, "a", "move", 4)?.reasons).toEqual([]);
});

test("GNT-1: 依存、計画の開始日、制約のどれで希望の位置に置けないかを区別する", () => {
  const tasks = plan(
    task("a", { duration: 2 }),
    task("b", { blockedBy: ["a"] }),
    task("limited", { startNoLaterThan: "2027-01-12" }),
    task("late", { finishNoEarlierThan: "2027-01-14" }),
  );
  expect(drag(tasks, "b", "move", -1)).toMatchObject({
    start: "2027-01-13",
    reasons: ["dependency"],
    moved: [],
  });
  expect(drag(tasks, "a", "move", -2)?.reasons).toEqual(["planStart"]);
  expect(drag(tasks, "limited", "move", 5)).toMatchObject({
    start: "2027-01-12",
    reasons: ["constraint"],
  });
  expect(drag(tasks, "late", "move", -1)?.reasons).toEqual(["constraint"]);
});

test("GNT-1: 親タスクの依存で置けない場合も依存を理由にする", () => {
  const tasks = plan(
    task("a", { duration: 2 }),
    task("parent", { blockedBy: ["a"] }),
    task("child", { parent: "parent" }),
  );
  expect(drag(tasks, "child", "move", -1)?.reasons).toEqual(["dependency"]);
});

test("GNT-1: できるだけ遅く配置するタスクは、早い日へ動かない理由を示す", () => {
  const tasks = plan(task("a", { duration: 4 }), task("b", { mode: "alap" }));
  expect(drag(tasks, "b", "move", -1)?.reasons).toEqual(["latest"]);
});

test("GNT-1: 期間を稼働日で数え、休日の終了日と 1 日未満への短縮を補正する", () => {
  const tasks = plan(task("a", { duration: 2 }));
  expect(drag(tasks, "a", "resize", 1)).toMatchObject({
    patch: { duration: 3 },
    finish: "2027-01-13",
    reasons: [],
  });
  expect(drag(tasks, "a", "resize", -2)).toMatchObject({
    patch: { duration: 1 },
    finish: "2027-01-08",
    reasons: ["holiday"],
  });
  expect(drag(tasks, "a", "resize", -9)).toMatchObject({
    patch: { duration: 1 },
    finish: "2027-01-08",
    reasons: ["minimum"],
  });
});

test("GNT-1: 終了日から逆算する計画では、期間を延ばすと開始日が動くことを示す", () => {
  const tasks = plan(task("a", { duration: 1 }));
  const settings = {
    ...config,
    anchor: { direction: "from-finish" as const, date: "2027-01-15" },
  };
  expect(drag(tasks, "a", "resize", 3, settings)).toMatchObject({
    start: "2027-01-14",
    finish: "2027-01-15",
    reasons: ["finishDriven"],
  });
});

test("GNT-1、SCH-2: 手動タスクは休日にもそのまま置き、依存との矛盾を示す", () => {
  const tasks = plan(
    task("a"),
    task("b", {
      mode: "manual",
      blockedBy: ["a"],
      start: "2027-01-12",
      finish: "2027-01-12",
    }),
  );
  expect(drag(tasks, "b", "move", -2)).toEqual({
    patch: { start: "2027-01-10", finish: "2027-01-10" },
    start: "2027-01-10",
    finish: "2027-01-10",
    reasons: ["manualHoliday", "conflict"],
    moved: ["b"],
  });
});

test("GNT-1: 基準日がない計画では、自動タスクの日程が動かない理由を示す", () => {
  const tasks = plan(task("a", { start: "2027-01-08", finish: "2027-01-08" }));
  const day = dayNumber("2027-01-08");
  expect(
    previewDrag({
      tasks,
      config: { ...config, anchor: { direction: "from-start", date: null } },
      bars: new Map([["a", { start: day, finish: day }]]),
      id: "a",
      kind: "move",
      delta: 5,
    }),
  ).toMatchObject({ start: "2027-01-08", reasons: ["noAnchor"] });
});

test("GNT-1: 日付の範囲を超える移動は候補にしない", () => {
  expect(drag(plan(task("a")), "a", "move", 4_000_000)).toBeUndefined();
});

test("GNT-1、SCH-3: バーを動かせない理由を状態ごとに返す", () => {
  const block = (patch: Partial<Task>, parent = false) =>
    dragBlock(task("a", patch), parent);
  expect(block({})).toBeUndefined();
  expect(block({ progress: 0.5 })).toBeUndefined();
  expect(block({}, true)).toBe("summary");
  expect(block({ status: "completed" })).toBe("closed");
  expect(block({ progress: 1 })).toBe("started");
  expect(block({ fixedStart: "2027-01-09" })).toBe("fixed");
  expect(block({ dependencyText: "?" })).toBe("unreadable");
});

test("GNT-1、DEP-2: つなぐと循環する先行、親、子を接続前に判定する", () => {
  const tasks = plan(
    task("a"),
    task("b", { blockedBy: ["a"] }),
    task("parent"),
    task("child", { parent: "parent", blockedBy: ["b"] }),
    task("free"),
    task("broken", { dependencyText: "?" }),
  );
  const from = (id: string) => {
    const block = linkBlock(tasks, config.calendar, { from: id });
    return Object.fromEntries([...tasks.keys()].map((to) => [to, block(to)]));
  };
  expect(from("child")).toEqual({
    a: "cycle",
    b: "cycle",
    parent: "cycle",
    child: "self",
    free: undefined,
    broken: "unreadable",
  });
  expect(from("a")).toMatchObject({
    b: "linked",
    parent: undefined,
    child: undefined,
  });
  // The same rule applies when a task chooses its own predecessor.
  const into = linkBlock(tasks, config.calendar, { to: "a" });
  expect([...tasks.keys()].map(into)).toEqual([
    "self",
    "cycle",
    "cycle",
    "cycle",
    undefined,
    undefined,
  ]);
});

test("DEP-1: 先行タスクが 50 件あるタスクへはつなげない", () => {
  const sources = Array.from({ length: 51 }, (_, index) => task(`s${index}`));
  const tasks = plan(
    ...sources,
    task("full", { blockedBy: sources.slice(1).map(({ id }) => id) }),
    task("room", { blockedBy: sources.slice(2).map(({ id }) => id) }),
  );
  const block = linkBlock(tasks, config.calendar, { from: "s0" });
  expect(block("full")).toBe("limit");
  expect(block("room")).toBeUndefined();
});
