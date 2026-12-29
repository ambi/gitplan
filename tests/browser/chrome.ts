export async function withChrome<Result>(
  run: (view: Bun.WebView) => Promise<Result>,
): Promise<Result> {
  using view = new Bun.WebView({ backend: { type: "chrome", url: false } });
  return await run(view);
}
