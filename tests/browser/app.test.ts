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
  const setupScenario = new URL(location.href).searchParams.has("setup");
  const settingsPath = ".gitplan/project/plan.json";
  let setupReadme = "Existing team notes";
  let settingsFile = null;
  let loseFieldResponse = true;
  const fields = [
    { name: "Start date", dataType: "DATE" },
    { name: "Target date", dataType: "DATE" },
    { name: "Delivery Begins", dataType: "DATE" },
  ];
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
