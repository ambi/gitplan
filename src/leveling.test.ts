import { expect, test } from "bun:test";
import { createLeveling, scheduleWithLeveling } from "./leveling";
import type { PlanSettings, Task } from "./plan";
import type { ResourceSettings } from "./resources";

const config: PlanSettings = {
  version: 2,
  projectId: "P1",
  defaultRepository: "org/repo",
  calendar: { weekdays: [1, 2, 3, 4, 5], holidays: [], workingDays: [] },
  anchor: { direction: "from-start", date: "2027-01-04" },
};
const resources: ResourceSettings = {
  version: 1,
  projectId: "P1",
  dayMinutes: 480,
  resources: [{ id: "r1", capacity: 100, name: "設備", kind: "equipment" }],
};
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  title: id,
  repository: "org/repo",
  number: 1,
  blockedBy: [],
  mode: "asap",
  duration: 1,
  ...patch,
});
const shared = { resourceAssignments: "r1=100" };
const taskMap = (...tasks: Task[]) =>
  new Map(tasks.map((entry) => [entry.id, entry]));

test("RES-4 同じ余裕なら WBS 順を守り、保存した遅延を後続に二重加算しない", () => {
  const tasks = taskMap(
    task("A", shared),
    task("B", shared),
    task("C", { blockedBy: ["A"] }),
    task("D", { blockedBy: ["B"] }),
  );
  const proposal = createLeveling(tasks, config, resources, {}, "2027-01-07");
  expect(proposal.delays).toEqual({ B: 1 });
  expect(proposal.after.dates.get("B")?.start).toBe("2027-01-05");
  expect(proposal.after.dates.get("D")?.start).toBe("2027-01-06");
  const reopened = scheduleWithLeveling(
    tasks,
    config,
    resources,
    proposal.delays,
  );
  expect(reopened.dates).toEqual(proposal.after.dates);
  expect(
    createLeveling(tasks, config, resources, {}, "2027-01-07").delays,
  ).toEqual(proposal.delays);
});

test("RES-4 固定の後続とラグを守れないときは元の日程と過負荷を保つ", () => {
  const tasks = taskMap(
    task("F", {
      ...shared,
      mode: "manual",
      start: "2027-01-04",
      finish: "2027-01-04",
    }),
    task("B", shared),
    task("C", {
      fixedStart: "2027-01-06",
      blockedBy: ["B"],
      dependencyDetails: [{ from: "B", type: "FS", lag: 1 }],
    }),
  );
  const proposal = createLeveling(tasks, config, resources, {}, "2027-01-07");
  expect(proposal.delays).toEqual({});
  expect(proposal.after.dates.get("B")?.start).toBe("2027-01-04");
  expect(proposal.after.dates.get("C")?.start).toBe("2027-01-06");
  expect(proposal.unplaced.get("B")).toBe("constraint");
  expect(proposal.remaining[0]?.excess).toBe(100);
});

test("RES-4 着手済み・最遅配置のタスクを保ち、逆算と基準日なしでは案を作らない", () => {
  const tasks = taskMap(
    task("A", shared),
    task("B", {
      ...shared,
      progress: 50,
      start: "2027-01-04",
      finish: "2027-01-04",
    }),
    task("C", { mode: "alap", startNoLaterThan: "2027-01-08" }),
    task("D", { mode: "manual", start: "2027-01-08", finish: "2027-01-08" }),
  );
  const proposal = createLeveling(tasks, config, resources, {});
  expect(proposal.delays).toEqual({ A: 1 });
  expect(proposal.after.dates.get("B")).toEqual(proposal.before.dates.get("B"));
  expect(proposal.after.dates.get("C")).toEqual(proposal.before.dates.get("C"));
  expect(
    createLeveling(
      tasks,
      { ...config, anchor: { ...config.anchor, date: null } },
      resources,
      {},
    ).failure,
  ).toBe("anchor");
  expect(
    createLeveling(
      tasks,
      { ...config, anchor: { direction: "from-finish", date: "2027-01-08" } },
      resources,
      {},
    ).failure,
  ).toBe("reverse");
});
