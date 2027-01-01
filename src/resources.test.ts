import { expect, test } from "bun:test";
import {
  decodeAssignments,
  encodeAssignments,
  parseResources,
  type ResourceSettings,
} from "./resources";

const settings: ResourceSettings = {
  version: 1,
  projectId: "P1",
  dayMinutes: 480,
  resources: [
    {
      id: "r1",
      kind: "person",
      name: "A",
      capacity: 80,
      daysOff: ["2027-01-04"],
    },
    { id: "r2", kind: "equipment", name: "B", capacity: 100, disabled: true },
  ],
};

test("RES-1 リソースと休暇を読み戻し、プラン ID と実在する日付を検証する", () => {
  expect(parseResources(JSON.stringify(settings), "P1")).toEqual(settings);
  expect(parseResources(JSON.stringify(settings), "P2")).toBeUndefined();
  expect(
    parseResources(JSON.stringify(settings).replace("01-04", "02-29"), "P1"),
  ).toBeUndefined();
});

test("RES-1 無効なリソースに残る割り当てを読み、未知の ID と重複を検出する", () => {
  const parsed = parseResources(JSON.stringify(settings), "P1");
  if (!parsed) throw new Error("Invalid test settings");
  expect(decodeAssignments("r2=100;r1=50", parsed)).toEqual([
    { resourceId: "r1", percent: 50 },
    { resourceId: "r2", percent: 100 },
  ]);
  expect(decodeAssignments("missing=50", parsed)).toBeUndefined();
  expect(decodeAssignments("r1=50;r1=60", parsed)).toBeUndefined();
});

test("RES-1 割り当てフィールドの 1,024 バイトまで保存できる", () => {
  const assignments = Array.from({ length: 41 }, (_, index) => ({
    resourceId: `r${String(index).padStart(2, "0")}${"a".repeat(17)}`,
    percent: 100,
  }));
  expect(encodeAssignments(assignments)?.length).toBe(1024);
  assignments[0].resourceId += "b";
  expect(encodeAssignments(assignments)).toBeUndefined();
});
