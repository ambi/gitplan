import { createRoot } from "react-dom/client";
import { App } from "./app";

const root = document.getElementById("root");
if (root === null) {
  throw new Error("GitPlan の表示先がありません。");
}

createRoot(root).render(<App />);
