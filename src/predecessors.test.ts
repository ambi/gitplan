import { expect, test } from "bun:test";
import type { TaskRow } from "./plan";
import {
  findTasks,
  formatDependencies,
  readPredecessors,
} from "./predecessors";

const rows = [
  ["1", "a", "Preparation"],
  ["1.1", "b", "Draft 2 pages"],
  ["2", "c", "Review"],
  ["10", "d", "Prepare release"],
].map(
  ([wbs, id, title]): TaskRow => ({
    wbs,
    depth: 0,
    task: { id, number: 1, title, repository: "octo/plan", blockedBy: [] },
  }),
);
const ids = new Map(rows.map(({ wbs, task }) => [wbs, task.id]));

test("DEP-1: 番号だけなら終了から開始とし、種類、ラグ、複数の指定を読む", () => {
  expect(readPredecessors(" 1 ", ids)).toEqual({
    dependencies: [{ from: "a", type: "FS", lag: 0 }],
  });
  expect(readPredecessors("1.1ss+2d, 2FF-1、10+3", ids)).toEqual({
    dependencies: [
      { from: "b", type: "SS", lag: 2 },
      { from: "c", type: "FF", lag: -1 },
      { from: "d", type: "FS", lag: 3 },
    ],
  });
});

test("DEP-1: 読み取れない部分と理由を返す", () => {
  expect(readPredecessors("1, 2FX", ids)).toEqual({
    part: "2FX",
    problem: "format",
  });
  expect(readPredecessors("1, 7SS", ids)).toEqual({
    part: "7SS",
    problem: "unknown",
  });
  expect(readPredecessors("2, 2SS", ids)).toEqual({
    part: "2SS",
    problem: "duplicate",
  });
  expect(readPredecessors(`1FS+${"9".repeat(20)}`, ids)).toMatchObject({
    problem: "format",
  });
});

test("DEP-1: 終了から開始でラグがなければ番号だけを示し、読み戻すと同じ値になる", () => {
  const wbs = new Map(rows.map((row) => [row.task.id, row.wbs]));
  const dependencies = [
    { from: "a", type: "FS", lag: 0 },
    { from: "b", type: "FS", lag: 2 },
    { from: "c", type: "SS", lag: 0 },
    { from: "d", type: "FF", lag: -1 },
  ] as const;
  const text = formatDependencies(dependencies, wbs);
  expect(text).toBe("1, 1.1FS+2d, 2SS, 10FF-1d");
  expect(readPredecessors(text, ids)).toEqual({
    dependencies: [...dependencies],
  });
  // 計画に含まれないタスクには番号がない。
  expect(
    formatDependencies([{ from: "outside", type: "FS", lag: 0 }], wbs),
  ).toBe("");
});

test("DEP-1: 名前の一部で探し、番号に一致するタスクを先頭に出す", () => {
  const found = (query: string) =>
    findTasks(rows, query).map(({ task }) => task.id);
  expect(found("PREP")).toEqual(["a", "d"]);
  expect(found("2")).toEqual(["c", "b"]);
  expect(found("")).toEqual(["a", "b", "c", "d"]);
  expect(found("nothing")).toEqual([]);
});
