import { expect, test } from "bun:test";
import { readDates } from "./date-input";

const today = "2027-01-01";
const ranges = (text: string, from = today) =>
  readDates(text, from).ranges.map(({ first, last }) =>
    first === last ? first : `${first}..${last}`,
  );

test("CAL-1: 一日、期間、複数の日付を、一つの欄の文字から読み取る", () => {
  expect(ranges("1/11")).toEqual(["2027-01-11"]);
  expect(ranges("12/29-1/3")).toEqual(["2027-12-29..2028-01-03"]);
  expect(ranges("8/12 〜 8/16")).toEqual(["2027-08-12..2027-08-16"]);
  expect(ranges("8/12–16")).toEqual(["2027-08-12..2027-08-16"]);
  expect(ranges("1/11, 2/11、3/22 4/29")).toEqual([
    "2027-01-11",
    "2027-02-11",
    "2027-03-22",
    "2027-04-29",
  ]);
  expect(ranges("2027-01-11 - 2027-01-13")).toEqual(["2027-01-11..2027-01-13"]);
  expect(ranges("2027/1/1 (金)\n2027/1/11（月）\r\n")).toEqual([
    "2027-01-01",
    "2027-01-11",
  ]);
  expect(ranges("2027年1月11日、１月１２日")).toEqual([
    "2027-01-11",
    "2027-01-12",
  ]);
  expect(readDates("1/2-1/4, 1/3", today).dates).toEqual([
    "2027-01-02",
    "2027-01-03",
    "2027-01-04",
  ]);
  expect(readDates(" , ", today)).toEqual({ ranges: [], dates: [] });
});

test("CAL-1: 年を省いた日付は、今日以降で最も近い日にする", () => {
  expect(ranges("12/30, 1/3", "2027-12-10")).toEqual([
    "2027-12-30",
    "2028-01-03",
  ]);
  expect(ranges("12/10", "2027-12-10")).toEqual(["2027-12-10"]);
  expect(ranges("2/29", today)).toEqual(["2028-02-29"]);
});

test("CAL-1: 読み取れない日付があれば、一日も追加せずに場所と理由を示す", () => {
  const problem = (text: string) => {
    const read = readDates(text, today);
    expect(read.dates).toEqual([]);
    return read.problem;
  };
  expect(problem("1/11, 元日")).toEqual({ kind: "unreadable", text: "元日" });
  expect(problem("2/30")).toEqual({ kind: "unreadable", text: "2/30" });
  expect(problem("2027-02-02-2027-02-01")).toEqual({
    kind: "wrongOrder",
    text: "2027-02-02-2027-02-01",
  });
  expect(problem("2027-01-01-2028-01-02")).toEqual({
    kind: "tooLong",
    text: "2027-01-01-2028-01-02",
  });
});
