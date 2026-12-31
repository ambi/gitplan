import { expect, test } from "bun:test";
import {
  type DateField,
  dateBlock,
  dateEdit,
  progressEdit,
} from "./cell-edits";
import { dayNumber } from "./dates";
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
const task = (patch: Partial<Task> = {}): Task => ({
  id: "a",
  title: "a",
  number: 1,
  repository: "octo/plan",
  blockedBy: [],
  mode: "asap",
  duration: 1,
  ...patch,
});

function edit(target: Task, field: DateField, date: string) {
  const tasks = new Map([[target.id, target]]);
  const { dates } = calculateSchedule(tasks, config.calendar, config.anchor);
  const shown = { ...target, ...dates.get(target.id) };
  const bar =
    shown.start && shown.finish
      ? { start: dayNumber(shown.start), finish: dayNumber(shown.finish) }
      : undefined;
  return dateEdit({
    tasks,
    config,
    bars: new Map(bar ? [[target.id, bar]] : []),
    id: target.id,
    field,
    date,
  });
}

test("EDT-4、SCH-4: 自動タスクの開始日は下限の制約に、終了日は期間に変える", () => {
  expect(edit(task(), "start", "2027-01-13")).toEqual({
    patch: { startNoEarlierThan: "2027-01-13" },
    reasons: [],
  });
  expect(edit(task(), "finish", "2027-01-13")).toEqual({
    patch: { duration: 3 },
    reasons: [],
  });
});

test("EDT-4: 自動タスクを入力した日に置けないときは理由を返す", () => {
  expect(edit(task(), "start", "2027-01-11")).toEqual({
    patch: { startNoEarlierThan: "2027-01-11" },
    reasons: ["holiday"],
  });
  expect(edit(task(), "start", "2027-01-04")).toMatchObject({
    reasons: ["planStart"],
  });
});

test("EDT-4、SCH-3: 固定した日付は、固定した側の欄で変える", () => {
  const fixed = task({ fixedStart: "2027-01-13" });
  expect(dateBlock(fixed, "start", { summary: false, placed: true })).toBe(
    undefined,
  );
  expect(dateBlock(fixed, "finish", { summary: false, placed: true })).toBe(
    "fixed",
  );
  expect(edit(fixed, "start", "2027-01-16")).toEqual({
    patch: { fixedStart: "2027-01-16" },
    reasons: [],
  });
});

test("EDT-4、SCH-2: 手動のタスクは入力した日付にし、期間を合わせる", () => {
  const manual = task({
    mode: "manual",
    start: "2027-01-08",
    finish: "2027-01-08",
  });
  expect(edit(manual, "finish", "2027-01-13")).toEqual({
    patch: { finish: "2027-01-13", duration: 3 },
    reasons: [],
  });
  expect(edit(manual, "start", "")).toEqual({
    patch: { start: undefined },
    reasons: [],
  });
});

test("EDT-4: 使えない日付は計画を変えずに理由を返す", () => {
  expect(edit(task(), "finish", "2027-01-07")).toEqual({ problem: "range" });
  expect(edit(task(), "start", "")).toEqual({ problem: "date" });
  expect(
    edit(
      task({ mode: "manual", start: "2027-01-08", finish: "2027-01-08" }),
      "start",
      "2027-01-12",
    ),
  ).toEqual({ problem: "range" });
});

test("EDT-4: 日付を変更できない理由を返す", () => {
  const block = (patch: Partial<Task>, summary = false, placed = true) =>
    dateBlock(task(patch), "start", { summary, placed });
  expect(block({})).toBe(undefined);
  expect(block({}, true)).toBe("summary");
  expect(block({ status: "completed" })).toBe("closed");
  expect(block({ progress: 10 })).toBe("started");
  expect(block({}, false, false)).toBe("noAnchor");
  // 手動のタスクは、タスクの詳細と同じく、着手後や日付がないときも変えられる。
  expect(block({ mode: "manual", progress: 10 }, false, false)).toBe(undefined);
});

test("EDT-4、TRK-1: 進捗率を読み取り、着手したら開始日を残す", () => {
  expect(progressEdit(task(), "2027-01-08", "0")).toEqual({ progress: 0 });
  expect(progressEdit(task(), "2027-01-08", "45")).toEqual({
    progress: 45,
    start: "2027-01-08",
  });
  expect(
    progressEdit(
      task({ progress: 10, start: "2027-01-07" }),
      "2027-01-08",
      "45",
    ),
  ).toEqual({ progress: 45, start: "2027-01-07" });
  for (const text of ["", "-1", "101", "x"])
    expect(progressEdit(task(), "2027-01-08", text)).toBe(undefined);
});
