import type { Task } from "./plan";

export type RowState =
  "cancelled" | "completed" | "late" | "problem" | "active";

/** The state that a row shows with its color. Rows not started have none. */
export function rowState(
  task: Task,
  {
    progress,
    problem,
    today,
  }: { progress: number; problem: boolean; today: string },
): RowState | undefined {
  if (task.status === "cancelled") return "cancelled";
  if (
    task.status !== "completed" &&
    progress < 100 &&
    task.finish &&
    task.finish < today
  )
    return "late";
  if (problem) return "problem";
  if (task.status === "completed") return "completed";
  return progress > 0 ? "active" : undefined;
}
