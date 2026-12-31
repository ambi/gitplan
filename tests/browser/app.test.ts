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
  const scenario = new URL(location.href).searchParams;
  const editableCount = Number(scenario.get("editableCount") || 0);
  const project = {
    id: editableCount ? "project-" + editableCount : "project",
    title: "Release plan",
    number: 7,
  };
  const count = new URL(location.href).searchParams.has("large") ? 1000 : 101;
  const endPage = { hasNextPage: false, endCursor: null };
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
  window.loseFieldWrite = false;
  if (wbsScenario) {
    const schedule = window.setInterval;
    window.setInterval = (callback, ms, ...args) => {
      if (ms === 60000) window.refreshWbs = callback;
      return schedule(callback, ms, ...args);
    };
  }
  const freshItems = Promise.withResolvers();
  window.releaseProjectItems = freshItems.resolve;
  window.cacheChecks = [];
  if (scenario.has("changedTitle")) issues[0].title = "Updated on GitHub";
  window.changeTitle = title => { issues[0].title = title; };
  const repo = { nameWithOwner: "octo/plan" };
  const node = issue => ({ __typename: "Issue", ...issue, repository: repo, parent: issue.parent ? { id: issue.parent } : null,
    blockedBy: { nodes: (issue.predecessors || []).map(id => ({ id, number: issues.find(issue => issue.id === id).number, repository: repo })) } });
  const response = data => Response.json({ data });
  function validateCommitBranch(branch) {
    if (branch.repositoryNameWithOwner !== "octo/plan" || branch.branchName !== "main" || "refName" in branch) {
      return Response.json({ errors: [{
        message: "Variable $input of type CreateCommitOnBranchInput! was provided invalid value for branch (either id or repositoryNameWithOwner,branchName must be passed)",
      }] });
    }
  }
  const settingsPath = ".gitplan/" + project.id + "/plan.json";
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
  if (editableCount) {
    for (let index = 3; index < editableCount; index++) {
      const id = "extra-" + index;
      issues.push({
        id,
        number: index + 1,
        title: "Task " + (index + 1),
        schedule: { mode: { name: "asap" }, duration: { number: 1 } },
        predecessors: [index === 3 ? "b" : "extra-" + (index - 1)],
      });
      membership.push(id);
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
      const viewerId = scenario.has("otherViewer") ? "other-account" : "test-account";
      const otherProject = { id: "other-project", title: "Another plan", number: 8 };
      const nodes = scenario.has("emptyList") ? []
        : scenario.has("lostProject") ? [otherProject]
        : scenario.has("twoProjects") ? [project, otherProject] : [project];
      const projectsV2 = { nodes, pageInfo: endPage };
      window.projectOwner = variables.login || "";
      return response(variables.login
        ? { viewer: { id: viewerId }, organization: { id: "org-" + variables.login, projectsV2 } }
        : { viewer: { id: viewerId, projectsV2 } });
    }
    if (query.includes("ProjectItems(") && scenario.has("slowPlan")) await freshItems.promise;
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
      if (query.includes("CachedIssueAccess(")) {
        window.cacheChecks.push(variables.ids);
        return response({
          viewer: { id: "test-account" },
          nodes: variables.ids.map(id => scenario.has("revokedIssue") && id === "a" ? null : { id }),
        });
      }
      if (query.includes("ProjectItems(")) {
        const from = Number(variables.after || 0);
        const to = Math.min(from + 100, membership.length);
        return response({ node: { items: {
          nodes: membership.slice(from, to).map(id => {
            const issue = issues.find(issue => issue.id === id);
            return { type: "ISSUE", id: "item-" + id, content: node(issue), ...issue.schedule };
          }),
          pageInfo: { hasNextPage: to < membership.length, endCursor: String(to) },
        } } });
      }
      if (scheduleScenario && query.includes("SavePlanSettings(")) {
        const { branch, expectedHeadOid, fileChanges } = variables.input;
        const branchError = validateCommitBranch(branch);
        if (branchError) return branchError;
        if (expectedHeadOid !== "head" || fileChanges.additions[0].path !== settingsPath)
          throw new Error("Unexpected calendar commit target");
        await window.calendarGate;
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
          if (window.loseFieldWrite) {
            window.loseFieldWrite = false;
            throw new TypeError("The field was saved but the response was lost");
          }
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
        const branchError = validateCommitBranch(branch);
        if (branchError) return branchError;
        if (settingsFile || expectedHeadOid !== "original" ||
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
      .poll(() =>
        view.evaluate(
          'document.querySelector("input[name=project]:checked")?.value',
        ),
      )
      .toBe("project");
    expect(
      await view.evaluate(
        "[sessionStorage.getItem('gitplan.github-token'), localStorage.length]",
      ),
    ).toEqual(["fixture-session", 0]);
    await view.evaluate(
      'document.querySelector(".connection-menu summary").click()',
    );
    await clickButton(view, "Disconnect from GitHub");
    expect(
      await view.evaluate("[sessionStorage.length, localStorage.length]"),
    ).toEqual([0, 0]);
    await connect(view, "fixture-local", true);
    await expect
      .poll(() => view.evaluate('localStorage.getItem("gitplan.github-token")'))
      .toBe("fixture-local");
    expect(await view.evaluate("sessionStorage.length")).toBe(0);
    await load(view, new URL("/mock", url));
    // 保存済みの旧形式には接続情報のキーがない。
    await view.evaluate('localStorage.removeItem("gitplan.project-resume")');
    await clickButton(view, "Resume saved connection");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("input[name=project]:checked")?.value',
        ),
      )
      .toBe("project");
    expect(await view.evaluate("window.requests")).toEqual([
      {
        url: "https://api.github.com/graphql",
        redirect: "error",
        credentials: "omit",
      },
    ]);
    await view.evaluate(
      'document.querySelector(".connection-menu summary").click()',
    );
    await clickButton(view, "Disconnect from GitHub");
    expect(
      await view.evaluate("[sessionStorage.length, localStorage.length]"),
    ).toEqual([0, 0]);
  });
}, 15_000);

test("PLN-1: 前回の Project は保存済みの接続で再開し、取得先やアカウントを照合する", async () => {
  await withApp(async (view, url) => {
    for (const owner of ["", "example-org"]) {
      await load(view, new URL("/mock", url));
      await setInput(view, "#organization", owner);
      await connect(view, "fixture-token", true);
      await clickButton(view, "Open project");
      await expect
        .poll(() =>
          view.evaluate('document.querySelector("#plan-title")?.textContent'),
        )
        .toBe("Release plan");

      await load(view, new URL("/mock?slowPlan", url));
      expect(await view.evaluate("window.requests")).toEqual([]);
      await clickButton(view, "Resume saved connection");
      await expect
        .poll(() =>
          view.evaluate(
            'document.querySelector(".setup-card h2")?.textContent',
          ),
        )
        .toBe("Loading project…");
      expect(
        await view.evaluate('document.querySelector(".project-list")'),
      ).toBeNull();
      await view.evaluate("window.releaseProjectItems()");
      await expect
        .poll(() =>
          view.evaluate('document.querySelector("#plan-title")?.textContent'),
        )
        .toBe("Release plan");
      expect(await view.evaluate("window.projectOwner")).toBe(owner);
    }

    for (const [scenario, candidate] of [
      ["otherViewer", "Release plan"],
      ["lostProject", "Another plan"],
    ]) {
      await load(view, new URL(`/mock?${scenario}`, url));
      await clickButton(view, "Resume saved connection");
      await expect
        .poll(() =>
          view.evaluate('document.querySelector(".project-list")?.textContent'),
        )
        .toContain(candidate);
      expect(
        await view.evaluate('document.querySelector("#plan-title")'),
      ).toBeNull();
      expect(await view.evaluate("window.requests.length")).toBe(1);
    }

    await load(view, new URL("/mock", url));
    await view.evaluate(
      'localStorage.setItem("gitplan.github-token", "fixture-invalid")',
    );
    await clickButton(view, "Resume saved connection");
    await expect
      .poll(() =>
        view.evaluate('document.querySelector("[role=alert]")?.textContent'),
      )
      .toContain("invalid or expired");
    await connect(view, "fixture-replacement");
    await expect
      .poll(() =>
        view.evaluate('document.querySelector(".project-list")?.textContent'),
      )
      .toContain("Release plan");
  });
}, 15_000);

test("PLN-1、UX-3: 狭い画面でも一覧からキーボードで選び、ヘッダーから切り替える", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?twoProjects", url));
    await view.cdp("Emulation.setDeviceMetricsOverride", {
      width: 320,
      height: 760,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await connect(view, "fixture-token");
    await expect
      .poll(() =>
        view.evaluate('document.querySelector(".project-list")?.textContent'),
      )
      .toContain("Another plan#8");
    expect(
      await view.evaluate(
        'document.querySelector(".project-list").textContent',
      ),
    ).toContain("Release plan#7");
    await view.evaluate(
      'document.querySelector("input[name=project]:checked").focus()',
    );
    for (const [key, code, windowsVirtualKeyCode] of [
      ["ArrowDown", "ArrowDown", 40],
      ["Tab", "Tab", 9],
      [" ", "Space", 32],
    ] as const) {
      await view.cdp("Input.dispatchKeyEvent", {
        type: "keyDown",
        key,
        code,
        windowsVirtualKeyCode,
      });
      await view.cdp("Input.dispatchKeyEvent", {
        type: "keyUp",
        key,
        code,
        windowsVirtualKeyCode,
      });
      if (key === "ArrowDown") {
        expect(
          await view.evaluate(
            'document.querySelector("input[name=project]:checked")?.value',
          ),
        ).toBe("other-project");
      }
      if (key === "Tab") {
        expect(await view.evaluate("document.activeElement.textContent")).toBe(
          "Open project",
        );
      }
    }
    await expect
      .poll(() =>
        view.evaluate('document.querySelector("#plan-title")?.textContent'),
      )
      .toBe("Another plan");

    for (const [language, name] of [
      ["ja", "Project 一覧"],
      ["en", "Projects"],
    ]) {
      await view.evaluate(`(() => {
        const select = document.querySelector(".language");
        select.value = ${JSON.stringify(language)};
        select.dispatchEvent(new Event("change", { bubbles: true }));
      })()`);
      expect(
        await view.evaluate(`(() => {
        const header = document.querySelector(".app-header");
        const select = header.querySelector("select");
        const style = getComputedStyle(select);
        return [header.scrollWidth <= innerWidth, style.appearance, style.paddingInlineEnd];
      })()`),
      ).toEqual([true, "none", "32px"]);
      await clickButton(view, name);
      await expect
        .poll(() =>
          view.evaluate('document.querySelector(".project-list") !== null'),
        )
        .toBe(true);
      if (language === "ja") await clickButton(view, "Project を開く");
    }

    await load(view, new URL("/mock?emptyList", url));
    await connect(view, "fixture-token");
    await expect
      .poll(() => view.evaluate("document.body.textContent"))
      .toContain("No projects available.");
    expect(
      await view.evaluate('document.querySelector("[role=alert]")'),
    ).toBeNull();
  });
}, 15_000);

test("UX-3: ヘッダーのパレットを閉じ、開く直前のフォーカスに戻る", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock", url));
    await connect(view, "fixture-token");
    await clickButton(view, "Open project");
    const trigger = '.app-header button[aria-label="Command palette"]';
    const isOpen = () =>
      view.evaluate(
        'Boolean(document.querySelector(".command-palette[open]"))',
      );

    for (const dismiss of ["button", "backdrop", "escape"]) {
      await expect
        .poll(() =>
          view.evaluate(`Boolean(document.querySelector('${trigger}'))`),
        )
        .toBe(true);
      await view.evaluate(`document.querySelector('${trigger}').focus()`);
      if (dismiss === "escape") {
        await view.cdp("Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "k",
          code: "KeyK",
          windowsVirtualKeyCode: 75,
          modifiers: 2,
        });
        await view.cdp("Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "k",
          code: "KeyK",
          windowsVirtualKeyCode: 75,
          modifiers: 2,
        });
      } else {
        await view.evaluate(`document.querySelector('${trigger}').click()`);
      }
      await expect.poll(isOpen).toBe(true);
      if (dismiss === "button") {
        await clickButton(view, "Close");
      } else if (dismiss === "backdrop") {
        await view.cdp("Input.dispatchMouseEvent", {
          type: "mousePressed",
          x: 5,
          y: 5,
          button: "left",
          clickCount: 1,
        });
        await view.cdp("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          x: 5,
          y: 5,
          button: "left",
          clickCount: 1,
        });
      } else {
        await view.cdp("Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27,
        });
        await view.cdp("Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27,
        });
      }
      await expect.poll(isOpen).toBe(false);
      expect(
        await view.evaluate(`document.activeElement.matches('${trigger}')`),
      ).toBe(true);
    }
  });
}, 15_000);

test("101 件の issue を読み込み、WBS、日付のバー、依存、今日を表示する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock", url));
    await connect(view, "fixture-token");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("input[name=project]:checked")?.value',
        ),
      )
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
      .poll(() =>
        view.evaluate(
          'document.querySelector("input[name=project]:checked")?.value',
        ),
      )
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

    await view.evaluate(
      'document.querySelector(".connection-menu summary").click()',
    );
    await clickButton(view, "Disconnect from GitHub");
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
  const find = `[...document.querySelectorAll("button")].find(button => !button.disabled && [...button.childNodes].filter(node => node.nodeName !== "KBD").map(node => node.textContent).join("").trim() === ${JSON.stringify(label)})`;
  await expect
    .poll(() => view.evaluate(`Boolean(${find})`), { timeout: 3000 })
    .toBe(true);
  await view.evaluate(`(${find}).click()`);
}

async function openWbs(view: Bun.WebView, url: URL) {
  await load(view, new URL("/mock?wbs", url));
  await connect(view, "fixture-wbs");
  await clickButton(view, "Open project");
  await waitForRows(view);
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

async function waitForRows(view: Bun.WebView) {
  await expect
    .poll(
      () => view.evaluate("Boolean(document.querySelector('[data-wbs-task]'))"),
      { timeout: 3000 },
    )
    .toBe(true);
}

async function enterName(view: Bun.WebView, title: string) {
  await expect
    .poll(() =>
      view.evaluate('Boolean(document.querySelector(".task-name-input"))'),
    )
    .toBe(true);
  await view.evaluate(`(() => {
    const input = document.querySelector(".task-name-input");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(title)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  })()`);
}

async function openDetails(view: Bun.WebView, title: string) {
  await view.evaluate(
    `document.querySelector('button[aria-label="Row actions · ${title}"]').click()`,
  );
  await clickButton(view, "Task details");
}

// Bun.WebView.press does not support function keys.
async function pressF2(view: Bun.WebView) {
  const key = { key: "F2", code: "F2", windowsVirtualKeyCode: 113 };
  await view.cdp("Input.dispatchKeyEvent", { type: "keyDown", ...key });
  await view.cdp("Input.dispatchKeyEvent", { type: "keyUp", ...key });
}

const focusRow = (view: Bun.WebView, id: string) =>
  view.evaluate(`document.querySelector('[data-wbs-task="${id}"]').focus()`);

const focusedRow = (view: Bun.WebView) =>
  view.evaluate("document.activeElement?.dataset?.wbsTask ?? null");

const outline = (view: Bun.WebView) =>
  view.evaluate<string[]>(
    `[...document.querySelectorAll(".task-row")]
      .sort((a, b) => a.ariaRowIndex - b.ariaRowIndex)
      .map(row => row.querySelector(".wbs").textContent + " " +
        (row.querySelector(".task-name-input") ? "[input]" : row.querySelector("[data-wbs-task] span").textContent))`,
  );

test("WBS-1、UX-1: 行の中で続けて追加し、改名を取り消すと元の名前に戻る", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await focusRow(view, "a");
    await view.press("Enter");
    await expect
      .poll(() => outline(view))
      .toEqual(["1 Preparation", "2 [input]", "3 Review", "4 Publish"]);
    await view.type("Draft notes");
    await view.press("Enter");
    await expect
      .poll(() => outline(view))
      .toEqual([
        "1 Preparation",
        "2 Draft notes",
        "3 [input]",
        "4 Review",
        "5 Publish",
      ]);
    await view.type("Check links");
    await view.press("Enter");
    await view.press("Enter");
    const added = [
      "1 Preparation",
      "2 Draft notes",
      "3 Check links",
      "4 Review",
      "5 Publish",
    ];
    await expect.poll(() => outline(view)).toEqual(added);
    await expect
      .poll(() => view.evaluate("document.activeElement.textContent"))
      .toContain("Check links");

    await view.press("Enter", { modifiers: ["Control"] });
    await view.type(" again");
    await view.press("Escape");
    await expect.poll(() => outline(view)).toEqual(added);
    await pressF2(view);
    await view.press("End");
    await view.type(" again");
    await view.press("Enter");
    await expect
      .poll(() => outline(view))
      .toEqual(added.with(2, "3 Check links again"));

    // 入力中の Tab は名前を確定し、階層を変えない。
    await pressF2(view);
    await view.press("End");
    await view.type("!");
    await view.press("Tab");
    await expect
      .poll(() => outline(view))
      .toEqual(added.with(2, "3 Check links again!"));

    // 日本語入力の変換を確定する Enter では、名前を確定しない。
    await focusRow(view, "b");
    await pressF2(view);
    await expect
      .poll(() => view.evaluate("document.activeElement.className"))
      .toBe("task-name-input");
    await view.evaluate(
      `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true }))`,
    );
    expect(await outline(view)).toContain("4 [input]");
  });
}, 20_000);

test("WBS-1、UX-1、UX-3: 続けて並べ替えて階層を変え、Esc の後の Tab で表を出る", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await focusRow(view, "c");
    await view.press("ArrowUp", { modifiers: ["Alt"] });
    await view.press("ArrowUp", { modifiers: ["Alt"] });
    await expect
      .poll(() => outline(view))
      .toEqual(["1 Publish", "2 Preparation", "3 Review"]);
    await view.press("ArrowDown", { modifiers: ["Alt"] });
    await view.press("ArrowDown", { modifiers: ["Alt"] });
    await expect
      .poll(() => outline(view))
      .toEqual(["1 Preparation", "2 Review", "3 Publish"]);
    expect(await focusedRow(view)).toBe("c");
    await view.press("Tab");
    await expect
      .poll(() => outline(view))
      .toEqual(["1 Preparation", "2 Review", "2.1 Publish"]);
    // これ以上深くできないときも、行から移動せずに理由を示す。
    await view.press("Tab");
    expect(await focusedRow(view)).toBe("c");
    expect(
      await view.evaluate("document.querySelector('.table-hint').textContent"),
    ).toContain("cannot move to that level");
    await view.press("Tab", { modifiers: ["Shift"] });
    await expect
      .poll(() => outline(view))
      .toEqual(["1 Preparation", "2 Review", "3 Publish"]);

    const inTable = "Boolean(document.activeElement.closest('.table-pane'))";
    await view.press("Escape");
    await view.press("Tab", { modifiers: ["Shift"] });
    expect(await view.evaluate(inTable)).toBe(false);
    await focusRow(view, "c");
    await view.press("Escape");
    await view.press("Tab");
    expect(await view.evaluate(inTable)).toBe(false);
    expect(await outline(view)).toEqual([
      "1 Preparation",
      "2 Review",
      "3 Publish",
    ]);
  });
}, 20_000);

test("WBS-4、SYN-2: キー操作で二件を続けて外し、複数選択でまとめて外して元に戻す", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await focusRow(view, "a");
    await view.press("Delete");
    await expect.poll(() => focusedRow(view)).toBe("b");
    expect(
      await view.evaluate("document.querySelector('.table-hint').textContent"),
    ).toContain("The GitHub issue and its parent stay as they are");
    await view.press("Backspace");
    await expect.poll(() => outline(view)).toEqual(["1 Publish"]);
    await expect.poll(() => focusedRow(view)).toBe("c");
    await clickButton(view, "Undo");
    await clickButton(view, "Undo");
    const all = ["1 Preparation", "2 Review", "3 Publish"];
    await expect.poll(() => outline(view)).toEqual(all);

    await focusRow(view, "c");
    await view.press("Tab");
    await focusRow(view, "a");
    await view.press("ArrowDown", { modifiers: ["Shift"] });
    await view.press("Delete");
    await expect
      .poll(() =>
        view.evaluate("document.querySelector('.remove-dialog')?.textContent"),
      )
      .toContain("2 selected tasks and 1 child tasks");
    await view.press("Escape");
    await expect.poll(() => focusedRow(view)).toBe("b");
    expect(await outline(view)).toHaveLength(3);
    await view.press("Delete");
    await clickButton(view, "Remove from project");
    await expect.poll(() => outline(view)).toEqual([]);
    await clickButton(view, "Undo");
    await expect.poll(() => outline(view)).toHaveLength(3);
    expect(await view.evaluate("window.wbsWrites")).toEqual([]);
  });
}, 20_000);

test("WBS-1、EDT-1: マウスで行を選び、メニューから編集し、表の外でも対象が分かる", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&gantt", url));
    await connect(view, "fixture-schedule");
    await clickButton(view, "Open project");
    await waitForRows(view);
    const cell = (id: string) =>
      elementCenter(view, `tr:has([data-wbs-task="${id}"]) .wbs`);
    const mouse = async (
      id: string,
      button: "left" | "right" = "left",
      modifiers = 0,
    ) => {
      const point = await cell(id);
      for (const type of ["mousePressed", "mouseReleased"])
        await view.cdp("Input.dispatchMouseEvent", {
          type,
          button,
          modifiers,
          clickCount: 1,
          ...point,
        });
    };
    const bar = () =>
      view.evaluate("document.querySelector('.table-actions').textContent");
    await mouse("b");
    await expect.poll(() => focusedRow(view)).toBe("b");
    await view.cdp("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...(await cell("a")),
    });
    const styles = await view.evaluate<string[]>(
      `["a", "b", "c"].map(id => {
        const style = getComputedStyle(document.querySelector('[data-wbs-task="' + id + '"]').closest("tr"));
        return style.backgroundColor + style.boxShadow;
      })`,
    );
    expect(new Set(styles).size).toBe(3);

    await mouse("b", "right");
    await clickButton(view, "Make subtask");
    await expect
      .poll(() => outline(view))
      .toEqual(["1 Preparation", "1.1 Review", "2 Publish"]);
    await mouse("b", "right");
    await clickButton(view, "Move up one level");
    await expect
      .poll(() => outline(view))
      .toEqual(["1 Preparation", "2 Review", "3 Publish"]);

    for (const order of [
      ["1 Preparation", "2 Publish", "3 Review"],
      ["1 Publish", "2 Preparation", "3 Review"],
    ]) {
      await mouse("c", "right");
      await clickButton(view, "Reorder up");
      await expect.poll(() => outline(view)).toEqual(order);
    }
    await view.click('[data-wbs-task="b"]', { clickCount: 2 });
    await view.type("Final review");
    await view.press("Enter");
    await mouse("a");
    await view.click(".table-actions button");
    await view.type("Clicked task");
    // 表の外をクリックしても、入力した名前を確定する。
    await view.click("#plan-title");
    await expect
      .poll(() => outline(view))
      .toEqual([
        "1 Publish",
        "2 Preparation",
        "3 Clicked task",
        "4 Final review",
      ]);
    for (let count = 0; count < 4; count++) await clickButton(view, "Undo");
    await expect
      .poll(() => outline(view))
      .toEqual(["1 Preparation", "2 Review", "3 Publish"]);
    await mouse("b");

    await view.evaluate(
      "document.querySelector('.table-help summary').focus()",
    );
    expect(await bar()).toContain("“Review” selected");
    expect(
      await view.evaluate("document.querySelectorAll('.selected-task').length"),
    ).toBe(1);
    await view.press("Enter");
    await expect
      .poll(() =>
        view.evaluate(
          "document.querySelector('.table-help dl').checkVisibility()",
        ),
      )
      .toBe(true);

    // 8 は CDP の Shift、4 は Meta を表す。
    await mouse("a", "left", 8);
    await expect.poll(bar).toContain("2 selected");
    expect(await bar()).toContain("only automatic, unfinished tasks");
    await mouse("a", "left", 4);
    await mouse("c", "left", 4);
    await expect.poll(bar).toContain("2 selected");
    expect(await bar()).not.toContain("only automatic, unfinished tasks");
  });
}, 20_000);

test("SYN-3: 追加したタスクが issue になっても、選択と次の追加位置を保つ", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await view.evaluate(`(() => {
      const mode = document.querySelector('select:has(option[value=automatic])');
      mode.value = "automatic";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await focusRow(view, "a");
    await view.press("Enter");
    await view.type("New task");
    await view.press("Enter");
    await view.type("Second");
    await expect
      .poll(() => view.evaluate("document.body.textContent"), {
        timeout: 8000,
      })
      .toContain("Issue creation could not be confirmed");
    await view.evaluate("window.issueSearchVisible = true");
    await clickButton(view, "Retry applying changes");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("window.wbsWrites"), { timeout: 8000 })
      .toContain("add:new");
    await expect
      .poll(() => view.evaluate("document.body.textContent"), {
        timeout: 8000,
      })
      .toContain("No pending changes");
    expect(
      await view.evaluate(
        "document.querySelector('.table-actions').textContent",
      ),
    ).toContain("“New task” selected");
    await view.evaluate("document.querySelector('.task-name-input').focus()");
    await view.press("Enter");
    await view.press("Escape");
    await expect
      .poll(() => outline(view))
      .toEqual([
        "1 Preparation",
        "2 New task",
        "3 Second",
        "4 Review",
        "5 Publish",
      ]);
  });
}, 30_000);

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
      const request = indexedDB.open("gitplan");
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
    await taskKey(view, "a", "Delete");
    await expect
      .poll(() => view.evaluate("document.body.textContent"))
      .toContain("and 1 child tasks");
    expect(await view.evaluate("document.body.textContent")).toContain(
      "Not applied to GitHub yet",
    );
    await clickButton(view, "Remove from project");
    await clickButton(view, "Review and apply");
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
    await clickButton(view, "Review and apply");
    await view.evaluate('window.changeTitle("Remote name")');
    await clickButton(view, "Apply to GitHub");
    await clickButton(view, "Keep GitHub’s value · Remote name");
    expect(await view.evaluate("window.wbsWrites")).toEqual([]);
    await clickButton(view, "Review and apply");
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

test("EDT-1、UX-3: キーボードで複数選択し、パレットからコピーして貼り付ける", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await view.evaluate(`(() => {
      const task = document.querySelector("[data-wbs-task=a]");
      task.focus();
      task.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", shiftKey: true, bubbles: true}));
      task.dispatchEvent(new KeyboardEvent("keydown", {key: "k", ctrlKey: true, bubbles: true}));
    })()`);
    await clickButton(view, "Copy selected tasks");
    await view.evaluate(
      `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", {key: "k", ctrlKey: true, bubbles: true}))`,
    );
    await clickButton(view, "Paste tasks");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector(".table-pane").getAttribute("aria-rowcount")',
        ),
      )
      .toBe("6");
    await clickButton(view, "Undo");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector(".table-pane").getAttribute("aria-rowcount")',
        ),
      )
      .toBe("4");
  });
}, 15_000);

test("UX-4: 模擬 Project を開き、500 タスクと 1,000 タスクの日程を編集できる", async () => {
  await withApp(async (view, url) => {
    for (const count of [500, 1000]) {
      await load(
        view,
        new URL(`/mock?schedule&gantt&editableCount=${count}`, url),
      );
      await connect(view, "fixture-schedule");
      await clickButton(view, "Open project");
      await waitForRows(view);
      expect(
        await view.evaluate(
          'document.querySelector(".table-pane").getAttribute("aria-rowcount")',
        ),
      ).toBe(String(count + 1));
      await openDetails(view, "Review");
      const times: number[] = [];
      for (const duration of ["2", "3", "4", "5", "6"]) {
        await setInput(
          view,
          '.task-schedule-editor input[type="number"]',
          duration,
        );
        const elapsed = await view.evaluate<number>(`new Promise(resolve => {
          const start = performance.now();
          document.querySelector(".task-schedule-editor").requestSubmit();
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
        })`);
        times.push(elapsed);
        await expect
          .poll(() =>
            view.evaluate(
              'document.querySelector(`[data-wbs-task="b"]`).closest("tr").querySelector(`[data-column="finish"]`).textContent',
            ),
          )
          .toBe(
            {
              "2": "2027-01-12",
              "3": "2027-01-13",
              "4": "2027-01-14",
              "5": "2027-01-15",
              "6": "2027-01-18",
            }[duration],
          );
      }
      console.info("期間の確定から再計算と描画の後まで", {
        count,
        times,
        maximum: Math.max(...times),
      });
      if (count === 500) expect(Math.max(...times)).toBeLessThanOrEqual(100);
    }
  });
}, 20_000);

test("EDT-1: 選択した自動タスクの期間を一括変更し、まとめて取り消す", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&gantt", url));
    await connect(view, "fixture-schedule");
    await clickButton(view, "Open project");
    await waitForRows(view);
    await view.evaluate(`(() => {
      const task = document.querySelector("[data-wbs-task=b]");
      task.focus();
      task.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", shiftKey: true, bubbles: true}));
    })()`);
    await clickButton(view, "Change duration for selected tasks");
    await setInput(view, 'input[name="duration"]', "3");
    await clickButton(view, "Apply to selected tasks");
    const finishes = () =>
      view.evaluate(`["a", "b", "c"].map(id =>
        document.querySelector('[data-wbs-task="' + id + '"]').closest("tr")
          .querySelector('[data-column="finish"]').textContent)`);
    await expect
      .poll(finishes)
      .toEqual(["2027-01-08", "2027-01-13", "2027-01-13"]);
    await clickButton(view, "Undo");
    await expect
      .poll(finishes)
      .toEqual(["2027-01-08", "2027-01-08", "2027-01-08"]);
  });
}, 15_000);

test("EXP-1: 表とガントチャートを印刷用に描画し、SVG を保存できる", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&gantt", url));
    await connect(view, "fixture-schedule");
    await clickButton(view, "Open project");
    await view.evaluate(`(() => { window.print = () => {
      window.printedPlan = document.querySelector(".plan-print").textContent;
    }; })()`);
    const openExport = async () => {
      const summary = "details.plan-export-menu > summary";
      await expect
        .poll(() =>
          view.evaluate(
            `Boolean(document.querySelector(${JSON.stringify(summary)}))`,
          ),
        )
        .toBe(true);
      await view.evaluate(
        `document.querySelector(${JSON.stringify(summary)}).click()`,
      );
      expect(
        await view.evaluate('document.querySelector(".plan-export-menu").open'),
      ).toBe(true);
    };
    const openPalette = async () => {
      await view.evaluate(
        "document.querySelector('[aria-label=\"Command palette\"]').click()",
      );
      await expect
        .poll(() =>
          view.evaluate(
            'Boolean(document.querySelector(".command-palette[open]"))',
          ),
        )
        .toBe(true);
    };
    await openExport();
    await clickButton(view, "Print / PDF");
    await expect
      .poll(() => view.evaluate("window.printedPlan"))
      .toContain("Preparation");
    const pdf = (await view.cdp("Page.printToPDF", {
      printBackground: true,
    })) as { data: string };
    expect(atob(pdf.data).startsWith("%PDF-")).toBe(true);
    await view.evaluate('window.dispatchEvent(new Event("afterprint"))');
    await openPalette();
    await view.evaluate("window.printedPlan = undefined");
    await view.evaluate(
      '[...document.querySelectorAll(".command-palette button")].find(button => button.textContent === "Print / PDF").click()',
    );
    await expect
      .poll(() => view.evaluate("window.printedPlan"))
      .toContain("Preparation");
    await view.evaluate('window.dispatchEvent(new Event("afterprint"))');
    await view.evaluate(`(() => {
      URL.createObjectURL = (blob) => {
        window.exportedPlan = blob.text();
        return "blob:fixture";
      };
      HTMLAnchorElement.prototype.click = function () {
        window.exportedFilename = this.download;
      };
    })()`);
    await openExport();
    await clickButton(view, "Download SVG");
    expect(await view.evaluate("window.exportedFilename")).toBe(
      "Release plan.svg",
    );
    const svg = await view.evaluate<string>("window.exportedPlan");
    expect(svg).toContain("Publish");
    expect(svg).toContain('fill="#137b68"');
    expect(
      await view.evaluate('document.querySelector(".plan-export-menu").open'),
    ).toBe(false);
    await openPalette();
    await view.evaluate("window.exportedFilename = undefined");
    await view.evaluate(
      '[...document.querySelectorAll(".command-palette button")].find(button => button.textContent === "Download SVG").click()',
    );
    await expect
      .poll(() => view.evaluate("window.exportedFilename"))
      .toBe("Release plan.svg");
  });
}, 15_000);

test("EDT-2: 表示列をドラッグとキー操作で並べ替え、リセット後の列を再訪しても復元する", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    const reopen = async () => {
      await clickButton(view, "Projects");
      await clickButton(view, "Open project");
      await clickButton(view, "Table columns");
    };
    await clickButton(view, "Table columns");
    const columns = () =>
      view.evaluate<string[]>(
        '[...document.querySelectorAll(".table-header th")].map(th => th.textContent)',
      );
    const defaults = [
      "WBS",
      "Tasks",
      "Planned Start",
      "Planned Finish",
      "Slack",
      "%",
      "Predecessors",
    ];
    const handle =
      '.column-settings [data-column="finish"] .column-drag-handle';
    await expect
      .poll(() => view.evaluate(`Boolean(document.querySelector('${handle}'))`))
      .toBe(true);
    const source = await elementCenter(view, handle);
    const target = await elementCenter(
      view,
      '.column-settings [data-column="wbs"]',
    );
    const point = { x: target.x, y: target.y - 5 };
    await view.cdp("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      buttons: 1,
      clickCount: 1,
      ...source,
    });
    // Without the button, Chrome can drop the pointer capture and end the drag.
    await view.cdp("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      button: "left",
      buttons: 1,
      x: source.x,
      y: source.y - 12,
    });
    await view.cdp("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      button: "left",
      buttons: 1,
      ...point,
    });
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector(\'.column-settings [data-column="wbs"]\')?.getAttribute("data-drop-side")',
        ),
      )
      .toBe("before");
    expect(await columns()).toEqual(defaults);
    await view.cdp("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...point,
    });
    await expect
      .poll(columns)
      .toEqual([
        "Planned Finish",
        "WBS",
        "Tasks",
        "Planned Start",
        "Slack",
        "%",
        "Predecessors",
      ]);
    await view.evaluate(
      "document.querySelector('[aria-label=\"Move Planned Finish down\"]').focus()",
    );
    const focusedColumnMove = () =>
      view.evaluate('document.activeElement.getAttribute("aria-label")');
    expect(await focusedColumnMove()).toBe("Move Planned Finish down");
    for (const position of [1, 2]) {
      for (const type of ["keyDown", "keyUp"]) {
        await view.cdp("Input.dispatchKeyEvent", {
          type,
          key: " ",
          code: "Space",
          windowsVirtualKeyCode: 32,
        });
      }
      await expect
        .poll(async () => (await columns()).indexOf("Planned Finish"))
        .toBe(position);
      expect(await focusedColumnMove()).toBe("Move Planned Finish down");
    }
    await view.evaluate(
      "document.querySelector('.column-settings [data-column=\"wbs\"] input').click()",
    );
    await expect
      .poll(columns)
      .toEqual([
        "Tasks",
        "Planned Finish",
        "Planned Start",
        "Slack",
        "%",
        "Predecessors",
      ]);
    await reopen();
    await expect
      .poll(columns)
      .toEqual([
        "Tasks",
        "Planned Finish",
        "Planned Start",
        "Slack",
        "%",
        "Predecessors",
      ]);
    await clickButton(view, "Reset to defaults");
    await expect.poll(columns).toEqual(defaults);
    await reopen();
    await expect.poll(columns).toEqual(defaults);
  });
}, 20_000);

test("UX-5: 閲覧権限を確認したキャッシュを先に表示し、最新の計画に切り替える", async () => {
  await withApp(async (view, url) => {
    const fixtureUrl = "/mock?schedule&gantt&editableCount=500";
    await load(view, new URL(fixtureUrl, url));
    await view.evaluate(`new Promise((resolve, reject) => {
      const request = indexedDB.open("gitplan", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("wbs").put({ applyMode: "manual" }, "migration-check");
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.close();
        resolve(null);
      };
    })`);
    await connect(view, "fixture-wbs");
    await clickButton(view, "Open project");
    await waitForRows(view);
    await expect
      .poll(() =>
        view.evaluate(`new Promise(resolve => {
      const database = indexedDB.open("gitplan");
      database.onsuccess = () => {
        const store = database.result.transaction("plans").objectStore("plans");
        const request = store.get('["test-account","project-500"]');
        request.onsuccess = () => {
          resolve(request.result?.tasks.get("a")?.title);
          database.result.close();
        };
      };
    })`),
      )
      .toBe("Preparation");

    const previousDraft = await view.evaluate(`new Promise(resolve => {
      const request = indexedDB.open("gitplan");
      request.onsuccess = () => {
        const database = request.result;
        const read = database.transaction("wbs").objectStore("wbs").get("migration-check");
        read.onsuccess = () => {
          database.close();
          resolve(read.result);
        };
      };
    })`);
    expect(previousDraft).toEqual({ applyMode: "manual" });

    await load(view, new URL(`${fixtureUrl}&slowPlan&changedTitle`, url));
    await connect(view, "fixture-wbs");
    await clickButton(view, "Open project");
    await expect
      .poll(() => view.evaluate("document.body.textContent"))
      .toContain("Showing the previous plan");
    expect(await view.evaluate("document.body.textContent")).toContain(
      "Preparation",
    );
    expect(
      await view.evaluate(
        "document.querySelectorAll('[data-wbs-task]').length",
      ),
    ).toBe(0);
    const checked: string[][] = await view.evaluate("window.cacheChecks");
    expect(checked.map((batch) => batch.length)).toEqual([
      100, 100, 100, 100, 100,
    ]);
    expect(checked[0].slice(0, 3)).toEqual(["a", "b", "c"]);
    const cachedDuration = () =>
      view.evaluate<number>(
        'performance.getEntriesByName("gitplan:cached-project")[0]?.duration',
      );
    await expect.poll(cachedDuration).toBeLessThanOrEqual(1000);
    console.info(
      "500 タスクのキャッシュを表示するまで (ms)",
      await cachedDuration(),
    );
    await view.evaluate("window.releaseProjectItems()");
    await waitForRows(view);
    expect(await view.evaluate("document.body.textContent")).toContain(
      "Updated on GitHub",
    );

    await load(view, new URL(`${fixtureUrl}&slowPlan&revokedIssue`, url));
    await connect(view, "fixture-wbs");
    await clickButton(view, "Open project");
    await expect
      .poll(() => view.evaluate("window.cacheChecks.flat().length"))
      .toBe(500);
    expect(await view.evaluate("document.body.textContent")).not.toContain(
      "Updated on GitHub",
    );
    expect(await view.evaluate("document.body.textContent")).toContain(
      "Loading project",
    );
    await view.evaluate("window.releaseProjectItems()");
    await waitForRows(view);
  });
}, 20_000);

test("SYN-3: 反映方式を復元し、最後の編集を自動反映してから取り消す", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await expect
      .poll(() =>
        view.evaluate(
          `document.querySelector('select:has(option[value=automatic])')?.value`,
        ),
      )
      .toBe("manual");
    await view.evaluate(`(() => {
      const mode = document.querySelector('select:has(option[value=automatic])');
      mode.value = "automatic";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await taskKey(view, "a", "F2");
    await enterName(view, "First edit");
    await Bun.sleep(1100);
    await taskKey(view, "a", "F2");
    await enterName(view, "Last edit");
    await Bun.sleep(1100);
    expect(await view.evaluate("window.wbsWrites")).toEqual([]);
    await expect
      .poll(() => view.evaluate("window.wbsWrites"), { timeout: 5000 })
      .toEqual(["rename:a"]);
    await clickButton(view, "Undo");
    await expect
      .poll(() => view.evaluate("window.wbsWrites"), { timeout: 5000 })
      .toEqual(["rename:a", "rename:a"]);
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=a]").textContent',
        ),
      )
      .toBe("First edit");
    await openWbs(view, url);
    await expect
      .poll(() =>
        view.evaluate(
          `document.querySelector('select:has(option[value=automatic])')?.value`,
        ),
      )
      .toBe("automatic");
  });
}, 20_000);

test("SYN-3: 自動反映で競合した名前を保留し、別のタスクの名前を反映する", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await view.evaluate(`(() => {
      const mode = document.querySelector("select:has(option[value=automatic])");
      mode.value = "automatic";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await taskKey(view, "a", "F2");
    await enterName(view, "Local preparation");
    await taskKey(view, "b", "F2");
    await enterName(view, "Local review");
    await view.evaluate('window.changeTitle("Remote preparation")');
    await expect
      .poll(() => view.evaluate("window.wbsWrites"), { timeout: 5000 })
      .toEqual(["rename:b"]);
    await clickButton(view, "Keep GitHub’s value · Remote preparation");
    await expect
      .poll(() =>
        view.evaluate(
          'document.querySelector("[data-wbs-task=a]").textContent',
        ),
      )
      .toBe("Remote preparation");
  });
}, 15_000);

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
    await view.evaluate('window.changeTitle("Scheduled update")');
    await expect
      .poll(() =>
        view.evaluate(`(() => {
          window.refreshWbs();
          return document.querySelector("[data-wbs-task=a]").textContent;
        })()`),
      )
      .toBe("Scheduled update");
    await taskKey(view, "b", "Tab");
    await taskKey(view, "c", "ArrowUp", true);
    await clickButton(view, "Review and apply");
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

const applyStatus = (view: Bun.WebView) =>
  view.evaluate(
    "document.querySelector('.wbs-toolbar [role=status]')?.textContent ?? ''",
  );

// Each row of the open dialog, with cells joined by " | ".
const dialogRows = (view: Bun.WebView) =>
  view.evaluate(
    `[...document.querySelectorAll(".apply-dialog tbody tr")].map(row => [...row.cells].map(cell => cell.textContent).join(" | "))`,
  );

const dialogText = (view: Bun.WebView) =>
  view.evaluate('document.querySelector(".apply-dialog")?.textContent ?? ""');

async function applyAutomatically(view: Bun.WebView) {
  await view.evaluate(`(() => {
    const mode = document.querySelector("select:has(option[value=automatic])");
    mode.value = "automatic";
    mode.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
}

test("SYN-4、SYN-5: タスクごとの変更前後を確認し、途中で止まった反映の残りを破棄する", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await taskKey(view, "b", "Tab");
    await taskKey(view, "c", "ArrowUp", true);
    await clickButton(view, "Review and apply");
    await expect
      .poll(() => dialogRows(view))
      .toEqual([
        "Review #2",
        "Parent | Top level | Preparation",
        "Top level",
        "Task order | Preparation → Review → Publish | Publish → Preparation",
      ]);
    expect(await dialogText(view)).toContain("“Release plan” #7");
    await view.evaluate("window.limitOrder = true");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => applyStatus(view), { timeout: 5000 })
      .toBe("Could not finish applying · 1 pending changes");

    await clickButton(view, "Retry applying changes");
    await clickButton(view, "Discard all pending changes…");
    await expect
      .poll(() => dialogText(view))
      .toContain("Changes already applied stay in GitHub");
    expect(await dialogRows(view)).toEqual([
      "Top level",
      "Task order | Preparation → Publish | Publish → Preparation",
    ]);
    await clickButton(view, "Discard all");
    await expect.poll(() => applyStatus(view)).toBe("No pending changes.");
    const applied = ["1 Preparation", "1.1 Review", "2 Publish"];
    expect(await outline(view)).toEqual(applied);
    expect(await view.evaluate("window.wbsWrites")).toEqual(["link:a:b"]);

    // The mock GitHub resets on reload, so read what this browser stored.
    expect(
      await view.evaluate(`new Promise(resolve => {
        const request = indexedDB.open("gitplan");
        request.onsuccess = () => {
          const db = request.result;
          const get = db.transaction("wbs").objectStore("wbs").get('["test-account","project"]');
          get.onsuccess = () => {
            db.close();
            const { tasks, past, future } = get.result;
            resolve([tasks.find(task => task.id === "b").parent, past.length, future.length]);
          };
        };
      })`),
    ).toEqual(["a", 0, 0]);
  });
}, 20_000);

test("SYN-5: 破棄した変更は、計画を開き直しても戻らない", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await taskKey(view, "a", "F2");
    await enterName(view, "Discarded name");
    await clickButton(view, "Review and apply");
    await clickButton(view, "Discard all pending changes…");
    await clickButton(view, "Discard all");
    await expect.poll(() => applyStatus(view)).toBe("No pending changes.");
    await openWbs(view, url);
    await expect.poll(() => applyStatus(view)).toBe("No pending changes.");
    expect(await outline(view)).toEqual([
      "1 Preparation",
      "2 Review",
      "3 Publish",
    ]);
  });
}, 20_000);

test("SYN-4: 確認中に GitHub の値が変わったら、書き込まずに確認し直す", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await taskKey(view, "a", "ArrowDown", true);
    await taskKey(view, "a", "Tab");
    await clickButton(view, "Review and apply");
    await view.evaluate('window.changeTitle("Remote name")');
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => dialogText(view))
      .toContain("Updates from GitHub altered these changes");
    expect(await dialogRows(view)).toContain("Remote name #1");
    expect(await view.evaluate("window.wbsWrites")).toEqual([]);
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => view.evaluate("window.wbsWrites"), { timeout: 5000 })
      .toContain("link:b:a");
  });
}, 20_000);

test("SYN-3、SYN-5: 自動反映の待機を示し、競合の一覧から破棄した変更は書き込まない", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await applyAutomatically(view);
    await taskKey(view, "a", "F2");
    await enterName(view, "Local name");
    await expect
      .poll(() => applyStatus(view))
      .toBe("Waiting to apply automatically · 1 pending changes");
    await view.evaluate('window.changeTitle("Remote name")');
    await expect
      .poll(() => applyStatus(view), { timeout: 6000 })
      .toBe("Waiting for you to resolve conflicts · 1 pending changes");
    await clickButton(view, "Discard all pending changes…");
    await expect
      .poll(() => dialogRows(view))
      .toEqual(["Local name #1", "Task name | Remote name | Local name"]);
    await clickButton(view, "Discard all");
    await expect.poll(() => applyStatus(view)).toBe("No pending changes.");
    await Bun.sleep(2500);
    expect(await view.evaluate("window.wbsWrites")).toEqual([]);
    expect(await outline(view)).toEqual([
      "1 Remote name",
      "2 Review",
      "3 Publish",
    ]);
  });
}, 25_000);

test("SYN-5: 作成できたか分からない Issue を示してから破棄する", async () => {
  await withApp(async (view, url) => {
    await openWbs(view, url);
    await taskKey(view, "c", "Enter");
    await enterName(view, "New task");
    await clickButton(view, "Review and apply");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => applyStatus(view), { timeout: 5000 })
      .toContain("Could not finish applying");
    await clickButton(view, "Retry applying changes");
    await clickButton(view, "Discard all pending changes…");
    await expect
      .poll(() => dialogText(view))
      .toContain("may remain in their repository: New task (octo/plan)");
    await clickButton(view, "Discard all");
    await expect.poll(() => applyStatus(view)).toBe("No pending changes.");
    expect(await outline(view)).toEqual([
      "1 Preparation",
      "2 Review",
      "3 Publish",
    ]);
  });
}, 20_000);

test("SYN-5: 応答を失った書き込みを確かめてから破棄し、自分の書き込みを競合にしない", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&gantt", url));
    await connect(view, "fixture-discard");
    await clickButton(view, "Open project");
    await waitForRows(view);
    await clickButton(view, "Review and apply");
    await view.evaluate("window.loseFieldWrite = true");
    await clickButton(view, "Apply to GitHub");
    await expect
      .poll(() => applyStatus(view), { timeout: 5000 })
      .toContain("Could not finish applying");
    expect(await view.evaluate("window.scheduleWrites")).toEqual([
      ["start", "b", { date: "2027-01-08" }],
    ]);
    await taskKey(view, "c", "F2");
    await enterName(view, "Local name");
    await clickButton(view, "Retry applying changes");
    await clickButton(view, "Discard all pending changes…");
    await expect
      .poll(() => dialogText(view))
      .toContain("calculated from the work calendar stay pending");
    await clickButton(view, "Discard all");
    await expect.poll(() => applyStatus(view)).toMatch(/^\d+ pending changes$/);
    expect(await outline(view)).toContain("3 Publish");
    expect(
      await view.evaluate('Boolean(document.querySelector("#wbs-conflicts"))'),
    ).toBe(false);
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

async function chooseDirection(
  view: Bun.WebView,
  direction: "from-start" | "from-finish",
) {
  await view.evaluate(
    `document.querySelector('input[name="scheduleDirection"][value="${direction}"]').click()`,
  );
}

async function setCalendar(view: Bun.WebView) {
  await clickButton(view, "Plan settings");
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
    await clickButton(view, "Save settings to GitHub");
    await expect
      .poll(() =>
        view.evaluate(
          "window.scheduleWrites[0]?.[1].calendar.holidays.includes('2027-01-11')",
        ),
      )
      .toBe(true);

    await waitForRows(view);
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

    await clickButton(view, "Review and apply");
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
    // Chrome activates the pointer capture only for moves that name the button.
    button: "left",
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
    await waitForRows(view);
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

async function pointer(
  view: Bun.WebView,
  type: "mousePressed" | "mouseMoved" | "mouseReleased",
  at: { x: number; y: number },
) {
  await view.cdp("Input.dispatchMouseEvent", {
    type,
    button: "left",
    buttons: type === "mouseReleased" ? 0 : 1,
    clickCount: type === "mouseMoved" ? 0 : 1,
    ...at,
  });
}

const chartTip = (view: Bun.WebView) =>
  view.evaluate('document.querySelector(".gantt-tip")?.textContent ?? ""');
const datesOf = (view: Bun.WebView, id: string) =>
  view.evaluate(`(() => {
    const { cells } = document.querySelector('[data-wbs-task="${id}"]').closest("tr");
    return [cells[2].textContent, cells[3].textContent];
  })()`);

test("GNT-1: ドラッグ中の候補がドロップ後と一致し、Esc で開始前に戻る", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&gantt", url));
    await connect(view, "fixture-schedule");
    await clickButton(view, "Open project");
    await waitForRows(view);
    const bar = '[data-task="b"][data-gesture="move"]';
    await view.scrollTo(bar);
    const source = await elementCenter(view, bar);
    const saturday = { x: source.x + 15, y: source.y };

    await pointer(view, "mousePressed", source);
    await pointer(view, "mouseMoved", saturday);
    await expect
      .poll(() => chartTip(view))
      .toContain("Start 2027-01-12, finish 2027-01-12");
    expect(await chartTip(view)).toContain("Adjusted to a working day.");
    const preview = await elementCenter(view, '[data-preview="b"]');
    expect(await datesOf(view, "b")).toEqual(["2027-01-08", "2027-01-08"]);

    // Leaving the chart keeps the drag, so it can still be cancelled.
    await pointer(view, "mouseMoved", { x: source.x + 60, y: 5 });
    await expect.poll(() => chartTip(view)).not.toContain("Adjusted");
    await view.press("Escape");
    await expect.poll(() => chartTip(view)).toBe("");
    await pointer(view, "mouseReleased", { x: source.x + 60, y: 5 });
    expect(await datesOf(view, "b")).toEqual(["2027-01-08", "2027-01-08"]);
    expect(
      await view.evaluate(
        '[...document.querySelectorAll("button")].find(({ textContent }) => textContent.startsWith("Undo")).disabled',
      ),
    ).toBe(true);

    await pointer(view, "mousePressed", source);
    await pointer(view, "mouseMoved", saturday);
    await pointer(view, "mouseReleased", saturday);
    await expect
      .poll(() => datesOf(view, "b"))
      .toEqual(["2027-01-12", "2027-01-12"]);
    expect((await elementCenter(view, bar)).x).toBeCloseTo(preview.x, 0);
  });
}, 15_000);

test("GNT-1、DEP-2: 接続中につなげる相手を示し、循環する相手には理由を示してつながない", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&gantt", url));
    await connect(view, "fixture-schedule");
    await clickButton(view, "Open project");
    await waitForRows(view);
    await setInput(view, 'input[aria-label="Review · Predecessors"]', "1");
    await expect
      .poll(() => datesOf(view, "b"))
      .toEqual(["2027-01-12", "2027-01-12"]);
    const handle = '[data-task="b"][data-gesture="link"]';
    await view.scrollTo(handle);
    expect(
      await view.evaluate(`document.querySelector('${handle}').textContent`),
    ).toContain("Drag to a successor");
    const link = await elementCenter(view, handle);
    const first = await elementCenter(view, '.task-bar[data-task="a"]');
    const last = await elementCenter(view, '.task-bar[data-task="c"]');
    const classOf = (id: string) =>
      view.evaluate(
        `document.querySelector('.task-bar[data-task="${id}"]').parentElement.getAttribute("class")`,
      );

    await pointer(view, "mousePressed", link);
    await pointer(view, "mouseMoved", first);
    await expect
      .poll(() => chartTip(view))
      .toContain("This would create a circular dependency.");
    expect(await classOf("a")).toContain("link-blocked");
    expect(await classOf("c")).toContain("link-target");
    await pointer(view, "mouseMoved", last);
    await expect
      .poll(() => chartTip(view))
      .toContain("Start “Publish” after “Review” finishes");
    expect(await chartTip(view)).toContain("Start 2027-01-13");
    await pointer(view, "mouseMoved", first);
    await pointer(view, "mouseReleased", first);
    await expect.poll(() => chartTip(view)).toBe("");
    expect(
      await view.evaluate(
        "document.querySelector('input[aria-label=\"Preparation · Predecessors\"]').value",
      ),
    ).toBe("");
    expect(await view.evaluate('document.querySelector("[role=alert]")')).toBe(
      null,
    );
  });
}, 15_000);

test("DEP-1、SCH-3、UX-3: キーボードで詳細を開き、言葉で依存を選んで日付を固定する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule&gantt", url));
    await connect(view, "fixture-schedule");
    await clickButton(view, "Open project");
    await waitForRows(view);
    const focused = () =>
      view.evaluate(
        "document.activeElement.name || document.activeElement.textContent",
      );
    const tabTo = async (name: string) => {
      for (let count = 0; count < 40; count++) {
        if ((await focused()) === name) return;
        await view.press("Tab");
      }
      throw new Error(`Could not reach ${name} with Tab`);
    };
    const column = 'input[aria-label="Review · Predecessors"]';
    const predecessors = () =>
      view.evaluate(`document.querySelector('${column}').value`);

    await view.evaluate('document.querySelector("[data-wbs-task=b]").focus()');
    for (const type of ["rawKeyDown", "keyUp"])
      await view.cdp("Input.dispatchKeyEvent", {
        type,
        key: "F10",
        code: "F10",
        windowsVirtualKeyCode: 121,
        modifiers: 8,
      });
    await view.press("Enter");
    await expect.poll(focused).toBe("Review");
    await tabTo("predecessor");
    for (const letter of "Prep") await view.press(letter);
    await view.press("Tab");
    await view.press("Enter");
    await expect.poll(predecessors).toBe("1FS");
    await expect.poll(focused).toBe("predecessor");
    expect(await datesOf(view, "b")).toEqual(["2027-01-12", "2027-01-12"]);

    const type = 'select[aria-label="1 Preparation · Dependency type"]';
    expect(
      await view.evaluate(
        `document.querySelector('${type}').selectedOptions[0].textContent`,
      ),
    ).toBe("Start after the predecessor finishes (FS)");
    await view.evaluate(`(() => {
      const select = document.querySelector('${type}');
      select.value = "SS";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await expect.poll(predecessors).toBe("1SS");
    await setInput(
      view,
      'input[aria-label="1 Preparation · Lag (workdays)"]',
      "2",
    );
    await expect.poll(predecessors).toBe("1SS+2d");
    expect(await datesOf(view, "b")).toEqual(["2027-01-13", "2027-01-13"]);

    await view.evaluate(`(() => {
      const select = document.querySelector('select[name="fixedDate"]');
      select.value = "fixedStart";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await setInput(
      view,
      '.task-schedule-editor input[type="date"]',
      "2027-01-15",
    );
    await tabTo("Update schedule");
    await view.press("Enter");
    await expect
      .poll(() => datesOf(view, "b"))
      .toEqual(["2027-01-15", "2027-01-15"]);
    await expect.poll(focused).toBe("Review");

    await view.scrollTo('.task-bar[data-task="b"]');
    const pressed = await elementCenter(view, '.task-bar[data-task="b"]');
    await pointer(view, "mousePressed", pressed);
    await expect
      .poll(() => chartTip(view))
      .toContain("This task has a fixed date.");
    await pointer(view, "mouseReleased", pressed);

    await clickButton(view, "Close details");
    await expect
      .poll(() => view.evaluate("document.activeElement.dataset.wbsTask"))
      .toBe("b");
    expect(
      await view.evaluate(`(() => {
        const input = document.querySelector('${column}').getBoundingClientRect();
        const row = document.querySelector('${column}').closest("tr").getBoundingClientRect();
        return input.top >= row.top && input.bottom <= row.bottom;
      })()`),
    ).toBe(true);
  });
}, 20_000);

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

    await openDetails(view, "Preparation");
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
    await clickButton(view, "Review and apply");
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
      .toBe("No pending changes.");
    await clickButton(view, "Reopen task");
    await clickButton(view, "Review and apply");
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
      .toBe("No pending changes.");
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

test("PLN-3、CAL-1: 設定の影響範囲と保存先を示し、保存中だけ待機カーソルにする", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule", url));
    await connect(view, "fixture-scope");
    await clickButton(view, "Open project");
    await waitForRows(view);

    await view.evaluate(
      'document.querySelector(".shared-settings summary").click()',
    );
    const shared = await view.evaluate(
      'document.querySelector(".shared-settings").innerText',
    );
    expect(shared).toContain("Shared settings · octo/plan");
    expect(shared).toContain("everyone who opens this project in GitPlan");
    const file =
      "https://github.com/octo/plan/blob/HEAD/.gitplan/project/plan.json";
    expect(
      await view.evaluate('document.querySelector(".shared-settings a").href'),
    ).toBe(file);

    const entry = `[...document.querySelectorAll("button")].find(button => button.textContent === "Plan settings")`;
    const entryState = () =>
      view.evaluate(`(() => {
        const button = ${entry};
        return {
          open: button.getAttribute("aria-expanded"),
          disabled: button.disabled,
          cursor: getComputedStyle(button).cursor,
        };
      })()`);
    await clickButton(view, "Plan settings");
    await expect
      .poll(entryState)
      .toEqual({ open: "true", disabled: false, cursor: "pointer" });
    const editor = () =>
      view.evaluate('document.querySelector(".schedule-editor").innerText');
    expect(await editor()).toContain("everyone who opens this project");
    expect(
      await view.evaluate('document.querySelector(".schedule-editor a").href'),
    ).toBe(file);
    // Save is unavailable until preview, but nothing is running.
    expect(
      await view.evaluate(`(() => {
        const save = [...document.querySelectorAll(".schedule-editor button")].find(button => button.textContent === "Save settings to GitHub");
        return [save.disabled, getComputedStyle(save).cursor];
      })()`),
    ).toEqual([true, "default"]);

    await setInput(view, '.schedule-editor input[type="date"]', "2027-01-08");
    await clickButton(view, "Preview schedule");
    await expect.poll(editor).toContain("Nothing has been saved to GitHub yet");
    expect(await view.evaluate("window.scheduleWrites")).toEqual([]);
    await view.evaluate(`(() => {
      const gate = Promise.withResolvers();
      window.calendarGate = gate.promise;
      window.releaseCalendar = gate.resolve;
    })()`);
    await clickButton(view, "Save settings to GitHub");
    await expect.poll(editor).toContain("Saving to GitHub…");
    await expect
      .poll(entryState)
      .toEqual({ open: "true", disabled: true, cursor: "wait" });
    await view.evaluate("window.releaseCalendar()");
    await expect
      .poll(entryState)
      .toEqual({ open: "false", disabled: false, cursor: "pointer" });
    expect(await view.evaluate(`document.activeElement === ${entry}`)).toBe(
      true,
    );

    // Closing without saving drops the preview and returns to the entry.
    await clickButton(view, "Plan settings");
    await chooseDirection(view, "from-finish");
    expect(
      await view.evaluate(
        "document.querySelector('.schedule-editor input[type=\"date\"]').value",
      ),
    ).toBe("");
    await clickButton(view, "Cancel");
    await expect
      .poll(() => view.evaluate(`document.activeElement === ${entry}`))
      .toBe(true);
    expect(await view.evaluate("window.scheduleWrites.length")).toBe(1);
  });
}, 20_000);

test("SCH-3、SCH-5、CPM-1、EDT-3: 逆算と最遅配置を選び、休日の固定日と依存の矛盾を確認する", async () => {
  await withApp(async (view, url) => {
    await load(view, new URL("/mock?schedule", url));
    await connect(view, "fixture-reverse");
    await clickButton(view, "Open project");
    await clickButton(view, "Plan settings");
    const select = (name: string, value: string) =>
      view.evaluate(`(() => {
      const select = document.querySelector('select[name="${name}"]');
      select.value = ${JSON.stringify(value)};
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await chooseDirection(view, "from-finish");
    await setInput(view, '.schedule-editor input[type="date"]', "2027-01-17");
    await clickButton(view, "Preview schedule");
    await clickButton(view, "Save settings to GitHub");
    await expect
      .poll(() => view.evaluate("window.scheduleWrites[0]?.[1].anchor"))
      .toEqual({
        direction: "from-finish",
        date: "2027-01-17",
      });
    await waitForRows(view);
    await openDetails(view, "Publish");
    await select("schedulingMode", "alap");
    await clickButton(view, "Update schedule");
    const startOf = (id: string) =>
      view.evaluate(
        `document.querySelector('[data-wbs-task=${id}]').closest('tr').cells[2].textContent`,
      );
    await expect.poll(() => startOf("c")).toBe("2027-01-15");

    await openDetails(view, "Review");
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
