import { expect, test } from "bun:test";
import { createGitHubStore, settingsLocation } from "./github";
import type { PlanSettings } from "./plan";

const project = { id: "P1", title: "Release", number: 1 };
const endPage = { hasNextPage: false, endCursor: null };

test("RES-1 フィールド作成の失敗後に再試行し、作成済みのフィールドを使う", async () => {
  const prefix = ".gitplan/P1/";
  const settings: PlanSettings = {
    version: 1,
    projectId: "P1",
    defaultRepository: "org/settings",
    calendar: { weekdays: [1], holidays: [], workingDays: [] },
    anchor: { direction: "from-start", date: null },
  };
  const files = new Map([[`${prefix}plan.json`, JSON.stringify(settings)]]);
  const fields: { id: string; name: string; dataType: string }[] = [];
  let fail = true;
  let visibility = "PRIVATE";
  let permission = "WRITE";
  const store = createGitHubStore("fixture-token", async (_url, init) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("ProjectSetup(")) {
      return Response.json({
        data: {
          viewer: { id: "viewer" },
          node: {
            viewerCanUpdate: true,
            readme: "GitPlan: `org/settings/.gitplan/P1/plan.json`",
            fields: { nodes: fields, pageInfo: endPage },
          },
        },
      });
    }
    if (query.includes("SettingsRepository("))
      return Response.json({
        data: {
          repository: {
            nameWithOwner: "org/settings",
            viewerPermission: permission,
            visibility,
            defaultBranchRef: { name: "main", target: { oid: "head" } },
          },
        },
      });
    if (query.includes("SettingsFile(")) {
      const text = files.get(variables.expression.split(":")[1]);
      return Response.json({
        data: { repository: { object: text ? { text } : null } },
      });
    }
    if (query.includes("AddPlanField(")) {
      const { name, dataType } = variables.input;
      if (fields.length && fail) {
        fail = false;
        return Response.json({ errors: [{ type: "FORBIDDEN" }] });
      }
      fields.push({ id: String(fields.length + 1), name, dataType });
      return Response.json({
        data: { createProjectV2Field: { projectV2Field: { name } } },
      });
    }
    if (query.includes("SavePlanSettings(")) {
      expect(variables.input.expectedHeadOid).toBe("head");
      for (const { path, contents } of variables.input.fileChanges.additions) {
        files.set(
          path,
          new TextDecoder().decode(
            Uint8Array.from(atob(contents), (c) => c.charCodeAt(0)),
          ),
        );
      }
      return Response.json({
        data: { createCommitOnBranch: { commit: { oid: "next" } } },
      });
    }
    expect(query).toContain("ProjectItems(");
    return Response.json({
      data: { node: { items: { nodes: [], pageInfo: endPage } } },
    });
  });

  const original = await store.readPlan(project);
  fields.push(
    ...Array.from({ length: 49 }, (_, index) => ({
      id: `existing-${index}`,
      name: `Custom ${index}`,
      dataType: "TEXT",
    })),
  );
  await expect(store.previewResources(original)).rejects.toMatchObject({
    kind: "fieldLimit",
  });
  fields.length = 0;
  fields.push({
    id: "conflicting",
    name: "GitPlan Resource Assignments",
    dataType: "NUMBER",
  });
  await expect(store.previewResources(original)).rejects.toMatchObject({
    kind: "fieldConflict",
    field: "GitPlan Resource Assignments",
  });
  fields.length = 0;
  permission = "READ";
  await expect(store.previewResources(original)).rejects.toMatchObject({
    kind: "repositoryWrite",
  });
  permission = "WRITE";
  expect(files.size).toBe(1);
  const preview = await store.previewResources(original);
  await expect(store.enableResources(original, preview)).rejects.toMatchObject({
    kind: "permissions",
  });
  expect(fields.map(({ name }) => name)).toEqual([
    "GitPlan Resource Assignments",
  ]);
  expect(JSON.parse(files.get(`${prefix}plan.json`) ?? "").version).toBe(1);
  expect((await store.readPlan(project)).resources).toBeUndefined();
  const enabled = await store.enableResources(original, preview);
  expect(fields.map(({ name }) => name)).toEqual([
    "GitPlan Resource Assignments",
    "GitPlan Effort (minutes)",
  ]);
  expect(enabled.settings?.config.version).toBe(2);
  expect(enabled.resources?.dayMinutes).toBe(480);
  if (!enabled.resources) throw new Error("Missing resource settings");
  const before = files.get(`${prefix}resources.json`);
  const changed = {
    ...enabled.resources,
    resources: [
      {
        id: "r1",
        kind: "person" as const,
        name: "Alex",
        capacity: 80,
        daysOff: ["2027-02-10"],
      },
    ],
  };
  visibility = "PUBLIC";
  await expect(store.writeResources(enabled, changed)).rejects.toMatchObject({
    kind: "resourceVisibility",
  });
  expect(files.get(`${prefix}resources.json`)).toBe(before);
  visibility = "PRIVATE";
  await store.writeResources(enabled, changed);
  expect((await store.readPlan(project)).resources).toEqual(changed);
});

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
    if (query.includes("ProjectSetup(")) {
      return Response.json({
        data: { node: { fields: { nodes: [], pageInfo: endPage } } },
      });
    }
    expect(query).toContain(
      "items(first: 100, after: $after, orderBy: {field: POSITION, direction: ASC})",
    );
    expect(variables).toMatchObject({
      start: "Start date",
      finish: "Target date",
    });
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
    expect(query).toMatch(/viewer\s*\{\s*id\b/);
    const projectsV2 = {
      nodes: variables.after ? [{ ...project, id: "P2" }] : [project],
      pageInfo: {
        hasNextPage: variables.after === null,
        endCursor: variables.after === null ? "next" : null,
      },
    };
    requests.push(`${owner}:${variables.after}`);
    const viewer = { id: "user-id" };
    return Response.json({
      data: variables.login
        ? { viewer, organization: { id: "org-id", projectsV2 } }
        : { viewer: { ...viewer, projectsV2 } },
    });
  });

  const projects = [project, { ...project, id: "P2" }];
  expect(await store.listProjects("")).toEqual({
    viewerId: "user-id",
    ownerId: "user-id",
    projects,
  });
  expect(await store.listProjects("org")).toEqual({
    viewerId: "user-id",
    ownerId: "org-id",
    projects,
  });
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
  const store = createGitHubStore("fixture-token", async (_url, init) => {
    const { query } = JSON.parse(String(init.body));
    if (query.includes("ProjectSetup(")) {
      return Response.json({
        data: { node: { fields: { nodes: [], pageInfo: endPage } } },
      });
    }
    return Response.json({
      data: {
        node: {
          items: {
            nodes: [{ type: "REDACTED", content: null }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      },
    });
  });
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

  const preview = await store.previewSetup(project, "org/settings", {
    start: "Start date",
    finish: "",
  });
  expect(preview.dateFields).toEqual({
    start: "Start date",
    finish: "Planned Finish",
  });
  expect(preview.fields).toContainEqual({
    name: "Planned Finish",
    dataType: "DATE",
  });
  fields = [];

  await expect(store.initializePlan(preview)).rejects.toMatchObject({
    kind: "setupChanged",
  });
  expect(writes).toEqual([]);
});

test("PLN-3: Project の ID に記号があっても、保存先の設定ファイルを指す", () => {
  const config: PlanSettings = {
    version: 1,
    projectId: "P/1=",
    defaultRepository: "org/repo",
    calendar: { weekdays: [1], holidays: [], workingDays: [] },
    anchor: { direction: "from-start", date: null },
  };
  const settings = { repository: "org/settings", config };
  expect(
    settingsLocation({ project: { ...project, id: "P/1=" }, settings }),
  ).toEqual({
    repository: "org/settings",
    path: ".gitplan/P%2F1%3D/plan.json",
    url: "https://github.com/org/settings/blob/HEAD/.gitplan/P%252F1%253D/plan.json",
  });
});

test("旧形式の共有設定は Start date と Target date で開く", async () => {
  const store = createGitHubStore("fixture-token", async (_url, init) => {
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("ProjectSetup(")) {
      return Response.json({
        data: {
          node: {
            readme: "GitPlan: `org/settings/.gitplan/P1/plan.json`",
            viewerCanUpdate: false,
            fields: {
              nodes: [
                { name: "Planned Start", dataType: "DATE" },
                { name: "Planned Finish", dataType: "DATE" },
              ],
              pageInfo: endPage,
            },
          },
        },
      });
    }
    if (query.includes("SettingsRepository(")) {
      return Response.json({
        data: {
          repository: {
            nameWithOwner: "org/settings",
            viewerPermission: "READ",
            defaultBranchRef: { name: "main", target: { oid: "base-commit" } },
          },
        },
      });
    }
    if (query.includes("SettingsFile(")) {
      return Response.json({
        data: {
          repository: {
            object: {
              text: JSON.stringify({
                version: 1,
                projectId: project.id,
                calendar: {
                  weekdays: [1, 2, 3, 4, 5],
                  holidays: [],
                  workingDays: [],
                },
                anchor: { direction: "from-start", date: null },
                defaultRepository: "org/settings",
              }),
            },
          },
        },
      });
    }

    expect(query).toContain("ProjectItems(");
    expect(variables).toMatchObject({
      start: "Start date",
      finish: "Target date",
    });
    return Response.json({
      data: { node: { items: { nodes: [issue(1)], pageInfo: endPage } } },
    });
  });

  const plan = await store.readPlan(project);
  expect(plan.settings?.repository).toBe("org/settings");
  expect(plan.tasks.get("I1")?.finish).toBe("2027-01-02");
});
