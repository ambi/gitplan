import type { TaskRow } from "./plan";

export type RowDrop =
  | {
      kind: "move";
      target: string;
      where: "before" | "after" | "child";
      /** The boundary between rows where the task goes, counted from the top. */
      row: number;
      depth: number;
      parent?: string;
    }
  | { kind: "inside" | "same" };

/** The index just past the task's last descendant. */
function familyEnd(rows: readonly TaskRow[], index: number) {
  let end = index + 1;
  while (end < rows.length && rows[end].depth > rows[index].depth) end++;
  return end;
}

/**
 * Finds where a dragged task goes. `boundary` counts the rows above the drop
 * position, and `shift` is how many levels the pointer moved to the right.
 */
export function rowDrop(
  rows: readonly TaskRow[],
  id: string,
  boundary: number,
  shift: number,
): RowDrop {
  const from = rows.findIndex(({ task }) => task.id === id);
  if (from < 0) return { kind: "same" };
  const end = familyEnd(rows, from);
  if (boundary > from && boundary < end) return { kind: "inside" };

  const rest = [...rows.slice(0, from), ...rows.slice(end)];
  const at = boundary <= from ? boundary : boundary - (end - from);
  const deepest = at > 0 ? rest[at - 1].depth + 1 : 0;
  const shallowest = rest[at]?.depth ?? 0;
  const depth = Math.max(
    shallowest,
    Math.min(rows[from].depth + shift, deepest),
  );
  const { parent, previous } = neighbors(rest, at, depth);
  const original = neighbors(rows, from, rows[from].depth);
  if (parent === original.parent && previous === original.previous)
    return { kind: "same" };

  const next = rest[at];
  const place = previous
    ? { target: previous, where: "after" as const }
    : next?.depth === depth
      ? { target: next.task.id, where: "before" as const }
      : parent
        ? { target: parent, where: "child" as const }
        : undefined;
  return place
    ? { kind: "move", ...place, row: boundary, depth, parent }
    : { kind: "same" };
}

/** The parent and the preceding sibling of a task placed at this position. */
function neighbors(rows: readonly TaskRow[], at: number, depth: number) {
  let previous: string | undefined;
  for (let index = at - 1; index >= 0; index--) {
    const row = rows[index];
    if (row.depth < depth) return { parent: row.task.id, previous };
    if (row.depth === depth) previous ??= row.task.id;
  }
  return { parent: undefined, previous };
}
