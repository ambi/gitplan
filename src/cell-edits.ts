import { dayNumber } from "./dates";
import {
  type Bar,
  type DragBlock,
  dragBlock,
  type DragConfig,
  type DragReason,
  previewDrag,
} from "./gantt-drag";
import { manualDates } from "./manual-dates";
import type { Task } from "./plan";
import { taskMode } from "./schedule";

export type DateField = "start" | "finish";
export type DateBlock = DragBlock | "noAnchor";

const fixedKeys = { start: "fixedStart", finish: "fixedFinish" } as const;

/** Tells why a date in the table cannot be changed. */
export function dateBlock(
  task: Task,
  field: DateField,
  { summary, placed }: { summary: boolean; placed: boolean },
): DateBlock | undefined {
  const block = dragBlock(task, summary);
  if (taskMode(task) === "manual")
    return block === "summary" || block === "closed" ? block : undefined;
  if (block === "fixed" && task[fixedKeys[field]]) return undefined;
  return block ?? (placed ? undefined : "noAnchor");
}

/**
 * Turns a date typed in the table into an edit. Automatic tasks follow the
 * same rules as dragging their bars.
 */
export function dateEdit({
  tasks,
  config,
  bars,
  id,
  field,
  date,
}: {
  tasks: ReadonlyMap<string, Task>;
  config: DragConfig;
  bars: ReadonlyMap<string, Bar>;
  id: string;
  field: DateField;
  /** Empty to clear the date, which only manual tasks allow. */
  date: string;
}):
  | { patch: Partial<Task>; reasons: DragReason[] }
  | { problem: "date" | "range" } {
  const task = tasks.get(id);
  if (!task) return { problem: "date" };
  if (taskMode(task) === "manual") {
    const value = date || undefined;
    const patch = manualDates(
      task,
      field === "start" ? { start: value } : { finish: value },
      config.calendar,
    );
    return patch ? { patch, reasons: [] } : { problem: "range" };
  }
  if (!date) return { problem: "date" };
  if (task[fixedKeys[field]])
    return { patch: { [fixedKeys[field]]: date }, reasons: [] };
  const bar = bars.get(id);
  if (!bar) return { problem: "date" };
  const day = dayNumber(date);
  if (field === "finish" && day < bar.start) return { problem: "range" };
  const result = previewDrag({
    tasks,
    config,
    bars,
    id,
    kind: field === "start" ? "move" : "resize",
    delta: day - bar[field],
  });
  return result
    ? { patch: result.patch, reasons: result.reasons }
    : { problem: "date" };
}

/** Reads a progress percentage. Starting a task records when it started. */
export function progressEdit(
  task: Task,
  start: string | undefined,
  text: string,
): Partial<Task> | undefined {
  const progress = Number(text);
  if (text === "" || !(progress >= 0 && progress <= 100)) return undefined;
  if (progress < 1) return { progress };
  return {
    progress,
    start:
      (task.progress ?? 0) >= 1 ? (task.start ?? start) : (start ?? task.start),
  };
}
