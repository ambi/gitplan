import { expect, test } from "bun:test";
import type { Task } from "./plan";
import {
  changeDraft,
  discardDraft,
  editTasks,
  newDraft,
  refreshDraft,
  resolveAutomaticDates,
  resolveConflict,
  undoDraft,
} from "./wbs";
import {
  changesBetween,
  nextTaskWrite,
  reconcileWrittenDraft,
  writtenTasks,
} from "./wbs-apply";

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
  const desired = editTasks(tasks, {
    kind: "remove",
    ids: new Set(["a"]),
  });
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

test("SYN-1: GitHub で変更された自動タスクの日付を固定・手動・再計算から選べる", () => {
  const original = {
    ...task("a"),
    mode: "asap" as const,
    start: "2027-01-06",
    finish: "2027-01-07",
  };
  const external = { ...original, start: "2027-01-08", finish: "2027-01-12" };
  const draft = refreshDraft(newDraft([original]), [external]);
  expect(draft.conflicts).toMatchObject([{ kind: "automaticDates", id: "a" }]);
  const [conflict] = draft.conflicts;
  expect(
    resolveAutomaticDates(draft, conflict, "fixed").tasks[0],
  ).toMatchObject({
    mode: "asap",
    fixedStart: external.start,
    fixedFinish: external.finish,
  });
  expect(
    resolveAutomaticDates(draft, conflict, "manual").tasks[0],
  ).toMatchObject({
    mode: "manual",
    start: external.start,
    finish: external.finish,
  });
  const recalculated = resolveAutomaticDates(draft, conflict, "recalculate");
  expect(recalculated.conflicts).toEqual([]);
  expect(recalculated.tasks).toEqual([external]);
});

test("SYN-3: 応答が途切れても保存済みの日付を外部変更とみなさない", () => {
  const original = { ...task("a"), mode: "asap" as const };
  const remote = { ...original, start: "2027-01-06" };
  const desired = { ...remote, finish: "2027-01-07" };
  const fields = {
    start: { id: "start-field" },
    finish: { id: "finish-field" },
  };
  const pendingWrite = nextTaskWrite("project", [original], [desired], fields);
  expect(pendingWrite?.write).toMatchObject({
    kind: "scheduleField",
    key: "start",
  });
  const draft = { ...newDraft([original]), tasks: [desired], pendingWrite };
  const refreshed = refreshDraft(reconcileWrittenDraft(draft, [remote]), [
    remote,
  ]);
  expect(refreshed.conflicts).toEqual([]);
  expect(
    nextTaskWrite("project", refreshed.base, refreshed.tasks, fields)?.write,
  ).toMatchObject({
    kind: "scheduleField",
    key: "finish",
    value: { date: desired.finish },
  });
});

test("TRK-2、SYN-3: 実績終了日を書いてから完了し、応答が途切れた完了を再送しない", () => {
  const base = [task("a")];
  const done: Task = {
    ...base[0],
    status: "completed",
    actualFinish: "2027-01-12",
  };
  const fields = { actualFinish: { id: "actual" } };

  const save = nextTaskWrite("project", base, [done], fields);
  if (!save) throw new Error("Missing actual finish write");
  expect(save.write).toMatchObject({
    kind: "scheduleField",
    key: "actualFinish",
    value: { date: "2027-01-12" },
  });
  const saved = writtenTasks(base, save);
  const close = nextTaskWrite("project", saved, [done], fields);
  if (!close) throw new Error("Missing issue close");
  expect(close.write).toEqual({
    kind: "issueStatus",
    issue: "a",
    status: "completed",
  });

  const pending = {
    ...changeDraft(newDraft(saved), [done]),
    pendingWrite: close,
  };
  const remote = [{ ...done, closedDate: "2027-01-13" }];
  const reconciled = refreshDraft(
    reconcileWrittenDraft(pending, remote),
    remote,
  );
  expect(reconciled.conflicts).toEqual([]);
  expect(
    nextTaskWrite("project", reconciled.base, reconciled.tasks, fields),
  ).toBeUndefined();

  const reopened = { ...done, status: undefined, actualFinish: undefined };
  const reopen = nextTaskWrite("project", remote, [reopened], fields);
  if (!reopen) throw new Error("Missing issue reopen");
  expect(reopen.write).toEqual({
    kind: "issueStatus",
    issue: "a",
    status: "open",
  });
  expect(
    nextTaskWrite("project", writtenTasks(remote, reopen), [reopened], fields)
      ?.write,
  ).toMatchObject({
    kind: "scheduleField",
    key: "actualFinish",
    value: undefined,
  });
});

test("WBS-4、SYN-2: 複数のタスクと子を一度に外し、一度で元に戻す", () => {
  const tasks = [task("a"), task("b", "a"), task("c"), task("d")];
  const draft = changeDraft(
    newDraft(tasks),
    editTasks(tasks, { kind: "remove", ids: new Set(["a", "c"]) }),
  );
  expect(draft.tasks.map(({ id }) => id)).toEqual(["d"]);
  expect(undoDraft(draft, false).tasks).toEqual(tasks);
  expect(editTasks(tasks, { kind: "remove", ids: new Set(["gone"]) })).toBe(
    tasks,
  );
});

test("SYN-5: 破棄すると反映済みの変更と表示設定を残し、未反映の変更と履歴を消す", () => {
  const original = [task("a"), task("b")];
  const draft = {
    ...changeDraft(
      newDraft(original),
      original.map((entry) => ({ ...entry, title: `${entry.id} edited` })),
    ),
    applyMode: "automatic" as const,
    columnLayout: { order: ["task"], hidden: ["finish"] },
    scale: "month" as const,
    creations: { "draft-new": { repository: "octo/plan" } },
  };
  const step = nextTaskWrite("project", draft.base, draft.tasks);
  if (!step) throw new Error("Expected title change");
  const partly = { ...draft, base: writtenTasks(draft.base, step) };

  const discarded = discardDraft(partly);

  expect(discarded.tasks.map(({ title }) => title)).toEqual(["a edited", "b"]);
  expect(changesBetween(discarded.base, discarded.tasks)).toEqual([]);
  expect(undoDraft(discarded, false)).toBe(discarded);
  expect(discarded.creations).toEqual({});
  expect(discarded.applyMode).toBe("automatic");
  expect(discarded.scale).toBe("month");
  expect(discarded.columnLayout).toEqual({
    order: ["task"],
    hidden: ["finish"],
  });
});

test("SYN-1、SYN-5: 名前の競合は破棄し、GitHub で変えた自動タスクの日付の選択は残す", () => {
  const original = [
    task("a"),
    { ...task("b"), mode: "asap" as const, start: "2027-01-06" },
  ];
  const renamed = changeDraft(newDraft(original), [
    { ...original[0], title: "Local" },
    original[1],
  ]);
  const conflicted = refreshDraft(renamed, [
    { ...original[0], title: "Remote" },
    { ...original[1], start: "2027-01-08" },
  ]);
  expect(conflicted.conflicts.map(({ kind }) => kind)).toEqual([
    "title",
    "automaticDates",
  ]);

  const discarded = discardDraft(conflicted);

  expect(discarded.tasks.map(({ title, start }) => [title, start])).toEqual([
    ["Remote", undefined],
    ["b", "2027-01-08"],
  ]);
  expect(discarded.conflicts.map(({ kind, id }) => [kind, id])).toEqual([
    ["automaticDates", "b"],
  ]);
});
