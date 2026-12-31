import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { isoDate } from "./dates";
import type { TaskRow } from "./plan";
import type { offDays, ticks, timeline } from "./timeline";

type Props = {
  kind: "print" | "svg";
  title: string;
  columns: { id: string; label: string; width: number }[];
  rows: TaskRow[];
  cell: (id: string, row: TaskRow) => string;
  geometry: ReturnType<typeof timeline>;
  markers: ReturnType<typeof ticks>;
  /** Single days are too narrow for a full date. */
  dayLabel?: (day: number) => { date: string; weekday: string };
  daysOff: ReturnType<typeof offDays>;
  first: number;
  end: number;
  dayWidth: number;
  onClose: () => void;
};

const rowHeight = 26;
const header = 62;
const rowsPerPage = 21;

export function PlanExport({
  kind,
  title,
  columns,
  rows,
  cell,
  geometry,
  markers,
  dayLabel,
  daysOff,
  first,
  end,
  dayWidth,
  onClose,
}: Props) {
  const image = useRef<SVGSVGElement>(null);
  const started = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const finish = () => close.current();
    if (kind === "print") {
      window.addEventListener("afterprint", finish, { once: true });
      if (!started.current) {
        started.current = true;
        window.print();
      }
      return () => window.removeEventListener("afterprint", finish);
    }
    if (started.current || !image.current) return;
    started.current = true;
    const svg = new XMLSerializer().serializeToString(image.current);
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${title.replaceAll(/[\\/:*?"<>|]/g, "-") || "GitPlan"}.svg`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    finish();
  }, [kind, title]);

  const tableWidth = columns.reduce((sum, column) => sum + column.width, 0);
  const chartWidth = Math.max(1, (end - first) * dayWidth);
  const x = (day: number) => (day - first) * dayWidth;
  const offsets = columns.map((_, index) =>
    columns.slice(0, index).reduce((sum, col) => sum + col.width, 0),
  );
  const pages = kind === "print" ? Math.ceil(rows.length / rowsPerPage) : 1;
  return createPortal(
    <div className="plan-print" aria-hidden="true">
      {Array.from({ length: pages }, (_, page) => {
        const from = kind === "print" ? page * rowsPerPage : 0;
        const until =
          kind === "print"
            ? Math.min(rows.length, from + rowsPerPage)
            : rows.length;
        const bodyHeight = (until - from) * rowHeight;
        const height = header + bodyHeight;
        const y = (row: number) => (row - from + 0.5) * rowHeight;
        const id = `print-${page}`;
        return (
          <svg
            key={rows[from].task.id}
            ref={page === 0 ? image : undefined}
            xmlns="http://www.w3.org/2000/svg"
            width={tableWidth + chartWidth}
            height={height}
            viewBox={`0 0 ${tableWidth + chartWidth} ${height}`}
            role="img"
            aria-label={title}
            fontFamily="system-ui, sans-serif"
            fontSize="12"
          >
            <defs>
              {columns.map(({ width, id: column }, index) => (
                <clipPath id={`${id}-${column}`} key={column}>
                  <rect
                    x={offsets[index] + 4}
                    y={34}
                    width={width - 8}
                    height={height - 34}
                  />
                </clipPath>
              ))}
              <marker
                id={`${id}-arrow`}
                viewBox="0 0 8 8"
                markerWidth="6"
                markerHeight="6"
                refX="7"
                refY="4"
                orient="auto"
              >
                <path d="M0 0L8 4L0 8Z" fill="#49645a" />
              </marker>
            </defs>
            <rect width="100%" height="100%" fill="#fff" />
            <rect y="36" width="100%" height="26" fill="#edf5f1" />
            <text x="8" y="23" fontSize="16" fontWeight="bold">
              {title}
            </text>
            <text x={tableWidth + 5} y="23">
              {isoDate(first)} – {isoDate(end - 1)}
            </text>
            {rows.slice(from, until).map((row, index) => (
              <line
                key={row.task.id}
                x2="100%"
                y1={header + (index + 1) * rowHeight}
                y2={header + (index + 1) * rowHeight}
                stroke="#d9e4df"
              />
            ))}
            {columns.map(({ id: column, label, width }, index) => (
              <g key={column}>
                <line
                  x1={offsets[index] + width}
                  x2={offsets[index] + width}
                  y1="36"
                  y2={height}
                  stroke="#d9e4df"
                />
                <g clipPath={`url(#${id}-${column})`}>
                  <text x={offsets[index] + 6} y="53" fontWeight="bold">
                    {label}
                  </text>
                  {rows.slice(from, until).map((row, rowIndex) => (
                    <text
                      key={row.task.id}
                      x={
                        offsets[index] +
                        6 +
                        (column === "task" ? Math.min(8, row.depth) * 10 : 0)
                      }
                      y={header + rowIndex * rowHeight + 17}
                      textDecoration={
                        row.task.status === "cancelled"
                          ? "line-through"
                          : undefined
                      }
                    >
                      {cell(column, row)}
                    </text>
                  ))}
                </g>
              </g>
            ))}
            <svg
              aria-hidden="true"
              x={tableWidth}
              y="36"
              width={chartWidth}
              height={height - 36}
              overflow="hidden"
            >
              {daysOff.map(({ day, length, holiday }) => (
                <rect
                  key={day}
                  x={x(day)}
                  y={26}
                  width={x(day + length) - x(day)}
                  height={height - 62}
                  fill={holiday ? "#f8e4e0" : "#e9efec"}
                />
              ))}
              {markers.map(({ day, date }) => (
                <g key={day}>
                  <line
                    x1={x(day)}
                    x2={x(day)}
                    y2={height - 36}
                    stroke="#d9e4df"
                  />
                  {dayLabel ? (
                    <text x={x(day) + 3} y="11" fontSize="10">
                      {dayLabel(day).date}
                      <tspan x={x(day) + 3} dy="11">
                        {dayLabel(day).weekday}
                      </tspan>
                    </text>
                  ) : (
                    <text x={x(day) + 3} y="17">
                      {isoDate(day) ?? date.toISOString().slice(0, 10)}
                    </text>
                  )}
                </g>
              ))}
              <svg
                aria-hidden="true"
                y={26}
                width={chartWidth}
                height={bodyHeight}
                overflow="hidden"
              >
                {geometry.arrows
                  .filter(
                    ({ from: source, to }) =>
                      Math.min(source.row, to.row) < until &&
                      Math.max(source.row, to.row) >= from,
                  )
                  .map(({ from: source, to, type }) => {
                    const start = x(
                      type[0] === "S" ? source.start : source.finish + 1,
                    );
                    const finish = x(
                      type[1] === "S" ? to.start : to.finish + 1,
                    );
                    const turn = start + (type[0] === "S" ? -6 : 6);
                    return (
                      <path
                        key={`${source.row}-${to.row}-${type}`}
                        d={`M${start} ${y(source.row)}H${turn}V${y(to.row)}H${finish}`}
                        fill="none"
                        stroke="#49645a"
                        markerEnd={`url(#${id}-arrow)`}
                      />
                    );
                  })}
                {rows.slice(from, until).map(({ task }) => {
                  const bar = geometry.bars.get(task.id);
                  if (!bar || bar.finish < first || bar.start >= end)
                    return null;
                  const start = x(bar.start);
                  const finish = x(bar.finish + 1);
                  return (
                    <rect
                      key={task.id}
                      x={start}
                      y={y(bar.row) - 5}
                      width={finish - start}
                      height={10}
                      rx={3}
                      fill="#137b68"
                    />
                  );
                })}
              </svg>
            </svg>
          </svg>
        );
      })}
    </div>,
    document.body,
  );
}
