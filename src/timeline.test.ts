import { expect, test } from "bun:test";
import { dayNumber } from "./dates";
import { offDays } from "./timeline";

const range = (calendar?: Parameters<typeof offDays>[2]) =>
  offDays(dayNumber("2027-01-08"), dayNumber("2027-01-19"), calendar).map(
    ({ day, length, holiday }) => [
      day - dayNumber("2027-01-08"),
      length,
      holiday,
    ],
  );

test("GNT-3、CAL-1: 休みの曜日と休日を分け、休日の出勤日を除く", () => {
  // 2027-01-08 は金曜日。土日の 9〜10 日と 16〜17 日が休み。
  expect(range()).toEqual([
    [1, 2, false],
    [8, 2, false],
  ]);
  expect(
    range({
      weekdays: [1, 2, 3, 4, 5],
      holidays: ["2027-01-11"],
      companyHolidays: ["2027-01-12"],
      workingDays: ["2027-01-16"],
    }),
  ).toEqual([
    [1, 2, false],
    [3, 2, true],
    [9, 1, false],
  ]);
});
