import { expect, test } from "bun:test";
import { manualDates } from "./manual-dates";

const calendar = {
  weekdays: [1, 2, 3, 4, 5],
  holidays: ["2027-01-11"],
  workingDays: [],
};
// 2027-01-08 は金曜日、2027-01-11 は祝日。
const task = { start: "2027-01-08", finish: "2027-01-12", duration: 2 };

test("SCH-3: 手動のタスクは、期間を変えると終了日を稼働日で合わせる", () => {
  expect(manualDates(task, { duration: 3 }, calendar)).toEqual({
    duration: 3,
    finish: "2027-01-13",
  });
  expect(manualDates(task, { duration: 0 }, calendar)).toEqual({
    duration: 0,
    start: "2027-01-08",
    finish: "2027-01-08",
  });
  expect(manualDates({ duration: 1 }, { duration: 4 }, calendar)).toEqual({
    duration: 4,
  });
});

test("SCH-3: 手動のタスクは、日付を変えると期間を合わせ、開始と終了の逆転は拒む", () => {
  expect(manualDates(task, { finish: "2027-01-15" }, calendar)).toEqual({
    finish: "2027-01-15",
    duration: 5,
  });
  // 休日だけの範囲でも、期間は 1 日より短くしない。
  expect(
    manualDates(
      { start: "2027-01-09", duration: 1 },
      { finish: "2027-01-10" },
      calendar,
    ),
  ).toEqual({ finish: "2027-01-10", duration: 1 });
  expect(manualDates(task, { start: "2027-01-13" }, calendar)).toBeUndefined();
  expect(manualDates(task, { start: undefined }, calendar)).toEqual({
    start: undefined,
  });
});

test("SCH-3: 手動のマイルストーンは、開始日と終了日を同じ日に保つ", () => {
  const milestone = { ...task, duration: 0 };
  expect(manualDates(milestone, { finish: "2027-01-20" }, calendar)).toEqual({
    start: "2027-01-20",
    finish: "2027-01-20",
  });
});
