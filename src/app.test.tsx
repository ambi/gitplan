import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "./app";

test("GitPlan の見出しを表示する", async () => {
  const window = new Window();
  try {
    window.document.body.innerHTML = renderToStaticMarkup(<App />);
    expect(window.document.querySelector("main h1")?.textContent).toBe(
      "GitPlan",
    );
  } finally {
    await window.happyDOM.close();
  }
});
