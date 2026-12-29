export async function withChrome<Result>(
  run: (view: Bun.WebView) => Promise<Result>,
): Promise<Result> {
  using view = new Bun.WebView({
    width: 1440,
    height: 900,
    backend: { type: "chrome", url: false },
  });
  return await run(view);
}
