import { expect, test } from "bun:test";
import { withChrome } from "./chrome";

test("ビルド済みのページを Chrome で開いて GitPlan を表示する", async () => {
  const routes = Object.fromEntries(
    [...new Bun.Glob("*").scanSync("dist")].map((file) => [
      file === "index.html" ? "/" : `/${file}`,
      () => new Response(Bun.file(`dist/${file}`)),
    ]),
  );
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, routes });

  try {
    await withChrome(async (view) => {
      await view.navigate(server.url.href);
      const policy = await view.evaluate(
        "document.querySelector('meta[http-equiv=\"Content-Security-Policy\"]')?.content",
      );
      expect(policy).toMatch(
        /(?:^|;\s*)connect-src https:\/\/api\.github\.com(?:;|$)/,
      );
      await expect
        .poll(() =>
          view.evaluate('document.querySelector("main h1")?.textContent'),
        )
        .toBe("GitPlan");
    });
  } finally {
    await server.stop(true);
  }
}, 15_000);
