import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Language, messages } from "./messages";
import { orderTasks, type Plan, type TaskRow } from "./plan";
import { dayWidths, localToday, type Scale, ticks, timeline } from "./timeline";

const rowHeight = 38;
const headerHeight = 54;
const column = createColumnHelper<TaskRow>();
const scales = ["day", "week", "month"] as const;

type Props = {
  plan: Plan;
  language: Language;
  headingRef: RefObject<HTMLHeadingElement | null>;
  setupSaved: boolean;
  onSetup: () => void;
  onBack: () => void;
};

export function PlanView({
  plan,
  language,
  headingRef,
  setupSaved,
  onSetup,
  onBack,
}: Props) {
  const text = messages[language];
  const [scale, setScale] = useState<Scale>("week");
  const [left, setLeft] = useState(0);
  const [width, setWidth] = useState(800);
  const scroll = useRef<HTMLElement>(null);
  const tablePane = useRef<HTMLTableElement>(null);
  const anchor = useRef<number | null>(null);
  const [today] = useState(() => localToday(new Date()));
  const tasks = useMemo(() => orderTasks(plan.tasks), [plan]);
  const geometry = useMemo(() => timeline(tasks, today), [tasks, today]);
  const dayWidth = dayWidths[scale];
  const x = (day: number) => (day - geometry.first) * dayWidth;
  const chartWidth = Math.max(x(geometry.end), width);

  const columns = useMemo(
    () => [
      column.accessor("wbs", {
        header: "WBS",
        cell: ({ getValue }) => (
          <span className="wbs" title={getValue()}>
            {getValue()}
          </span>
        ),
      }),
      column.accessor("task", {
        id: "task",
        header: text.table,
        cell: ({ getValue, row }) => {
          const task = getValue();
          const repositoryPath = task.repository
            .split("/")
            .map(encodeURIComponent)
            .join("/");
          const label = `${task.repository}#${task.number}`;
          return (
            <a
              className="task-link"
              href={`https://github.com/${repositoryPath}/issues/${task.number}`}
              target="_blank"
              rel="noreferrer"
              title={`${task.title} · ${label}`}
              style={{
                paddingInlineStart: Math.min(row.original.depth, 8) * 13,
              }}
            >
              <span>{task.title}</span>
              <small>{label}</small>
            </a>
          );
        },
      }),
      column.accessor((row) => row.task.start, {
        id: "start",
        header: text.start,
        cell: ({ getValue }) => getValue() ?? "—",
      }),
      column.accessor((row) => row.task.finish, {
        id: "finish",
        header: text.finish,
        cell: ({ getValue }) => getValue() ?? "—",
      }),
    ],
    [text],
  );
  const table = useReactTable({
    data: tasks,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });
  const rows = table.getRowModel().rows;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => rowHeight,
    scrollMargin: headerHeight,
    scrollPaddingStart: headerHeight,
    overscan: 10,
  });
  const visible = virtualizer.getVirtualItems();
  const firstRow = visible[0]?.index ?? 0;
  const endRow = (visible.at(-1)?.index ?? -1) + 1;
  const y = (row: number) => (row - firstRow) * rowHeight + rowHeight / 2;

  useLayoutEffect(() => {
    const element = scroll.current;
    const pane = tablePane.current;
    if (!element || !pane) return;
    const syncWidth = () =>
      setWidth(Math.max(1, element.clientWidth - pane.offsetWidth));
    syncWidth();
    const observer = new ResizeObserver(syncWidth);
    observer.observe(element);
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = scroll.current;
    if (!element) return;
    element.scrollLeft = Math.max(
      0,
      ((anchor.current ?? geometry.initial) - geometry.first - 2) * dayWidth,
    );
    setLeft(element.scrollLeft);
    anchor.current = null;
  }, [dayWidth, geometry]);

  function changeScale(next: Scale) {
    if (next === scale) return;
    anchor.current = geometry.first + left / dayWidth + 2;
    setScale(next);
  }

  const firstDay = Math.max(
    geometry.first,
    geometry.first + Math.floor(left / dayWidth),
  );
  const endDay = Math.min(
    geometry.end,
    geometry.first + Math.ceil((left + width) / dayWidth) + 1,
  );
  const markers = ticks(firstDay, endDay, scale);
  const label = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        timeZone: "UTC",
        ...(scale === "month"
          ? { year: "numeric", month: "short" }
          : { month: "numeric", day: "numeric" }),
      }),
    [language, scale],
  );
  const todayX = x(today) + dayWidth / 2;

  return (
    <section className="plan">
      <div className="plan-toolbar">
        <div className="plan-heading">
          <button className="back quiet" type="button" onClick={onBack}>
            ← {text.back}
          </button>
          <h2 ref={headingRef} tabIndex={-1}>
            {plan.project.title}
          </h2>
          <p className="secondary">{text.taskCount(tasks.length)}</p>
          {plan.settings && (
            <p className="secondary">
              {text.setupShared(plan.settings.repository)}
            </p>
          )}
          {setupSaved && <p role="status">{text.setupSuccess}</p>}
          {!plan.settings && plan.canInitialize && (
            <button type="button" onClick={onSetup}>
              {text.setup}
            </button>
          )}
        </div>
        {tasks.length > 0 && (
          <div className="chart-controls">
            <fieldset className="segmented" aria-label={text.view}>
              {scales.map((unit) => (
                <button
                  key={unit}
                  type="button"
                  aria-pressed={scale === unit}
                  onClick={() => changeScale(unit)}
                >
                  {text[unit]}
                </button>
              ))}
            </fieldset>
            <button
              type="button"
              onClick={() => {
                if (scroll.current)
                  scroll.current.scrollLeft = todayX - width / 2;
              }}
            >
              {text.today}
            </button>
          </div>
        )}
      </div>
      {plan.hasDrafts && (
        <p className="notice draft-help">
          {text.draftHelp}{" "}
          {plan.projectUrl?.startsWith("https://github.com/") && (
            <>
              <a href={plan.projectUrl} target="_blank" rel="noreferrer">
                {text.projectOnGitHub}
              </a>{" "}
            </>
          )}
          <a
            href={`https://docs.github.com/${language}/issues/planning-and-tracking-with-projects/managing-items-in-your-project/converting-draft-issues-to-issues`}
            target="_blank"
            rel="noreferrer"
          >
            {text.draftGuide}
          </a>
        </p>
      )}
      {tasks.length === 0 ? (
        <p className="notice">{text.emptyPlan}</p>
      ) : (
        <section
          className="plan-scroll"
          ref={scroll}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: The scroll container needs keyboard access even when task links are focusable.
          tabIndex={0}
          aria-label={text.calendar}
          onScroll={(event) => setLeft(event.currentTarget.scrollLeft)}
        >
          <div
            className="plan-grid"
            style={{
              gridTemplateColumns: `var(--table-width) ${chartWidth}px`,
            }}
          >
            <table
              className="table-pane"
              aria-label={text.table}
              aria-rowcount={rows.length + 1}
              ref={tablePane}
            >
              <thead className="table-header">
                {table.getHeaderGroups().map((group) => (
                  <tr className="table-row" key={group.id} aria-rowindex={1}>
                    {group.headers.map((header) => (
                      <th scope="col" key={header.id}>
                        {flexRender(
                          header.column.columnDef.header,
                          header.getContext(),
                        )}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody
                className="table-body"
                style={{ height: rows.length * rowHeight }}
              >
                {visible.map(({ index }) => {
                  const row = rows[index];
                  return (
                    <tr
                      aria-rowindex={index + 2}
                      className="table-row task-row"
                      key={row.original.task.id}
                      style={{ top: index * rowHeight }}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id}>
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="chart-pane">
              <div className="chart-header" aria-hidden="true">
                {markers.map(({ day, date, length }) => (
                  <span
                    className="tick"
                    key={day}
                    style={{ left: x(day), width: dayWidth * length }}
                  >
                    {label.format(date)}
                  </span>
                ))}
                {todayX >= left && todayX <= left + width && (
                  <span className="today-label" style={{ left: todayX }}>
                    {text.today}
                  </span>
                )}
              </div>
              <div
                className="chart-body"
                style={{ height: rows.length * rowHeight }}
              >
                <svg
                  aria-hidden="true"
                  width={width}
                  height={(endRow - firstRow) * rowHeight}
                  style={{ left, top: firstRow * rowHeight }}
                  className="chart-svg"
                >
                  <defs>
                    <marker
                      id="dependency-tip"
                      viewBox="0 0 8 8"
                      markerWidth="6"
                      markerHeight="6"
                      refX="7"
                      refY="4"
                      orient="auto"
                    >
                      <path d="M0 0L8 4L0 8Z" className="arrow-tip" />
                    </marker>
                  </defs>
                  {markers.map(({ day }) => (
                    <line
                      key={day}
                      className="chart-gridline"
                      x1={x(day) - left}
                      x2={x(day) - left}
                      y2={(endRow - firstRow) * rowHeight}
                    />
                  ))}
                  {todayX >= left && todayX <= left + width && (
                    <line
                      className="today-line"
                      x1={todayX - left}
                      x2={todayX - left}
                      y2={(endRow - firstRow) * rowHeight}
                    />
                  )}
                  {geometry.arrows.flatMap(({ from, to }) => {
                    if (
                      Math.min(from.row, to.row) >= endRow ||
                      Math.max(from.row, to.row) < firstRow
                    )
                      return [];
                    const start = x(from.finish + 1) - left;
                    const finish = x(to.start) - left;
                    const turn = start + 10;
                    const target = finish - 10;
                    if (
                      Math.max(turn, finish) < 0 ||
                      Math.min(start, target) > width
                    )
                      return [];
                    const route =
                      turn <= target
                        ? `H${turn}V${y(to.row)}H${finish}`
                        : `H${turn}V${y(to.row) - rowHeight / 2 + 3}H${target}V${y(to.row)}H${finish}`;
                    return [
                      <path
                        key={`${from.row}-${to.row}`}
                        className="dependency"
                        d={`M${start} ${y(from.row)}${route}`}
                        markerEnd="url(#dependency-tip)"
                      />,
                    ];
                  })}
                  {visible.flatMap(({ index }) => {
                    const { task, depth } = tasks[index];
                    const bar = geometry.bars.get(task.id);
                    if (
                      !bar ||
                      x(bar.finish + 1) < left ||
                      x(bar.start) > left + width
                    )
                      return [];
                    return [
                      <rect
                        className={depth ? "task-bar child-bar" : "task-bar"}
                        key={task.id}
                        x={x(bar.start) - left}
                        y={y(index) - 8}
                        rx={4}
                        width={(bar.finish - bar.start + 1) * dayWidth}
                        height={16}
                      />,
                    ];
                  })}
                </svg>
              </div>
            </div>
          </div>
        </section>
      )}
    </section>
  );
}
