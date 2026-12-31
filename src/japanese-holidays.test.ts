import { expect, test } from "bun:test";
import { datesBetween } from "./dates";
import { japaneseHolidaysFrom, lastHolidayYear } from "./japanese-holidays";

test("CAL-1: 指定した年から、発表済みの最後の年までの祝日をまとめて返す", () => {
  const dates = japaneseHolidaysFrom(lastHolidayYear - 1);
  expect(dates[0]).toBe(`${lastHolidayYear - 1}-01-01`);
  expect(dates.at(-1)).toBe(`${lastHolidayYear}-11-23`);
  expect(japaneseHolidaysFrom(lastHolidayYear + 1)).toEqual([]);
});

test("CAL-1: 期間に含まれる日付を、両端を含めて返す", () => {
  expect(datesBetween("2027-12-30", "2028-01-01")).toEqual([
    "2027-12-30",
    "2027-12-31",
    "2028-01-01",
  ]);
  expect(datesBetween("2027-01-02", "2027-01-01")).toEqual([]);
});
