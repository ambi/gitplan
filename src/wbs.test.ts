import { expect, test } from "bun:test";
import type { Task } from "./plan";
import {
  changeDraft,
  editTasks,
  newDraft,
  refreshDraft,
  resolveConflict,
  undoDraft,
} from "./wbs";
import { changesBetween, nextTaskWrite, writtenTasks } from "./wbs-apply";

function task(id: string, parent?: string): Task {
  return {
    id,
    itemId: `item-${id}`,
    number: 1,
    repository: "octo/plan",
    title: id,
    parent,
    blockedBy: [],
  };
}

test("WBS-1: 親子を崩さずに並べ替えて階層を変更する", () => {
  const tasks = [task("a"), task("b"), task("c", "b")];
  const moved = editTasks(tasks, { kind: "indent", id: "b" });
  expect(moved.map(({ id, parent }) => [id, parent])).toEqual([
    ["a", undefined],
    ["b", "a"],
    ["c", "b"],
  ]);
  expect(
    editTasks(moved, { kind: "move", id: "a", target: "c", where: "child" }),
  ).toBe(moved);
  expect(editTasks(moved, { kind: "outdent", id: "b" })).toEqual(tasks);
});

test("SYN-1、SYN-2: 更新を取り込み、競合を選択し、取り消しで別の人の日付変更を戻さない", () => {
  const original = [task("a"), task("b")];
  const initial = newDraft(original);
  const renamed = changeDraft(
    initial,
    editTasks(initial.tasks, { kind: "rename", id: "a", title: "Local" }),
  );
  const synced = refreshDraft(renamed, [
    { ...task("a"), title: "Remote" },
    { ...task("b"), start: "2026-12-30" },
  ]);
  expect(
    synced.conflicts.map(({ kind, local, remote }) => ({
      kind,
      local,
      remote,
    })),
  ).toEqual([{ kind: "title", local: "Local", remote: "Remote" }]);
  const resolved = resolveConflict(synced, synced.conflicts[0], true);
  expect(resolved.tasks.map(({ title, start }) => [title, start])).toEqual([
    ["Local", undefined],
    ["b", "2026-12-30"],
  ]);
  expect(
    undoDraft(resolved, false).tasks.map(({ title, start }) => [title, start]),
  ).toEqual([
    ["Remote", undefined],
    ["b", "2026-12-30"],
  ]);
});

test("SYN-1: 外部から追加されたタスクとローカルで変更した順序を取り込む", () => {
  const original = [task("a"), task("b"), task("c")];
  const draft = changeDraft(newDraft(original), [
    original[1],
    original[0],
    original[2],
  ]);
  const synced = refreshDraft(draft, [
    task("a"),
    task("b"),
    task("z"),
    task("c"),
  ]);
  expect(synced.tasks.map(({ id }) => id)).toEqual(["b", "z", "a", "c"]);
  expect(synced.conflicts).toEqual([]);
});

test("WBS-4: Project から親子を外すとき、親子関係を変更しない", () => {
  const tasks = [task("a"), task("b", "a"), task("c")];
  const desired = editTasks(tasks, { kind: "remove", id: "a" });
  const first = nextTaskWrite("project", tasks, desired);
  if (!first) throw new Error("Expected removal");
  expect(first.write).toEqual({
    kind: "remove",
    project: "project",
    item: "item-a",
  });
  const after = writtenTasks(tasks, first);
  expect(after[0].parent).toBe("a");
  expect(nextTaskWrite("project", after, desired)?.write).toEqual({
    kind: "remove",
    project: "project",
    item: "item-b",
  });
});

test("SYN-3: 反映済みの名前を再送せず、残っている順序だけを更新する", () => {
  const base = [task("a"), task("b")];
  const desired = [task("b"), { ...task("a"), title: "Updated" }];
  const first = nextTaskWrite("project", base, desired);
  if (!first) throw new Error("Expected title change");
  expect(first.write.kind).toBe("rename");
  const after = writtenTasks(base, first);
  const resumed = refreshDraft({ ...newDraft(after), tasks: desired }, after);
  expect(
    changesBetween(resumed.base, resumed.tasks).map(({ kind }) => kind),
  ).toEqual(["order"]);
  expect(nextTaskWrite("project", resumed.base, resumed.tasks)?.write).toEqual({
    kind: "orderRoot",
    project: "project",
    item: "item-b",
    after: undefined,
  });
});

test("WBS-1: 既存の親を外す独立した要求を送らずに子を別の親へ移す", () => {
  const base = [task("a"), task("b", "a"), task("c")];
  const desired = [task("a"), task("c"), task("b", "c")];
  expect(nextTaskWrite("project", base, desired)?.write).toEqual({
    kind: "link",
    parent: "c",
    issue: "b",
  });
});

test("SYN-1: 選択前に GitHub が同じ名前へ変わると競合を解消する", () => {
  const base = [task("a")];
  const draft = changeDraft(newDraft(base), [{ ...task("a"), title: "Local" }]);
  const conflict = refreshDraft(draft, [{ ...task("a"), title: "Remote" }]);
  expect(conflict.conflicts).toHaveLength(1);
  const converged = refreshDraft(conflict, [{ ...task("a"), title: "Local" }]);
  expect(converged.conflicts).toEqual([]);
  expect(changesBetween(converged.base, converged.tasks)).toEqual([]);
});
