import { expect, test } from "bun:test";
import { withChrome } from "./chrome";

const fixture = `
  const date = new Date();
  const plainDate = (offset) => {
    const day = new Date(date);
    day.setDate(day.getDate() + offset);
    return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
      .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0")).join("-");
  };
  const project = { id: "project", title: "Release plan", number: 7 };
  const count = new URL(location.href).searchParams.has("large") ? 1000 : 101;
  const endPage = { hasNextPage: false, endCursor: null };
  const scenario = new URL(location.href).searchParams;
  const setupScenario = scenario.has("setup");
  const scheduleScenario = scenario.has("schedule");
  const trackingScenario = scenario.has("tracking");
  const wbsScenario = scenario.has("wbs") || scheduleScenario;
  const issues = [
    { id: "a", number: 1, title: "Preparation" },
    { id: "b", number: 2, title: "Review" },
    { id: "c", number: 3, title: "Publish" },
  ];
  const membership = ["a", "b", "c"];
  window.wbsWrites = [];
  window.issueSearchVisible = false;
  window.limitOrder = false;
  if (wbsScenario) {
    const schedule = window.setInterval;
    window.setInterval = (callback, ms, ...args) => {
      if (ms === 60000) window.refreshWbs = callback;
      return schedule(callback, ms, ...args);
    };
  }
  window.changeTitle = title => { issues[0].title = title; };
  const repo = { nameWithOwner: "octo/plan" };
  const node = issue => ({ __typename: "Issue", ...issue, repository: repo, parent: issue.parent ? { id: issue.parent } : null,
    blockedBy: { nodes: (issue.predecessors || []).map(id => ({ id, number: issues.find(issue => issue.id === id).number, repository: repo })) } });
  const response = data => Response.json({ data });
  const settingsPath = ".gitplan/project/plan.json";
  let setupReadme = "Existing team notes";
  let settingsFile = null;
  let loseFieldResponse = true;
  const fields = [
    { name: "Start date", dataType: "DATE" },
    { name: "Target date", dataType: "DATE" },
    { name: "Delivery Begins", dataType: "DATE" },
  ];
  let schedulingSettings = {
    version: 1, projectId: project.id, defaultRepository: "octo/plan",
    calendar: { weekdays: [1, 2, 3, 4, 5], holidays: [], workingDays: [] },
    anchor: { direction: "from-start", date: null },
  };
  if (scheduleScenario) {
    fields[0].id = "start";
    fields[1].id = "finish";
    fields.push(
      { id: "duration", name: "Duration (workdays)", dataType: "NUMBER" },
      { id: "mode", name: "GP Mode", dataType: "SINGLE_SELECT",
        options: [{ id: "m-auto", name: "asap" }, { id: "m-late", name: "alap" }, { id: "m-manual", name: "manual" }] },
      { id: "dependencyText", name: "GP Dependencies", dataType: "TEXT" },
      { id: "constraintText", name: "GitPlan Schedule Constraints", dataType: "TEXT" },
    );
    issues[0].schedule = { start: { date: "2027-01-08" }, finish: { date: "2027-01-08" } };
    issues[1].schedule = { mode: { name: "asap" }, duration: { number: 1 } };
    issues[2].schedule = { mode: { name: "asap" }, duration: { number: 0 } };
    window.changeSchedule = (id, value) => Object.assign(issues.find(issue => issue.id === id).schedule, value);
    window.scheduleWrites = [];
    if (trackingScenario) {
      fields.push(
        { id: "progress", name: "Progress (%)", dataType: "NUMBER" },
        { id: "actualFinish", name: "Actual Finish", dataType: "DATE" },
        { id: "deadline", name: "Deadline", dataType: "DATE" },
      );
      issues[0].bodyText = "Details <em>as text</em>";
      issues[1].state = "CLOSED";
      issues[1].stateReason = "COMPLETED";
      issues[1].closedAt = "2027-01-11T01:20:00Z";
      issues[1].schedule.start = { date: "2027-01-08" };
      issues[2].predecessors = ["b"];
      window.cancelPublish = () => {
        issues[2].state = "CLOSED";
        issues[2].stateReason = "NOT_PLANNED";
        window.refreshWbs();
      };
      schedulingSettings.anchor.date = "2027-01-08";
    }
    if (scenario.has("gantt")) {
      schedulingSettings.anchor.date = "2027-01-08";
      schedulingSettings.calendar.holidays = ["2027-01-11"];
    }
  }
  window.setupWrites = [];
  window.requests = [];
  window.fetch = async (url, init) => {
    window.requests.push({ url, redirect: init.redirect, credentials: init.credentials });
    const { query, variables } = JSON.parse(init.body);
    const token = init.headers.Authorization;
    if (token.endsWith("invalid")) return new Response(null, { status: 401 });
    if (token.endsWith("denied")) return Response.json({ errors: [{ type: "FORBIDDEN" }] });
    if (token.endsWith("limited")) return Response.json({ errors: [{ type: "RATE_LIMITED" }] });
    if (token.endsWith("offline")) throw new TypeError("Offline");
    if (query.includes("Projects(")) {
      const owner = variables.login ? "organization" : "viewer";
      return Response.json({ data: { [owner]: { projectsV2: {
        nodes: [project], pageInfo: { hasNextPage: false, endCursor: null },
      } } } });
    }
    if (wbsScenario) {
      if (query.includes("ProjectSetup(")) return response({
        viewer: { id: "test-account" },
        node: { viewerCanUpdate: true, readme: "GitPlan: " + String.fromCharCode(96) + "octo/plan/" + settingsPath + String.fromCharCode(96),
          fields: { nodes: fields, pageInfo: endPage } },
      });
      if (query.includes("SettingsRepository(")) return response({ repository: {
        ...repo, viewerPermission: "WRITE", defaultBranchRef: { name: "main", target: { oid: "head" } },
      } });
      if (query.includes("SettingsFile(")) return response({ repository: { object: {
        __typename: "Blob", isTruncated: false, text: JSON.stringify(schedulingSettings),
      } } });
      if (query.includes("ProjectItems(")) return response({ node: { items: {
        nodes: membership.map(id => {
          const issue = issues.find(issue => issue.id === id);
          return { type: "ISSUE", id: "item-" + id, content: node(issue), ...issue.schedule };
        }),
        pageInfo: endPage,
      } } });
      if (scheduleScenario && query.includes("SavePlanSettings(")) {
        const { expectedHeadOid, fileChanges } = variables.input;
        if (expectedHeadOid !== "head" || fileChanges.additions[0].path !== settingsPath)
          throw new Error("Unexpected calendar commit target");
        schedulingSettings = JSON.parse(atob(fileChanges.additions[0].contents));
        window.scheduleWrites.push(["calendar", schedulingSettings]);
        return response({ createCommitOnBranch: { commit: { oid: "saved" } } });
      }
      if (query.includes("WbsChildOrder(")) return response({ nodes: variables.ids.map(id => ({
        id, subIssues: { nodes: issues.filter(issue => issue.parent === id).map(({ id }) => ({ id })) },
      })) });
      if (query.includes("WbsIssueRepository(")) return response({ repository: { id: "repo" } });
      if (query.includes("WbsFindCreatedIssue(")) return response({ repository: { issues: {
        nodes: window.issueSearchVisible ? issues.filter(issue => issue.body).map(node) : [],
        pageInfo: endPage,
      } } });
      if (query.includes("WbsCreateIssue(")) {
        const { title, body } = variables.input;
        if (!body.includes("<!-- gitplan-task:draft-")) throw new Error("Missing creation marker");
        window.wbsWrites.push("create:" + title);
        issues.push({ id: "new", number: 4, title, body });
        throw new TypeError("The issue was saved but the response was lost");
      }
      if (trackingScenario && query.includes("AssignableUsers(")) {
        const nodes = variables.login === "dev" ? [{ id: "user", login: "dev" }] : [];
        return response({ repository: { assignableUsers: { nodes } } });
      }
      if (query.includes("WbsWriteTask(")) {
        const input = variables.input;
        if (scheduleScenario && query.includes("addBlockedBy(")) {
          const issue = issues.find(issue => issue.id === input.issueId);
          (issue.predecessors ||= []).push(input.blockingIssueId);
          window.scheduleWrites.push(["blockedBy", input.issueId, input.blockingIssueId]);
          return response({ addBlockedBy: { issue: { id: input.issueId } } });
        }
        if (scheduleScenario && query.includes("updateProjectV2ItemFieldValue(")) {
          const issue = issues.find(issue => "item-" + issue.id === input.itemId);
          const value = input.fieldId === "mode"
            ? { name: ({ "m-auto": "asap", "m-late": "alap", "m-manual": "manual" })[input.value.singleSelectOptionId] } : input.value;
          issue.schedule[input.fieldId] = value;
          window.scheduleWrites.push([input.fieldId, issue.id, input.value]);
          return response({ updateProjectV2ItemFieldValue: { projectV2Item: { id: input.itemId } } });
        }
        if (trackingScenario && query.includes("clearProjectV2ItemFieldValue(")) {
          const issue = issues.find(issue => "item-" + issue.id === input.itemId);
          delete issue.schedule[input.fieldId];
          window.scheduleWrites.push(["clear", issue.id, input.fieldId]);
          return response({ clearProjectV2ItemFieldValue: { projectV2Item: { id: input.itemId } } });
        }
        if (trackingScenario && (query.includes("closeIssue(") || query.includes("reopenIssue("))) {
          const issue = issues.find(({ id }) => id === input.issueId);
          const operation = query.includes("reopenIssue(") ? "reopenIssue" : "closeIssue";
          issue.state = operation === "reopenIssue" ? "OPEN" : "CLOSED";
          issue.stateReason = issue.state === "CLOSED" ? input.stateReason : null;
          window.scheduleWrites.push([operation, issue.id]);
          return response({ [operation]: { issue: { id: issue.id } } });
        }
        if (query.includes("addProjectV2ItemById(")) {
          membership.push(input.contentId);
          window.wbsWrites.push("add:" + input.contentId);
          const issue = issues.find(({ id }) => id === input.contentId);
          return response({ addProjectV2ItemById: { item: { id: "item-" + input.contentId, content: node(issue) } } });
        }
        if (query.includes("updateIssue(")) {
          const issue = issues.find(({ id }) => id === input.id);
          if (input.assigneeIds) {
            issue.assignees = { nodes: input.assigneeIds.map(id => ({ id, login: "dev" })) };
            window.scheduleWrites.push(["assignees", issue.id, input.assigneeIds]);
          } else {
            issue.title = input.title;
            window.wbsWrites.push("rename:" + input.id);
          }
          return response({ updateIssue: { issue: { id: input.id } } });
        }
        if (query.includes("addSubIssue(")) {
          issues.find(({ id }) => id === input.subIssueId).parent = input.issueId;
          window.wbsWrites.push("link:" + input.issueId + ":" + input.subIssueId);
          return response({ addSubIssue: { issue: { id: input.issueId } } });
        }
        if (query.includes("deleteProjectV2Item(")) {
          membership.splice(membership.indexOf(input.itemId.slice(5)), 1);
          window.wbsWrites.push("remove:" + input.itemId);
          return response({ deleteProjectV2Item: { deletedItemId: input.itemId } });
        }
        if (query.includes("updateProjectV2ItemPosition(")) {
          if (window.limitOrder) {
            window.limitOrder = false;
            return new Response(null, { status: 429, headers: { "retry-after": "1" } });
          }
          const id = input.itemId.slice(5);
          membership.splice(membership.indexOf(id), 1);
          const index = input.afterId ? membership.indexOf(input.afterId.slice(5)) + 1 : 0;
          membership.splice(index, 0, id);
          window.wbsWrites.push("order:" + id);
          return response({ updateProjectV2ItemPosition: { clientMutationId: null } });
        }
        throw new Error("Unexpected write " + query);
      }
    }
    if (query.includes("ProjectSetup(")) {
      return Response.json({ data: { node: {
        viewerCanUpdate: setupScenario && !token.endsWith("reader"),
        readme: setupScenario ? setupReadme : "",
        url: "https://github.com/users/octo/projects/7",
        fields: { nodes: fields, pageInfo: endPage },
      } } });
    }
    if (setupScenario) {
      if (query.includes("SettingsRepository(")) {
        if (variables.owner !== "octo" || variables.name !== "plan") {
          return Response.json({ errors: [{ type: "NOT_FOUND" }] });
        }
        return Response.json({ data: { repository: {
          nameWithOwner: "octo/plan",
          viewerPermission: token.endsWith("reader") ? "READ" : "WRITE",
          defaultBranchRef: { name: "main", target: {
            oid: settingsFile ? "saved" : "original",
          } },
        } } });
      }
      if (query.includes("SettingsFile(")) {
        const head = settingsFile ? "saved" : "original";
        if (variables.owner !== "octo" || variables.name !== "plan" ||
            variables.expression !== head + ":" + settingsPath) {
          return Response.json({ errors: [{ type: "NOT_FOUND" }] });
        }
        return Response.json({ data: { repository: {
          object: settingsFile ? { __typename: "Blob", text: settingsFile, isTruncated: false } : null,
        } } });
      }
      if (query.includes("SavePlanSettings(")) {
        const { branch, expectedHeadOid, fileChanges } = variables.input;
        if (settingsFile || branch.repositoryNameWithOwner !== "octo/plan" ||
            branch.refName !== "refs/heads/main" || expectedHeadOid !== "original" ||
            fileChanges.additions[0].path !== settingsPath) {
          throw new Error("The commit must target the branch and head read in the preceding query");
        }
        settingsFile = atob(fileChanges.additions[0].contents);
        window.setupWrites.push("file");
        return Response.json({ data: { createCommitOnBranch: { commit: { oid: "saved" } } } });
      }
      if (query.includes("AddPlanField(")) {
        const { projectId, name, dataType, singleSelectOptions } = variables.input;
        if (projectId !== project.id || fields.some((field) => field.name === name)) {
          throw new Error("The field already exists or belongs to a different project");
        }
        fields.push({ name, dataType, options: singleSelectOptions });
        window.setupWrites.push(name);
        if (loseFieldResponse) {
          loseFieldResponse = false;
          throw new TypeError("The server saved the field but the response was lost");
        }
        return Response.json({ data: { createProjectV2Field: { projectV2Field: { name } } } });
      }
      if (query.includes("SavePlanReadme(")) {
        const { readme, projectId } = variables.input;
        if (projectId !== project.id || !readme.startsWith("Existing team notes") ||
            !readme.endsWith("octo/plan/" + settingsPath + String.fromCharCode(96))) {
          throw new Error("The existing README and the approved settings location must be preserved");
        }
        setupReadme = readme;
        window.setupWrites.push("readme");
        return Response.json({ data: { updateProjectV2: { projectV2: { id: projectId } } } });
      }
    }
    if (query.includes("ProjectItems(")) {
      window.lastDateFields = { start: variables.start, finish: variables.finish };
    }
    const first = Number(variables.after || 0);
    const end = Math.min(first + 100, count);
    const nodes = [];
    for (let i = first; i < end; i++) {
      const offset = i % 6;
      nodes.push({
        type: "ISSUE",
        start: i === 2 ? null : { date: plainDate(variables.start === "Delivery Begins" ? offset - 2 : offset - 1) },
        finish: i === 2 ? null : { date: plainDate(offset + 1) },
        content: {
          __typename: "Issue",
          id: String(i),
          title: "Task " + (i + 1),
          number: i + 1,
          repository: { nameWithOwner: i % 2 === 1 ? "octo/other" : "octo/plan" },
          parent: i % 10 === 0 ? null : { id: String(i - i % 10) },
          blockedBy: { nodes: i > 0 ? [{ id: String(i - 1) }] : [] },
        },
      });
    }
    if (end === count) nodes.push({ type: "DRAFT_ISSUE" }, { type: "PULL_REQUEST" });
    return Response.json({ data: { node: {
      items: { nodes, pageInfo: { hasNextPage: end < count, endCursor: String(end) } },
    } } });
  };
`;

async function withApp<T>(
  run: (view: Bun.WebView, url: URL) => Promise<T>,
): Promise<T> {
  const html = await Bun.file("dist/index.html").text();
  const files = Object.fromEntries(
    [...new Bun.Glob("*").scanSync("dist")]
      .filter((file) => file !== "index.html")
      .map((file) => [
        `/${file}`,
        () => new Response(Bun.file(`dist/${file}`)),
      ]),
  );
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: {
      ...files,
      "/": () =>
        new Response(html, { headers: { "Content-Type": "text/html" } }),
      "/mock": () =>
        new Response(
          html.replace("</head>", '<script src="/mock.js"></script></head>'),
          { headers: { "Content-Type": "text/html" } },
        ),
      "/mock.js": () =>
        new Response(fixture, {
          headers: { "Content-Type": "text/javascript" },
        }),
    },
  });
  try {
    return await withChrome((view) => run(view, server.url));
  } finally {
    await server.stop(true);
  }
}

async function load(view: Bun.WebView, url: URL) {
  await view.navigate(url.href);
  await expect
    .poll(() => view.evaluate('document.querySelector("main h1")?.textContent'))
    .toBe("GitPlan");
  await view.evaluate(`(() => {
    const language = document.querySelector(".language");
    language.value = "en";
    language.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
}

async function connect(view: Bun.WebView, token: string, remember = false) {
  await view.evaluate(`(() => {
    document.querySelector("#token").value = ${JSON.stringify(token)};
    const checkbox = document.querySelector(".check input");
    if (checkbox.checked !== ${remember}) checkbox.click();
    document.querySelector("button.primary").click();
  })()`);
}

test("ビルドしたページでは CSP が GitHub API 以外への fetch を遮断する", async () => {
  await withApp(async (view, url) => {
    await load(view, url);
    expect(
      await view.evaluate(
        `document.querySelector('meta[http-equiv="Content-Security-Policy"]').content`,
      ),
    ).toMatch(/(?:^|;\s*)connect-src https:\/\/api\.github\.com(?:;|$)/);
    const blocked = await view.evaluate(`(async () => {
      const violations = [];
      document.addEventListener("securitypolicyviolation", event => {
        violations.push([event.effectiveDirective, new URL(event.blockedURI).origin]);
      });
      await Promise.allSettled([fetch("/blocked"), fetch("https://example.invalid/")]);
      await new Promise(resolve => setTimeout(resolve, 30));
      return violations;
    })()`);
    expect(blocked).toEqual(
      expect.arrayContaining([
        ["connect-src", url.origin],
        ["connect-src", "https://example.invalid"],
      ]),
    );
  });
}, 15_000);

test("4 種類の GitHub の失敗に応じた理由と対処を表示する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock", url));
    for (const [token, expected] of [
      ["invalid", "invalid or expired"],
      ["denied", "Check its permissions"],
      ["limited", "Wait before trying again"],
      ["offline", "internet connection"],
    ]) {
      await connect(view, token);
      await expect
        .poll(() =>
          view.evaluate('document.querySelector("[role=alert]")?.textContent'),
        )
        .toContain(expected);
    }
    expect(
      await view.evaluate("[sessionStorage.length, localStorage.length]"),
    ).toEqual([0, 0]);
  });
}, 15_000);

test("選択した保存先だけにトークンが残り、画面から削除できる", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock", url));
    await connect(view, "fixture-session");
    await expect
      .poll(() => view.evaluate('document.querySelector("#project")?.value'))
      .toBe("project");
    expect(
      await view.evaluate(
        "[sessionStorage.getItem('gitplan.github-token'), localStorage.length]",
      ),
    ).toEqual(["fixture-session", 0]);
    await view.evaluate(
      'document.querySelector(".plan-heading .back, .setup-card .back").click()',
    );
    await connect(view, "fixture-local", true);
    await expect
      .poll(() => view.evaluate('localStorage.getItem("gitplan.github-token")'))
      .toBe("fixture-local");
    expect(await view.evaluate("sessionStorage.length")).toBe(0);
    await load(view, new URL("/mock", url));
    await view.evaluate(
      'document.querySelector("button[value=saved]").click()',
    );
    await expect
      .poll(() => view.evaluate('document.querySelector("#project")?.value'))
      .toBe("project");
    expect(await view.evaluate("window.requests")).toEqual([
      {
        url: "https://api.github.com/graphql",
        redirect: "error",
        credentials: "omit",
      },
    ]);
    await view.evaluate(
      'document.querySelector(".header-actions button").click()',
    );
    expect(
      await view.evaluate("[sessionStorage.length, localStorage.length]"),
    ).toEqual([0, 0]);
  });
}, 15_000);

test("101 件の issue を読み込み、WBS、日付のバー、依存、今日を表示する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock", url));
    await connect(view, "fixture-token");
    await expect
      .poll(() => view.evaluate('document.querySelector("#project")?.value'))
      .toBe("project");
    await view.evaluate('document.querySelector("button.primary").click()');
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector(".plan-heading h2")?.textContent',
        ),
      )
      .toBe("Release plan");
    expect(
      await view.evaluate(
        'document.querySelector(".plan-heading p").textContent',
      ),
    ).toBe("101 tasks");
    expect(
      await view.evaluate('document.querySelectorAll(".wbs")[1]?.textContent'),
    ).toBe("1.1");
    expect(
      await view.evaluate(
        'document.querySelectorAll(".task-link")[1]?.textContent',
      ),
    ).toContain("octo/other#2");
    expect(
      await view.evaluate(
        'document.querySelectorAll(".task-row")[2].lastElementChild.textContent',
      ),
    ).toBe("—");
    expect(
      await view.evaluate('document.querySelectorAll(".task-bar").length'),
    ).toBeGreaterThan(0);
    expect(
      await view.evaluate(
        'Boolean(document.querySelector(".dependency")?.getAttribute("marker-end"))',
      ),
    ).toBe(true);
    expect(
      await view.evaluate('Boolean(document.querySelector(".today-line"))'),
    ).toBe(true);
    expect(
      await view.evaluate(
        'document.querySelector(".task-link").style.paddingInlineStart',
      ),
    ).toBe("0px");
    expect(
      await view.evaluate(
        'document.querySelectorAll(".task-link")[1].style.paddingInlineStart',
      ),
    ).toBe("13px");
    expect(
      await view.evaluate(`(() => {
      const row = document.querySelectorAll(".task-row")[2].getBoundingClientRect();
      return [...document.querySelectorAll(".task-bar")].some(bar => {
        const top = bar.getBoundingClientRect().top;
        return row.top <= top && top < row.bottom;
      });
    })()`),
    ).toBe(false);
    // Project list, field metadata, and two issue pages.
    expect(await view.evaluate("window.requests.length")).toBe(4);
  });
}, 15_000);

test("1,000 行でスクロールと表示単位の変更を 100 ミリ秒以内に描画する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?large", url));
    await connect(view, "fixture-token");
    await expect
      .poll(() => view.evaluate('document.querySelector("#project")?.value'))
      .toBe("project");
    await view.evaluate('document.querySelector("button.primary").click()');
    await expect
      .poll(() =>
        view.evaluate(
          'performance.getEntriesByName("gitplan:open-project").length',
        ),
      )
      .toBe(1);
    expect(
      await view.evaluate(
        'document.querySelector(".plan-heading p").textContent',
      ),
    ).toBe("1,000 tasks");
    const results = (await view.evaluate(`(async () => {
      const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const scroll = document.querySelector(".plan-scroll");
      const buttons = [...document.querySelectorAll(".segmented button")];
      const elapsed = { scroll: [], scale: [] };
      for (let i = 0; i < 40; i++) {
        const start = performance.now();
        scroll.scrollTop = i * (scroll.scrollHeight - scroll.clientHeight) / 39;
        await paint();
        elapsed.scroll.push(performance.now() - start);
      }
      const last = document.querySelector(".task-row:last-child").getAttribute("aria-rowindex");
      for (let i = 0; i < 15; i++) {
        const button = buttons[i % buttons.length];
        const start = performance.now();
        button.click();
        await paint();
        if (button.getAttribute("aria-pressed") !== "true") throw new Error("Scale did not change");
        elapsed.scale.push(performance.now() - start);
      }
      return {
        last,
        viewport: [innerWidth, innerHeight],
        chrome: navigator.userAgent.match(/(?:Headless)?Chrome\\/([\\d.]+)/)?.[1],
        maxScroll: Math.max(...elapsed.scroll),
        maxScale: Math.max(...elapsed.scale),
        medScroll: elapsed.scroll.sort((a,b) => a-b).slice(19, 21).reduce((a,b) => (a+b)/2),
        medScale: elapsed.scale.sort((a,b) => a-b)[7],
      };
    })()`)) as {
      last: string;
      viewport: number[];
      chrome: string;
      maxScroll: number;
      maxScale: number;
      medScroll: number;
      medScale: number;
    };
    console.log("1,000 行の描画 (ms)", results);
    expect(results.last).toBe("1001");
    expect(results.maxScroll).toBeLessThanOrEqual(100);
    expect(results.maxScale).toBeLessThanOrEqual(100);
  });
}, 15_000);

test("PLN-2: 了承後に設定を保存し、応答が失われたあとも重複せずに再試行できる", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?setup", url));
    const click = (label: string) =>
      view.evaluate(`Array.from(document.querySelectorAll("button"))
        .find(button => button.textContent.trim() === ${JSON.stringify(label)})?.click()`);
    const openPlan = async (token: string) => {
      await connect(view, token);
      await expect
        .poll(() => view.evaluate('document.querySelector("h2")?.textContent'))
        .toBe("Select a project");
      await click("Open project");
      await expect
        .poll(() => view.evaluate('document.querySelector("h2")?.textContent'))
        .toBe("Release plan");
    };
    await openPlan("writer");
    expect(
      await view.evaluate('document.querySelector(".draft-help")?.textContent'),
    ).toContain("Convert to issue");
    await click("Set up plan");
    await view.evaluate(`(() => {
      const input = document.querySelector("#setup-repository");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "octo/plan");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      const start = document.querySelector("#setup-start");
      start.value = "Delivery Begins";
      start.dispatchEvent(new Event("change", { bubbles: true }));
      const finish = document.querySelector("#setup-finish");
      finish.value = "";
      finish.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await click("Preview changes");
    await expect
      .poll(() =>
        view.evaluate('document.querySelector(".setup-preview")?.textContent'),
      )
      .toContain("Approve and save to GitHub");
    const preview = await view.evaluate(
      'document.querySelector(".setup-preview").textContent',
    );
    expect(preview).toContain("Planned Start · Delivery Begins");
    expect(preview).toContain("octo/plan/.gitplan/project/plan.json");
    expect(preview).toContain("Scheduling Mode");
    expect(await view.evaluate("window.setupWrites")).toEqual([]);

    await click("Approve and save to GitHub");
    await expect
      .poll(() =>
        view.evaluate('document.querySelector("[role=alert]")?.textContent'),
      )
      .toContain("Planned Finish");
    expect(await view.evaluate("window.setupWrites")).toEqual([
      "file",
      "Planned Finish",
    ]);

    await click("Retry saving");
    await expect
      .poll(() =>
        view.evaluate('document.querySelector("[role=status]")?.textContent'),
      )
      .toBe("Plan setup was saved.");
    const writes = [
      "file",
      "Planned Finish",
      "GitPlan Dependency Type and Lag",
      "Duration (workdays)",
      "Progress (%)",
      "Scheduling Mode",
      "GitPlan Schedule Constraints",
      "Deadline",
      "Actual Finish",
      "readme",
    ];
    expect(await view.evaluate("window.setupWrites")).toEqual(writes);

    await click("Remove token and disconnect");
    await openPlan("reader");
    expect(
      await view.evaluate(
        'document.querySelector(".plan-heading")?.textContent',
      ),
    ).toContain("Shared settings · octo/plan");
    expect(await view.evaluate("window.lastDateFields")).toEqual({
      start: "Delivery Begins",
      finish: "Planned Finish",
    });
    expect(await view.evaluate("window.setupWrites")).toEqual(writes);
  });
}, 15_000);

async function clickButton(view: Bun.WebView, label: string) {
  const find = `[...document.querySelectorAll("button")].find(button => !button.disabled && button.textContent.trim() === ${JSON.stringify(label)})`;
  await expect
    .poll(() => view.evaluate(`Boolean(${find})`), { timeout: 3000 })
    .toBe(true);
  await view.evaluate(`(${find}).click()`);
}

async function openWbs(view: Bun.WebView, url: URL) {
  await load(view, new URL("/mock?wbs", url));
  await connect(view, "fixture-wbs");
  await clickButton(view, "Open project");
  await clickButton(view, "Edit WBS");
}

async function taskKey(
  view: Bun.WebView,
  id: string,
  key: string,
  altKey = false,
) {
  await view.evaluate(`(() => {
    const button = document.querySelector('[data-wbs-task="${id}"]');
    button.focus();
    button.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, altKey: ${altKey}, bubbles: true, cancelable: true }));
  })()`);
}

async function enterName(view: Bun.WebView, title: string) {
  await expect
    .poll(() => view.evaluate('Boolean(document.querySelector("#wbs-entry"))'))
    .toBe(true);
  await view.evaluate(`(() => {
    const input = document.querySelector("#wbs-entry");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(title)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await clickButton(view, "Done");
}

test("WBS-1、WBS-4、SYN-2: 表の編集と履歴を復元し、確認後に子タスクごと計画から外す", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await taskKey(view, "a", "F2");
    await enterName(view, "Prepare release");
    await taskKey(view, "b", "Tab");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=b]").closest("tr").querySelector(".wbs").textContent',
        ),
      )
      .toBe("1.1");
    await clickButton(view, "Undo");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=b]").closest("tr").querySelector(".wbs").textContent',
        ),
      )
      .toBe("2");
    await clickButton(view, "Redo");
    await expect
      .poll(() =>
        view.evaluate(`new Promise(resolve => {
      const request = indexedDB.open("gitplan", 1);
      request.onsuccess = () => {
        const db = request.result;
        const get = db.transaction("wbs").objectStore("wbs").get('["test-account","project"]');
        get.onsuccess = () => { db.close(); resolve(get.result?.tasks.find(task => task.id === "b").parent); };
      };
    })`),
      )
      .toBe("a");
    await openWbs(view, url);
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=a]").textContent',
        ),
      )
      .toBe("Prepare release");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=b]").closest("tr").querySelector(".wbs").textContent',
        ),
      )
      .toBe("1.1");
    await clickButton(view, "Prepare release");
    await clickButton(view, "Remove from project");
    await expect
      .poll(() => view.evaluate("document.body.textContent"))
      .toContain("and 1 child tasks");
    await view.evaluate(
      '[...document.querySelectorAll("button")].filter(button => button.textContent.trim() === "Remove from project").at(-1).click()',
    );
    await clickButton(view, "Review changes");
    expect(await view.evaluate("window.wbsWrites")).toEqual([]);
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("window.wbsWrites"), { timeout: 5000 })
      .toEqual(["remove:item-a", "remove:item-b"]);
  });
}, 20_000);

test("SYN-1、SYN-3: 反映直前に競合を検出し、作成済みか分かるまで再送を保留する", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await taskKey(view, "a", "F2");
    await enterName(view, "Local name");
    await taskKey(view, "c", "Enter");
    await enterName(view, "New task");
    await clickButton(view, "Review changes");
    await view.evaluate('window.changeTitle("Remote name")');
    await clickButton(view, "Apply to GitHub");
    await clickButton(view, "Keep GitHub’s value · Remote name");
    expect(await view.evaluate("window.wbsWrites")).toEqual([]);
    await clickButton(view, "Review changes");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("document.body.textContent"))
      .toContain("Issue creation could not be confirmed");
    await clickButton(view, "Retry applying changes");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("document.body.textContent"))
      .toContain("Issue creation could not be confirmed");
    expect(await view.evaluate("window.wbsWrites")).toEqual([
      "create:New task",
    ]);
    await view.evaluate("window.issueSearchVisible = true");
    await clickButton(view, "Retry applying changes");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("window.wbsWrites"), { timeout: 5000 })
      .toEqual(["create:New task", "add:new"]);
    await expect
      .poll(() => view.evaluate("document.body.textContent"))
      .toContain("No pending changes");
  });
}, 20_000);

test("SYN-1、SYN-3: フォーカスと定期更新で読み込み、利用上限の後は残りの順序を反映する", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await view.evaluate(
      '(() => { window.changeTitle("Focus update"); window.dispatchEvent(new Event("focus")); })()',
    );
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=a]").textContent',
        ),
      )
      .toBe("Focus update");
    await view.evaluate(
      '(() => { window.changeTitle("Scheduled update"); window.refreshWbs(); })()',
    );
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=a]").textContent',
        ),
      )
      .toBe("Scheduled update");
    await taskKey(view, "b", "Tab");
    await taskKey(view, "c", "ArrowUp", true);
    await clickButton(view, "Review changes");
    await view.evaluate("window.limitOrder = true");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("document.body.textContent"), { timeout: 5000 })
      .toContain("GitHub API limit");
    expect(await view.evaluate("window.wbsWrites")).toEqual(["link:a:b"]);
    expect(await view.evaluate("document.body.textContent")).toContain(
      "1 pending changes",
    );
    await clickButton(view, "Retry applying changes");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("window.wbsWrites"), { timeout: 5000 })
      .toEqual(["link:a:b", "order:c"]);
    await expect
      .poll(() => view.evaluate("document.body.textContent"))
      .toContain("No pending changes");
    await view.evaluate('window.dispatchEvent(new Event("focus"))');
    await expect
      .poll(() =>
        view.evaluate(
          '[...document.querySelectorAll("[data-wbs-task]")].map(button => button.dataset.wbsTask)',
        ),
      )
      .toEqual(["c", "a", "b"]);
  });
}, 20_000);

async function setInput(view: Bun.WebView, selector: string, value: string) {
  await view.evaluate(`(() => {
    const input = document.querySelector(${JSON.stringify(selector)});
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.blur();
  })()`);
}

async function setCalendar(view: Bun.WebView) {
  await clickButton(view, "Work calendar");
  await setInput(view, '.schedule-editor input[type="date"]', "2027-01-08");
  await view.evaluate(`(() => {
    const select = document.querySelector(".schedule-editor select[name=holidayYear]");
    select.value = "2027";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await clickButton(view, "Add Japanese holidays");
  await clickButton(view, "Preview schedule");
}

test("CAL-1、SCH-1、DEP-1、DEP-2: 稼働日とラグを表に反映し、確認して GitHub に保存する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule", url));
    await connect(view, "fixture-schedule");
    await clickButton(view, "Open project");
    await setCalendar(view);
    expect(await view.evaluate("window.scheduleWrites")).toEqual([]);
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-task=c].milestone") !== null',
        ),
      )
      .toBe(true);
    await clickButton(view, "Save calendar to GitHub");
    await expect
      .poll(() =>
        view.evaluate(
          "window.scheduleWrites[0]?.[1].calendar.holidays.includes('2027-01-11')",
        ),
      )
      .toBe(true);

    await clickButton(view, "Edit WBS");
    await setInput(view, 'input[aria-label="Review · Predecessors"]', "1FS+1d");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=b]").closest("tr").cells[2].textContent',
        ),
      )
      .toBe("2027-01-13");

    await setInput(
      view,
      'input[aria-label="Preparation · Predecessors"]',
      "2FS",
    );
    await expect
      .poll(() =>
        view.evaluate('document.querySelector("[role=alert]")?.textContent'),
      )
      .toContain("Preparation → Review → Preparation");
    expect(
      await view.evaluate(
        "document.querySelector('input[aria-label=\"Preparation · Predecessors\"]').value",
      ),
    ).toBe("");
    expect(await view.evaluate("window.scheduleWrites.length")).toBe(1);

    await clickButton(view, "Review changes");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("window.scheduleWrites.slice(1)"), {
        timeout: 10_000,
      })
      .toEqual([
        ["blockedBy", "b", "a"],
        ["dependencyText", "b", { text: "#1 FS+1" }],
        ["start", "b", { date: "2027-01-13" }],
        ["finish", "b", { date: "2027-01-13" }],
        ["start", "c", { date: "2027-01-08" }],
        ["finish", "c", { date: "2027-01-08" }],
      ]);

    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector(".wbs-toolbar [role=status]")?.textContent',
        ),
      )
      .toBe("No pending changes.");
    await view.evaluate(`(() => {
      window.changeSchedule("b", { start: { date: "2027-01-15" }, finish: { date: "2027-01-15" } });
      window.refreshWbs();
    })()`);
    await expect
      .poll(() =>
        view.evaluate('document.querySelector("#wbs-conflicts")?.textContent'),
      )
      .toContain("conflict");
    await clickButton(view, "Fix to GitHub dates");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=b]").closest("tr").cells[2].textContent',
        ),
      )
      .toBe("2027-01-15");
  });
}, 20_000);

async function elementCenter(
  view: Bun.WebView,
  selector: string,
): Promise<{ x: number; y: number }> {
  return view.evaluate(`(() => {
    const bounds = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  })()`);
}

async function dragChart(
  view: Bun.WebView,
  source: { x: number; y: number },
  target: { x: number; y: number },
) {
  await view.cdp("Input.dispatchMouseEvent", {
    type: "mousePressed",
    button: "left",
    buttons: 1,
    clickCount: 1,
    ...source,
  });
  await view.cdp("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    buttons: 1,
    ...target,
  });
  await view.cdp("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    button: "left",
    buttons: 0,
    clickCount: 1,
    ...target,
  });
}

test("GNT-1: バーの移動、期間変更、依存のドラッグが表に反映される", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&gantt", url));
    await connect(view, "fixture-schedule");
    await clickButton(view, "Open project");
    await clickButton(view, "Edit WBS");
    const bar = '[data-task="b"][data-gesture="move"]';
    const readFinish = () =>
      view.evaluate(
        'document.querySelector("[data-wbs-task=b]").closest("tr").cells[3].textContent',
      );
    await view.scrollTo(bar);
    const source = await elementCenter(view, bar);
    await dragChart(view, source, { x: source.x + 60, y: source.y });
    await expect.poll(readFinish).toBe("2027-01-12");
    expect(await view.evaluate("document.body.textContent")).toContain(
      "This task cannot start before 2027-01-12.",
    );

    const resize = await elementCenter(
      view,
      '[data-task="b"][data-gesture="resize"]',
    );
    await dragChart(view, resize, { x: resize.x + 30, y: resize.y });
    await expect.poll(readFinish).toBe("2027-01-14");

    const link = await elementCenter(
      view,
      '[data-task="b"][data-gesture="link"]',
    );
    const milestone = await elementCenter(view, '[data-task="c"].milestone');
    await dragChart(view, link, milestone);
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('input[aria-label=\"Publish · Predecessors\"]').value",
        ),
      )
      .toBe("2FS");
    expect(
      await view.evaluate(
        'document.querySelector("[data-wbs-task=c]").closest("tr").cells[2].textContent',
      ),
    ).toBe("2027-01-15");
    expect(await view.evaluate("window.scheduleWrites")).toEqual([]);
  });
});

test("TRK-1〜3、EDT-3: 仮の終了日から詳細へ移動し、実績と担当者を確認して反映する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&tracking", url));
    await connect(view, "fixture-tracking");
    await clickButton(view, "Open project");
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('.schedule-issues summary')?.textContent",
        ),
      )
      .toBe("Schedule issues (1)");
    await view.evaluate(
      "document.querySelector('.schedule-issues summary').click()",
    );
    await clickButton(view, "Review");
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('.task-details h3')?.textContent",
        ),
      )
      .toBe("Review");
    await setInput(view, '.schedule-issues input[name="b"]', "2027-01-12");
    await clickButton(view, "Confirm provisional finish dates");

    await view.evaluate(
      `document.querySelector('button[aria-label="Task details · Preparation"]').click()`,
    );
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('.issue-description')?.textContent",
        ),
      )
      .toBe("Details <em>as text</em>");
    expect(
      await view.evaluate(
        "Boolean(document.querySelector('.issue-description em'))",
      ),
    ).toBe(false);
    await setInput(view, ".task-details input[placeholder]", "dev");
    await clickButton(view, "Update assignees");
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('.task-details dl')?.textContent",
        ),
      )
      .toContain("@dev");
    await setInput(view, ".task-details input[type=number]", "45");
    await clickButton(view, "Update progress");
    await setInput(view, ".task-details input[type=date]", "2027-01-12");
    await clickButton(view, "Complete task");
    expect(await view.evaluate("window.scheduleWrites")).toEqual([]);
    await clickButton(view, "Review changes");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("window.scheduleWrites"), { timeout: 15_000 })
      .toEqual([
        ["assignees", "a", ["user"]],
        ["progress", "a", { number: 45 }],
        ["actualFinish", "a", { date: "2027-01-12" }],
        ["closeIssue", "a"],
        ["actualFinish", "b", { date: "2027-01-12" }],
        ["start", "c", { date: "2027-01-13" }],
        ["finish", "c", { date: "2027-01-13" }],
      ]);
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('.wbs-toolbar [role=status]')?.textContent ?? ''",
        ),
      )
      .toBe("");
    await clickButton(view, "Reopen task");
    await clickButton(view, "Review changes");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("window.scheduleWrites.slice(-2)"), {
        timeout: 10_000,
      })
      .toEqual([
        ["reopenIssue", "a"],
        ["clear", "a", "actualFinish"],
      ]);
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('.wbs-toolbar [role=status]')?.textContent ?? ''",
        ),
      )
      .toBe("");
    await view.evaluate("window.cancelPublish()");
    await expect
      .poll(() =>
        view.evaluate("document.querySelector('.cancelled-task')?.textContent"),
      )
      .toContain("Cancelled");
    expect(
      await view.evaluate(
        "Boolean(document.querySelector('[data-task=c].task-bar'))",
      ),
    ).toBe(false);
  });
}, 30_000);

test("SCH-3、SCH-5、CPM-1、EDT-3: 逆算と最遅配置を選び、休日の固定日と依存の矛盾を確認する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule", url));
    await connect(view, "fixture-reverse");
    await clickButton(view, "Open project");
    await clickButton(view, "Work calendar");
    const select = (name: string, value: string) =>
      view.evaluate(`(() => {
      const select = document.querySelector('select[name="${name}"]');
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await select("scheduleDirection", "from-finish");
    await setInput(view, '.schedule-editor input[type="date"]', "2027-01-17");
    await clickButton(view, "Preview schedule");
    await clickButton(view, "Save calendar to GitHub");
    await expect
      .poll(() => view.evaluate("window.scheduleWrites[0]?.[1].anchor"))
      .toEqual({
        direction: "from-finish",
        date: "2027-01-17",
      });
    await clickButton(view, "Edit WBS");
    await view.evaluate("document.querySelector('[data-wbs-task=c]').click()");
    await select("schedulingMode", "alap");
    await clickButton(view, "Update schedule");
    const startOf = (id: string) =>
      view.evaluate(
        `document.querySelector('[data-wbs-task=${id}]').closest('tr').cells[2].textContent`,
      );
    await expect.poll(() => startOf("c")).toBe("2027-01-15");

    await view.evaluate("document.querySelector('[data-wbs-task=b]').click()");
    await select("fixedDate", "fixedStart");
    await setInput(
      view,
      '.task-schedule-editor input[type="date"]',
      "2027-01-09",
    );
    await clickButton(view, "Update schedule");
    await setInput(view, 'input[aria-label="Review · Predecessors"]', "1FS");
    await expect.poll(() => startOf("b")).toBe("2027-01-09");
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('.schedule-issues')?.textContent",
        ),
      )
      .toContain("Dependency on Preparation requires 1 more workdays.");
    await expect
      .poll(() =>
        view.evaluate(
          "Boolean(document.querySelector('[data-task=a].critical-bar'))",
        ),
      )
      .toBe(true);
  });
});
