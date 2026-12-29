import { expect, test } from "bun:test";
import { createGitHubStore } from "./github";

const project = { id: "P1", title: "Release", number: 1 };
const issue = (index: number) => ({
  type: "ISSUE",
  start: { date: "2026-12-29" },
  finish: index === 3 ? null : { date: "2027-01-02" },
  content: {
    __typename: "Issue",
    id: `I${index}`,
    title: `Task ${index}`,
    number: index,
    repository: { nameWithOwner: index === 101 ? "org/other" : "org/repo" },
    parent: index === 101 ? { id: "I1" } : null,
    blockedBy: { nodes: index === 101 ? [{ id: "I2" }] : [] },
  },
});

test("PLN-1: Project の全ページから issue だけを読み、階層と依存を保持する", async () => {
  const cursors: (string | null)[] = [];
  const store = createGitHubStore("fixture-token", async (url, init) => {
    expect(url).toBe("https://api.github.com/graphql");
    expect(init).toMatchObject({
      method: "POST",
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: { Authorization: "Bearer fixture-token" },
    });
    const { query, variables } = JSON.parse(String(init?.body));
    expect(query).toMatch(/^\s*query\b/);
    expect(query).toContain("items(first: 100, after: $after)");
    cursors.push(variables.after);
    const items = variables.after
      ? {
          nodes: [
            issue(101),
            { type: "PULL_REQUEST" },
            { type: "DRAFT_ISSUE" },
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        }
      : {
          nodes: Array.from({ length: 100 }, (_, index) => issue(index + 1)),
          pageInfo: { hasNextPage: true, endCursor: "next" },
        };
    return Response.json({ data: { node: { items } } });
  });

  const plan = await store.readPlan(project);
  expect(cursors).toEqual([null, "next"]);
  expect(plan.tasks.size).toBe(101);
  expect(plan.tasks.get("I101")).toMatchObject({
    repository: "org/other",
    parent: "I1",
    blockedBy: ["I2"],
    start: "2026-12-29",
    finish: "2027-01-02",
  });
  expect(plan.tasks.get("I3")?.finish).toBeUndefined();
});

test("PLN-1: 個人と組織の Project 一覧を読み込む", async () => {
  const requests: string[] = [];
  const store = createGitHubStore("fixture-token", async (_url, init) => {
    const { query, variables } = JSON.parse(String(init?.body));
    const owner = variables.login ? "organization" : "viewer";
    expect(query).toContain(owner);
    const projectsV2 = {
      nodes: variables.after ? [{ ...project, id: "P2" }] : [project],
      pageInfo: {
        hasNextPage: variables.after === null,
        endCursor: variables.after === null ? "next" : null,
      },
    };
    requests.push(`${owner}:${variables.after}`);
    return Response.json({ data: { [owner]: { projectsV2 } } });
  });

  expect(await store.listProjects("")).toHaveLength(2);
  expect(await store.listProjects("org")).toHaveLength(2);
  expect(requests).toEqual([
    "viewer:null",
    "viewer:next",
    "organization:null",
    "organization:next",
  ]);
});

test.each([
  ["token", () => new Response(null, { status: 401 })],
  ["permissions", () => Response.json({ errors: [{ type: "FORBIDDEN" }] })],
  [
    "rate",
    () =>
      Response.json(
        { errors: [{ type: "RATE_LIMITED" }] },
        { headers: { "retry-after": "120" } },
      ),
  ],
  [
    "rate",
    () =>
      Response.json(
        { errors: [{ message: "You have exceeded a secondary rate limit." }] },
        { status: 403 },
      ),
  ],
  [
    "network",
    () => {
      throw new TypeError("fetch failed");
    },
  ],
] as const)("接続の失敗を %s に分類する", async (kind, response) => {
  const store = createGitHubStore("fixture-token", async () => response());
  await expect(store.listProjects("")).rejects.toMatchObject({ kind });
});

test("権限で伏せられた項目があれば、不完全な計画を表示しない", async () => {
  const store = createGitHubStore("fixture-token", async () =>
    Response.json({
      data: {
        node: {
          items: {
            nodes: [{ type: "REDACTED", content: null }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      },
    }),
  );
  await expect(store.readPlan(project)).rejects.toMatchObject({
    kind: "permissions",
  });
});

test("PLN-2: 確認後に必要なフィールドが増えたら書き込み前に止める", async () => {
  const pageInfo = { hasNextPage: false, endCursor: null };
  let fields = [{ name: "Start date", dataType: "DATE" }];
  const writes: string[] = [];
  const store = createGitHubStore("fixture-token", async (_url, init) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("ProjectSetup(")) {
      return Response.json({
        data: {
          node: {
            viewerCanUpdate: true,
            readme: "",
            fields: { nodes: fields, pageInfo },
          },
        },
      });
    }
    if (query.includes("SettingsRepository(")) {
      return Response.json({
        data: {
          repository: {
            nameWithOwner: "org/settings",
            viewerPermission: "WRITE",
            defaultBranchRef: { name: "main", target: { oid: "base-commit" } },
          },
        },
      });
    }
    if (query.includes("SettingsFile(")) {
      expect(variables.expression).toBe("base-commit:.gitplan/P1/plan.json");
      return Response.json({ data: { repository: { object: null } } });
    }
    writes.push(query);
    throw new Error("unexpected request");
  });

  const preview = await store.previewSetup(project, "org/settings");
  expect(preview.reusedDates).toEqual(["Start date"]);
  expect(preview.fields).toContainEqual({
    name: "Target date",
    dataType: "DATE",
  });
  fields = [];

  await expect(store.initializePlan(preview)).rejects.toMatchObject({
    kind: "setupChanged",
  });
  expect(writes).toEqual([]);
});
