import { expect, test } from "bun:test";
import { dayNumber, isoDate } from "./dates";
import { workCalendar } from "./work-calendar";

test("CAL-1: 会社の休日と祝日を休み、休日の出勤日は優先する", () => {
  const calendar = workCalendar({
    weekdays: [1, 2, 3, 4, 5],
    holidays: ["2027-01-11"],
    companyHolidays: ["2027-01-08", "2027-01-11"],
    workingDays: ["2027-01-09", "2027-01-11"],
  });
  const thursday = dayNumber("2027-01-07");
  expect(isoDate(calendar.shift(thursday, 1))).toBe("2027-01-09");
  expect(isoDate(calendar.shift(thursday, 2))).toBe("2027-01-11");
  expect(isoDate(calendar.shift(dayNumber("2027-01-11"), -2))).toBe(
    "2027-01-07",
  );
  expect(calendar.count(thursday, dayNumber("2027-01-11"))).toBe(3);
});

test("CAL-1: 稼働曜日がないときも登録済みの出勤日を使える", () => {
  const calendar = workCalendar({
    weekdays: [],
    holidays: [],
    workingDays: ["2027-01-09"],
  });
  const saturday = dayNumber("2027-01-09");
  expect(calendar.onOrAfter(saturday - 1)).toBe(saturday);
  expect(calendar.shift(saturday, 1)).toBeUndefined();
});
