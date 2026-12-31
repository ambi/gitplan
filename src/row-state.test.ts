import { expect, test } from "bun:test";
import type { Task } from "./plan";
import { rowState } from "./row-state";

const state = (
  patch: Partial<Task>,
  progress = 0,
  problem = false,
  today = "2027-01-13",
) =>
  rowState(
    {
      id: "a",
      title: "a",
      number: 1,
      repository: "octo/plan",
      blockedBy: [],
      start: "2027-01-12",
      finish: "2027-01-13",
      ...patch,
    },
    { progress, problem, today },
  );

test("GNT-3: 未着手、進行中、遅れ、完了、中止を見分ける", () => {
  expect(state({})).toBe(undefined);
  expect(state({}, 40)).toBe("active");
  // 終了予定日の当日は、まだ遅れていない。
  expect(state({}, 40, false, "2027-01-14")).toBe("late");
  expect(state({}, 100, false, "2027-01-14")).toBe("active");
  expect(state({ finish: undefined }, 0, false, "2027-01-14")).toBe(undefined);
  expect(state({ status: "completed" }, 100, false, "2027-01-14")).toBe(
    "completed",
  );
  expect(state({ status: "cancelled" }, 40, true, "2027-01-14")).toBe(
    "cancelled",
  );
});

test("GNT-3、EDT-3: 確認が必要な状態は、進行中や完了より優先して示す", () => {
  expect(state({}, 40, true)).toBe("problem");
  expect(state({ status: "completed" }, 100, true)).toBe("problem");
  expect(state({}, 40, true, "2027-01-14")).toBe("late");
});
