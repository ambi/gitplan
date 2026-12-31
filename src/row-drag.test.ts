import { expect, test } from "bun:test";
import { orderTasks, type Task } from "./plan";
import { rowDrop } from "./row-drag";
import { editTasks } from "./wbs";

// A            row 0
//   A1         row 1
//     A1x      row 2
//   A2         row 3
// B            row 4
// C            row 5
const tasks = [
  ["A"],
  ["A1", "A"],
  ["A1x", "A1"],
  ["A2", "A"],
  ["B"],
  ["C"],
].map(
  ([id, parent]): Task => ({
    id,
    number: 1,
    title: id,
    repository: "octo/plan",
    parent,
    blockedBy: [],
  }),
);
const rowsOf = (list: Task[]) =>
  orderTasks(new Map(list.map((task) => [task.id, task])));

function drop(id: string, boundary: number, shift = 0) {
  const result = rowDrop(rowsOf(tasks), id, boundary, shift);
  if (result.kind !== "move") return result.kind;
  return rowsOf(
    editTasks(tasks, {
      kind: "move",
      id,
      target: result.target,
      where: result.where,
    }),
  ).map(({ task, wbs }) => `${wbs} ${task.id}`);
}

test("WBS-1: 横に動かさないドラッグは、元の階層のまま線の位置へ移す", () => {
  expect(drop("C", 4)).toEqual([
    "1 A",
    "1.1 A1",
    "1.1.1 A1x",
    "1.2 A2",
    "2 C",
    "3 B",
  ]);
  expect(drop("C", 0)).toEqual([
    "1 C",
    "2 A",
    "2.1 A1",
    "2.1.1 A1x",
    "2.2 A2",
    "3 B",
  ]);
  expect(drop("B", 6)).toEqual([
    "1 A",
    "1.1 A1",
    "1.1.1 A1x",
    "1.2 A2",
    "2 C",
    "3 B",
  ]);
  expect(drop("A2", 1)).toEqual([
    "1 A",
    "1.1 A2",
    "1.2 A1",
    "1.2.1 A1x",
    "2 B",
    "3 C",
  ]);
});

test("WBS-1: 元の階層で置けない位置では、置ける最も近い階層にする", () => {
  // 最上位の B を A1 の直前に置くと、A の子になる。
  expect(drop("B", 1)).toEqual([
    "1 A",
    "1.1 B",
    "1.2 A1",
    "1.2.1 A1x",
    "1.3 A2",
    "2 C",
  ]);
  // A1x は、最上位の先頭では最上位にしか置けない。
  expect(drop("A1x", 0)).toEqual([
    "1 A1x",
    "2 A",
    "2.1 A1",
    "2.2 A2",
    "3 B",
    "4 C",
  ]);
});

test("WBS-1: 横に動かすと、直前の行の子から直後の行の階層までの範囲で階層を変える", () => {
  expect(drop("C", 6, 1)?.at(-1)).toBe("2.1 C");
  // 範囲を超えて動かしても、最も深い階層で止まる。
  expect(drop("C", 6, 5)?.at(-1)).toBe("2.1 C");
  expect(drop("C", 4, 2)).toEqual([
    "1 A",
    "1.1 A1",
    "1.1.1 A1x",
    "1.2 A2",
    "1.2.1 C",
    "2 B",
  ]);
  expect(drop("A2", 4, -1)).toEqual([
    "1 A",
    "1.1 A1",
    "1.1.1 A1x",
    "2 A2",
    "3 B",
    "4 C",
  ]);
});

test("WBS-1: 子を持つタスクは、子の順序と階層を保って移る", () => {
  expect(drop("A1", 6)).toEqual([
    "1 A",
    "1.1 A2",
    "2 B",
    "3 C",
    "3.1 A1",
    "3.1.1 A1x",
  ]);
  expect(drop("A", 5)).toEqual([
    "1 B",
    "2 A",
    "2.1 A1",
    "2.1.1 A1x",
    "2.2 A2",
    "3 C",
  ]);
});

test("WBS-1: 自分の子孫の中には置かず、元の位置では何も変えない", () => {
  expect(drop("A", 2)).toBe("inside");
  expect(drop("A1", 2)).toBe("inside");
  for (const boundary of [0, 4]) expect(drop("A", boundary)).toBe("same");
  expect(drop("B", 4)).toBe("same");
  expect(drop("B", 5)).toBe("same");
});

test("WBS-1: 線は、ドロップ後の位置と階層を示す", () => {
  expect(rowDrop(rowsOf(tasks), "C", 4, 1)).toMatchObject({
    row: 4,
    depth: 1,
    parent: "A",
  });
});
