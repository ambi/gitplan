export const narrowest = 60;
export const widest = 900;
// A task with many predecessors must not push the chart away.
const widestContent = 180;
const cellPadding = 18;

/** The task names take more room in a wider window. */
export const standardTaskWidth = (windowWidth: number) =>
  Math.round(Math.max(120, Math.min(windowWidth * 0.16, 240)));

export const savedTaskWidth = (saved: number | undefined, standard: number) =>
  saved !== undefined && Number.isFinite(saved)
    ? Math.max(narrowest, Math.min(Math.round(saved), widest))
    : standard;

/** Every column except the task names is as wide as its longest text. */
export function contentWidth(
  texts: Iterable<string>,
  measure: (text: string) => number,
) {
  let longest = 0;
  for (const text of texts) longest = Math.max(longest, measure(text));
  return Math.min(Math.ceil(longest) + cellPadding, widestContent);
}

const measured = new Map<string, number>();
let canvas: CanvasRenderingContext2D | null | undefined;

/** Measures text in the font of the table without laying it out. */
export function textWidth(text: string) {
  // Digits share one width, so most dates and numbers are measured only once.
  const shape = text.replaceAll(/\d/g, "0");
  const known = measured.get(shape);
  if (known !== undefined) return known;
  if (canvas === undefined) {
    canvas = document.createElement("canvas").getContext("2d");
    const root = getComputedStyle(document.documentElement);
    if (canvas)
      canvas.font = `650 ${Number.parseFloat(root.fontSize) * 0.75}px ${root.fontFamily}`;
  }
  const width = canvas?.measureText(shape).width ?? shape.length * 8;
  measured.set(shape, width);
  return width;
}

const least: Record<string, number> = {
  wbs: 32,
  start: 49,
  finish: 49,
  slack: 34,
  progress: 34,
};

/** Only the task names give way, except in a window as narrow as a phone. */
export const columnTracks = (
  columns: readonly { id: string; width: number }[],
  narrow: boolean,
) =>
  columns
    .map(({ id, width }) =>
      id === "task"
        ? `minmax(${narrowest}px, ${width}px)`
        : narrow
          ? `minmax(${Math.min(least[id] ?? 40, width)}px, ${width}px)`
          : `${width}px`,
    )
    .join(" ");
