import { expect, test } from "bun:test";
import type { Task } from "./plan";
import { changesBetween } from "./wbs-apply";
import { changedSpan, groupChanges } from "./wbs-diff";

function task(id: string, values: Partial<Task> = {}): Task {
  return {
    id,
    number: 1,
    repository: "octo/plan",
    title: id,
    blockedBy: [],
    ...values,
  };
}

test("SYN-4: 同じタスクの変更を、変更した項目と変更前後の組にまとめる", () => {
  const base = [task("a", { duration: 2 }), task("b"), task("c")];
  const tasks = [
    task("a", { title: "Renamed", duration: 3, blockedBy: ["b"] }),
    task("b"),
    task("new", { number: 0, duration: 1 }),
  ];

  const groups = groupChanges(changesBetween(base, tasks), base);

  expect(
    groups.map((group) =>
      group.kind === "order"
        ? group.kind
        : [group.kind, group.task.title, group.previous?.title, group.fields],
    ),
  ).toEqual([
    ["change", "Renamed", "a", ["title", "duration", "blockedBy"]],
    ["add", "new", undefined, ["repository", "duration"]],
    ["remove", "c", "c", []],
  ]);
});

test("SYN-4: 順序の変更は、親ごとに変更前後の並びを示す", () => {
  const base = ["a", "b", "c", "d", "e"].map((id) => task(id));
  const tasks = ["a", "b", "d", "c", "e"].map((id) => task(id));

  const [group] = groupChanges(changesBetween(base, tasks), base);

  expect(group).toMatchObject({
    kind: "order",
    before: ["a", "b", "c", "d", "e"],
    after: ["a", "b", "d", "c", "e"],
  });
});

test("SYN-4: 長い並びは、変わった範囲と前後の一件だけを示す", () => {
  expect(
    changedSpan(["a", "b", "c", "d", "e", "f"], ["a", "b", "d", "c", "e", "f"]),
  ).toEqual([
    ["…", "b", "c", "d", "e", "…"],
    ["…", "b", "d", "c", "e", "…"],
  ]);
  expect(changedSpan(["a", "b"], ["b", "a"])).toEqual([
    ["a", "b"],
    ["b", "a"],
  ]);
  expect(changedSpan(["a", "b"], ["a", "new", "b"])).toEqual([
    ["a", "b"],
    ["a", "new", "b"],
  ]);
});
