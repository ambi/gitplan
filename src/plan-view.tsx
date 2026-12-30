import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Command, CommandPalette } from "./command-palette";
import { type Language, messages } from "./messages";
import { PlanExport } from "./plan-export";
import { isoDate } from "./dates";
import {
  orderTasks,
  hasScheduleFields,
  type Plan,
  type PlanSettings,
  type PlanStore,
  type Task,
  type TaskRow,
} from "./plan";
import {
  calculateSchedule,
  keepsStoredDates,
  taskDependencies,
  taskMode,
} from "./schedule";
import { encodeDependencies } from "./schedule-fields";
import {
  CalendarEditor,
  parsePredecessors,
  PredecessorInput,
  scheduleMessages,
  TaskScheduleEditor,
} from "./schedule-view";
import { ScheduleIssues, TaskDetails, trackingMessages } from "./tracking-view";
import { workCalendar } from "./work-calendar";
import { useWbs } from "./use-wbs";
import { copyTasks, descendants, editTasks } from "./wbs";
import { WbsPanel } from "./wbs-panel";
import { wbsMessages } from "./wbs-messages";
import { dayWidths, localToday, type Scale, ticks, timeline } from "./timeline";

const rowHeight = 38;
const headerHeight = 54;
const column = createColumnHelper<TaskRow>();
const scales = ["day", "week", "month"] as const;

type Props = {
  plan: Plan;
  store: PlanStore;
  language: Language;
  headingRef: RefObject<HTMLHeadingElement | null>;
  setupSaved: boolean;
  cached: boolean;
  onSetup: () => void;
  onBack: () => void;
};

export function PlanView({
  plan: opened,
  store,
  language,
  headingRef,
  setupSaved,
  cached,
  onSetup,
  onBack,
}: Props) {
  const text = messages[language];
  const editText = wbsMessages[language];
  const scheduleText = scheduleMessages[language];
  const tracking = trackingMessages[language];
  const wbs = useWbs(opened, store);
  const plan = wbs.plan;
  const [editing, setEditing] = useState(false);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [exportKind, setExportKind] = useState<"print" | "svg">();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarPreview, setCalendarPreview] =
    useState<Pick<PlanSettings, "calendar" | "anchor">>();
  const [scheduleNotice, setScheduleNotice] = useState<string>();
  const [dependencyError, setDependencyError] = useState<string>();
  const ganttDrag = useRef<
    { id: string; x: number; kind: "move" | "resize" | "link" } | undefined
  >(undefined);
  const [selected, setSelected] = useState<string>();
  const [selection, setSelection] = useState<Set<string>>();
  const selectionAnchor = useRef<string | undefined>(undefined);
  const [clipboard, setClipboard] = useState<Task[]>([]);
  const [bulkDuration, setBulkDuration] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [detailId, setDetailId] = useState<string>();
  const [entry, setEntry] = useState<{
    value: string;
    id?: string;
    after?: string;
  }>();
  const [removing, setRemoving] = useState<{ task: Task; children: number }>();
  const focusTask = useRef<string | undefined>(undefined);
  const entryInput = useRef<HTMLInputElement>(null);
  const dragged = useRef<string | undefined>(undefined);
  const repository = plan.settings?.config.defaultRepository;
  const config = calendarPreview ?? plan.settings?.config;
  const disabled =
    wbs.applying ||
    !wbs.editable ||
    wbs.draft.conflicts.length > 0 ||
    wbs.reviewing ||
    calendarOpen;
  const activeTask = selected ? plan.tasks.get(selected) : undefined;
  const selectedIds = selection ?? new Set(activeTask ? [activeTask.id] : []);
  const selectedCount = selection
    ? [...selection].filter((id) => plan.tasks.has(id)).length
    : selectedIds.size;
  const scheduleEditable = hasScheduleFields(plan.scheduleFields);
  const detailTask = detailId ? plan.tasks.get(detailId) : undefined;

  function closeCalendar() {
    setCalendarOpen(false);
    setCalendarPreview(undefined);
  }

  useLayoutEffect(() => {
    if (entry) entryInput.current?.focus();
    else if (focusTask.current) {
      const buttons =
        tablePane.current?.querySelectorAll<HTMLButtonElement>(
          "[data-wbs-task]",
        );
      for (const button of buttons ?? []) {
        if (button.dataset.wbsTask === focusTask.current) {
          button.focus();
          focusTask.current = undefined;
          break;
        }
      }
    }
  });

  function beginName(task?: Task, adding = false) {
    if (disabled || (adding && !repository)) return;
    if (task) setSelected(task.id);
    setEntry(
      adding
        ? { value: "", after: task?.id }
        : { value: task?.title ?? "", id: task?.id },
    );
  }

  function saveName() {
    if (!entry?.value.trim() || disabled) return;
    if (entry.id) {
      wbs.edit({ kind: "rename", id: entry.id, title: entry.value });
      focusTask.current = entry.id;
    } else if (repository) {
      const candidate = entry.after
        ? plan.tasks.get(entry.after)?.parent
        : undefined;
      const parent =
        candidate && plan.tasks.has(candidate) ? candidate : undefined;
      const task = {
        id: `draft-${crypto.randomUUID()}`,
        number: 0,
        title: entry.value.trim(),
        repository,
        parent,
        blockedBy: [],
        mode:
          config?.anchor.direction === "from-finish" &&
          plan.scheduleFields?.mode?.options?.alap
            ? ("alap" as const)
            : undefined,
      };
      wbs.edit({ kind: "add", task, after: entry.after });
      setSelected(task.id);
      focusTask.current = task.id;
    }
    setEntry(undefined);
  }

  function moveTask(task: Task, kind: "up" | "down" | "indent" | "outdent") {
    if (disabled) return false;
    const action = { kind, id: task.id };
    const tasks = wbs.draft.tasks;
    if (editTasks(tasks, action) === tasks) return false;
    focusTask.current = task.id;
    wbs.edit(action);
    return true;
  }

  function removeTask(task: Task) {
    if (disabled) return;
    const children = descendants(wbs.draft.tasks, task.id).size - 1;
    if (children > 0) setRemoving({ task, children });
    else wbs.edit({ kind: "remove", id: task.id });
  }

  function taskShortcut(event: KeyboardEvent<HTMLButtonElement>, task: Task) {
    if (disabled) return;
    const direction =
      event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    if (direction && !event.altKey) {
      const index = tasks.findIndex(({ task: row }) => row.id === task.id);
      const next = tasks[index + direction]?.task.id;
      if (next) {
        event.preventDefault();
        if (event.shiftKey) extendSelection(next, task.id);
        else selectTask(next);
        focusTask.current = next;
        virtualizer.scrollToIndex(index + direction);
      }
      return;
    }
    if (
      event.key === "Tab" &&
      moveTask(task, event.shiftKey ? "outdent" : "indent")
    )
      event.preventDefault();
    if (
      event.altKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      if (moveTask(task, event.key === "ArrowUp" ? "up" : "down"))
        event.preventDefault();
    }
    if (event.key === "Enter" && repository) {
      event.preventDefault();
      beginName(task, true);
    }
    if (event.key === "F2") {
      event.preventDefault();
      beginName(task);
    }
    if (event.key === "Delete") {
      event.preventDefault();
      removeTask(task);
    }
  }
  function selectTask(id: string) {
    setSelected(id);
    setSelection(undefined);
    selectionAnchor.current = id;
  }

  function extendSelection(id: string, fallback: string) {
    const first = tasks.findIndex(
      ({ task }) => task.id === (selectionAnchor.current ?? fallback),
    );
    const last = tasks.findIndex(({ task }) => task.id === id);
    if (first < 0 || last < 0) return;
    selectionAnchor.current = tasks[first].task.id;
    setSelected(id);
    setSelection(
      new Set(
        tasks
          .slice(Math.min(first, last), Math.max(first, last) + 1)
          .map(({ task }) => task.id),
      ),
    );
  }

  function copySelection() {
    setClipboard(
      tasks.flatMap(({ task }) => {
        const original = plan.tasks.get(task.id);
        return original && selectedIds.has(task.id) ? [original] : [];
      }),
    );
  }

  function pasteSelection() {
    if (!repository || !clipboard.length || disabled) return;
    const identities = new Map(
      clipboard.map(({ id }) => [id, `draft-${crypto.randomUUID()}`]),
    );
    const pasted = copyTasks(
      clipboard,
      identities,
      repository,
      activeTask?.parent,
    );
    if (wbs.edit({ kind: "paste", tasks: pasted, after: activeTask?.id })) {
      setSelection(new Set(pasted.map(({ id }) => id)));
      setSelected(pasted[0].id);
      selectionAnchor.current = pasted[0].id;
    }
  }

  function toggleEditing() {
    setEditing(!editing);
    setEntry(undefined);
    setRemoving(undefined);
    setBulkDuration(false);
    setSelection(undefined);
  }

  const [scale, setScale] = useState<Scale>("week");
  const [left, setLeft] = useState(0);
  const [width, setWidth] = useState(800);
  const scroll = useRef<HTMLElement>(null);
  const tablePane = useRef<HTMLTableElement>(null);
  const anchor = useRef<number | null>(null);
  const previousScale = useRef<{ first: number; dayWidth: number } | null>(
    null,
  );
  const [today] = useState(() => localToday(new Date()));
  const schedule = useMemo(
    () =>
      config
        ? calculateSchedule(plan.tasks, config.calendar, config.anchor)
        : undefined,
    [plan.tasks, config],
  );
  const tasks = useMemo(
    () =>
      orderTasks(plan.tasks).map((row) => {
        if (!config?.anchor.date || row.task.status === "cancelled") return row;
        const dates = schedule?.dates.get(row.task.id);
        if (!dates && keepsStoredDates(row.task)) return row;
        return {
          ...row,
          task: { ...row.task, start: dates?.start, finish: dates?.finish },
        };
      }),
    [plan.tasks, config, schedule],
  );
  const taskIdsByWbs = useMemo(
    () => new Map(tasks.map(({ wbs, task }) => [wbs, task.id])),
    [tasks],
  );
  const wbsByTaskId = useMemo(
    () => new Map(tasks.map(({ wbs, task }) => [task.id, wbs])),
    [tasks],
  );
  const parentIds = useMemo(
    () => new Set(tasks.map(({ task }) => task.parent)),
    [tasks],
  );
  const canEditDuration =
    selectedCount > 1 &&
    Boolean(plan.scheduleFields?.duration) &&
    [...selectedIds].every((id) => {
      const task = plan.tasks.get(id);
      return (
        task &&
        !task.status &&
        !parentIds.has(id) &&
        taskMode(task) !== "manual"
      );
    });
  const cyclePath = (path: string[]) =>
    path.map((id) => plan.tasks.get(id)?.title ?? id).join(" → ");
  const geometry = useMemo(() => timeline(tasks, today), [tasks, today]);
  const dayWidth = dayWidths[scale];
  const x = (day: number) => (day - geometry.first) * dayWidth;
  const chartWidth = Math.max(x(geometry.end), width);

  function updateDependencies(
    task: Task,
    dependencies: ReturnType<typeof taskDependencies>,
  ) {
    const external = taskDependencies(task).filter(
      ({ from }) => !plan.tasks.has(from),
    );
    const all = [...external, ...dependencies];
    const patched = {
      ...task,
      blockedBy: all.map(({ from }) => from).sort(),
      dependencyDetails: all
        .filter(({ type, lag }) => type !== "FS" || lag !== 0)
        .sort((a, b) => a.from.localeCompare(b.from)),
    };
    const references = new Map(
      [...plan.tasks].map(([id, issue]) => [
        id,
        issue.number ? issue : { ...issue, number: Number.MAX_SAFE_INTEGER },
      ]),
    );
    if (
      all.length > 50 ||
      new TextEncoder().encode(encodeDependencies(patched, references) ?? "")
        .length > 1024
    ) {
      setDependencyError(scheduleText.dependencyLimit);
      return false;
    }
    setDependencyError(undefined);
    return wbs.edit({
      kind: "schedule",
      id: task.id,
      patch: {
        blockedBy: patched.blockedBy,
        dependencyDetails: patched.dependencyDetails,
      },
    });
  }

  function finishGanttDrag(clientX: number, row: number, chartX: number) {
    const drag = ganttDrag.current;
    ganttDrag.current = undefined;
    if (!drag || disabled || !editing || !config) return;
    const task = plan.tasks.get(drag.id);
    const bar = geometry.bars.get(drag.id);
    if (!task || !bar) return;
    if (drag.kind === "link") {
      const to = plan.tasks.get(tasks[row]?.task.id);
      const destination = to ? geometry.bars.get(to.id) : undefined;
      if (
        !to ||
        to.id === task.id ||
        to.blockedBy.includes(task.id) ||
        (to.dependencyText && !to.dependencyDetails) ||
        !destination ||
        chartX < x(destination.start) - 6 ||
        chartX > x(destination.finish + 1) + 6
      )
        return;
      const local = taskDependencies(to).filter(({ from }) =>
        plan.tasks.has(from),
      );
      updateDependencies(to, [...local, { from: task.id, type: "FS", lag: 0 }]);
      return;
    }
    const delta = Math.round((clientX - drag.x) / dayWidth);
    if (!delta) return;
    const manual = taskMode(task) === "manual";
    if (drag.kind === "resize") {
      const finish = Math.max(bar.start, bar.finish + delta);
      const end = isoDate(finish);
      if (!end) return;
      const duration = Math.max(
        1,
        workCalendar(config.calendar).count(bar.start, finish),
      );
      wbs.edit({
        kind: "schedule",
        id: task.id,
        patch: {
          duration,
          ...(manual ? { finish: end } : {}),
        },
      });
      return;
    }
    const start = isoDate(bar.start + delta);
    const finish = isoDate(bar.finish + delta);
    if (!start || !finish) return;
    const patch = manual ? { start, finish } : { startNoEarlierThan: start };
    if (wbs.edit({ kind: "schedule", id: task.id, patch }) && !manual)
      setScheduleNotice(scheduleText.lowerBound(start));
  }

  const columns = [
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
        const fixed =
          task.fixedStart || task.fixedFinish ? (
            <span
              className="schedule-fixed"
              role="img"
              aria-label={scheduleText.fixedDate}
              title={scheduleText.fixedDate}
            >
              ◆
            </span>
          ) : null;
        const details = (
          <button
            type="button"
            className="task-details-button"
            aria-label={`${tracking.details} · ${task.title}`}
            title={tracking.details}
            onClick={() => setDetailId(task.id)}
          >
            …
          </button>
        );
        if (editing && wbs.editable) {
          return (
            <>
              {details}
              {fixed}
              <button
                className="task-edit"
                data-wbs-task={task.id}
                type="button"
                aria-pressed={selectedIds.has(task.id)}
                draggable={!disabled}
                disabled={wbs.applying}
                style={{
                  paddingInlineStart: Math.min(row.original.depth, 8) * 13,
                }}
                onFocus={() => setSelected(task.id)}
                onClick={(event) => {
                  if (event.shiftKey) extendSelection(task.id, task.id);
                  else if (event.metaKey || event.ctrlKey) {
                    const next = new Set(
                      selection ??
                        (selectionAnchor.current
                          ? [selectionAnchor.current]
                          : []),
                    );
                    if (next.has(task.id)) next.delete(task.id);
                    else next.add(task.id);
                    setSelected(task.id);
                    setSelection(next);
                    selectionAnchor.current = task.id;
                  } else selectTask(task.id);
                }}
                onDoubleClick={() => beginName(task)}
                onKeyDown={(event) => taskShortcut(event, task)}
                onDragStart={(event) => {
                  dragged.current = task.id;
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", task.id);
                }}
                onDragEnd={() => {
                  dragged.current = undefined;
                }}
              >
                <span>{task.title}</span>
                {!task.number && <small>{editText.draft}</small>}
                {task.status === "cancelled" && (
                  <small>{tracking.cancelled}</small>
                )}
              </button>
            </>
          );
        }
        if (!task.number)
          return (
            <span className="task-link">
              {task.title} · {editText.draft}
            </span>
          );
        const repositoryPath = task.repository
          .split("/")
          .map(encodeURIComponent)
          .join("/");
        const label = `${task.repository}#${task.number}`;
        return (
          <>
            {details}
            {fixed}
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
              <small>
                {task.status === "cancelled" ? tracking.cancelled : label}
              </small>
            </a>
          </>
        );
      },
    }),
    column.accessor((row) => row.task.start, {
      id: "start",
      header: text.start,
      cell: ({ getValue }) => getValue() ?? "—",
    }),
    column.accessor(
      (row) =>
        row.task.status === "completed"
          ? plan.tasks.get(row.task.id)?.finish
          : row.task.finish,
      {
        id: "finish",
        header: text.finish,
        cell: ({ getValue, row }) => {
          const task = row.original.task;
          const sources = schedule?.warnings.get(task.id);
          const warning =
            sources &&
            scheduleText.manualConflict(
              task.title,
              sources
                .map((source) => plan.tasks.get(source)?.title ?? source)
                .join(", "),
            );
          return (
            <>
              {getValue() ?? "—"}
              {warning && (
                <span
                  className="schedule-warning"
                  role="img"
                  aria-label={warning}
                  title={warning}
                >
                  ⚠
                </span>
              )}
            </>
          );
        },
      },
    ),
    ...(plan.settings
      ? [
          column.display({
            id: "slack",
            header: tracking.slack,
            cell: ({ row }) => {
              const slack = schedule?.slack.get(row.original.task.id);
              return slack === undefined ? (
                "—"
              ) : (
                <span
                  className={slack <= 0 ? "critical-slack" : undefined}
                  title={
                    slack <= 0
                      ? `${tracking.critical} · ${tracking.workingDays(slack)}`
                      : tracking.workingDays(slack)
                  }
                >
                  {slack}
                </span>
              );
            },
          }),
          column.display({
            id: "progress",
            header: "%",
            cell: ({ row }) => {
              const value = schedule?.progress.get(row.original.task.id);
              return value === undefined ? (
                "—"
              ) : (
                <span title={tracking.progress}>{value}%</span>
              );
            },
          }),
          column.display({
            id: "predecessor",
            header: scheduleText.predecessor,
            cell: ({ row }) => {
              const task = row.original.task;
              const value = taskDependencies(task)
                .flatMap(({ from, type, lag }) => {
                  const wbs = wbsByTaskId.get(from);
                  return wbs
                    ? [
                        `${wbs}${type}${lag > 0 ? "+" : ""}${lag ? `${lag}d` : ""}`,
                      ]
                    : [];
                })
                .join(", ");
              if (task.dependencyText && !task.dependencyDetails)
                return (
                  <span
                    className="schedule-warning"
                    role="img"
                    aria-label={scheduleText.invalidRemote}
                    title={scheduleText.invalidRemote}
                  >
                    ⚠
                  </span>
                );
              if (!editing || !plan.scheduleFields?.dependencyText)
                return <span title={value}>{value || "—"}</span>;
              return (
                <PredecessorInput
                  key={value}
                  initial={value}
                  label={`${task.title} · ${scheduleText.predecessor}`}
                  disabled={disabled}
                  onEdit={(input) => {
                    const dependencies = parsePredecessors(input, taskIdsByWbs);
                    if (!dependencies) {
                      setDependencyError(scheduleText.invalidDependency);
                      return false;
                    }
                    return updateDependencies(task, dependencies);
                  }}
                />
              );
            },
          }),
        ]
      : []),
  ];
  const customColumns = wbs.draft.columnLayout;
  const table = useReactTable({
    data: tasks,
    columns,
    state: {
      columnOrder: customColumns?.order ?? [],
      columnVisibility: Object.fromEntries(
        (customColumns?.hidden ?? []).map((id) => [id, false]),
      ),
    },
    getCoreRowModel: getCoreRowModel(),
  });
  const tableColumns = table.getAllLeafColumns();
  const shownColumns = table.getVisibleLeafColumns();
  const layoutStyle = customColumns
    ? ({
        "--active-columns": shownColumns
          .map(({ id }) =>
            id === "task" ? "minmax(74px, 2fr)" : "minmax(0, 1fr)",
          )
          .join(" "),
      } as CSSProperties)
    : undefined;

  function moveColumn(index: number, offset: number) {
    const order = tableColumns.map(({ id }) => id);
    const next = index + offset;
    [order[index], order[next]] = [order[next], order[index]];
    wbs.setColumnLayout({ order, hidden: customColumns?.hidden ?? [] });
  }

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
    const previous = previousScale.current;
    const currentDay =
      anchor.current ??
      (previous
        ? previous.first + element.scrollLeft / previous.dayWidth + 2
        : geometry.initial);
    element.scrollLeft = Math.max(
      0,
      (currentDay - geometry.first - 2) * dayWidth,
    );
    previousScale.current = { first: geometry.first, dayWidth };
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
  function exportCell(id: string, row: TaskRow) {
    const { task, wbs } = row;
    switch (id) {
      case "wbs":
        return wbs;
      case "task":
        return task.title;
      case "start":
        return task.start ?? "—";
      case "finish":
        return (
          (task.status === "completed"
            ? plan.tasks.get(task.id)?.finish
            : task.finish) ?? "—"
        );
      case "slack":
        return String(schedule?.slack.get(task.id) ?? "—");
      case "progress": {
        const value = schedule?.progress.get(task.id);
        return value === undefined ? "—" : `${value}%`;
      }
      case "predecessor":
        return (
          taskDependencies(task)
            .flatMap(({ from, type, lag }) => {
              const wbs = wbsByTaskId.get(from);
              return wbs
                ? [`${wbs}${type}${lag > 0 ? "+" : ""}${lag ? `${lag}d` : ""}`]
                : [];
            })
            .join(", ") || "—"
        );
      default:
        return "";
    }
  }

  const todayX = x(today) + dayWidth / 2;

  const editorCommands: Command[] = [
    {
      name: editText.add,
      disabled: disabled || !repository,
      run: () => beginName(activeTask, true),
    },
    {
      name: editText.rename,
      disabled: disabled || !activeTask,
      run: () => beginName(activeTask),
    },
    ...(["up", "down", "indent", "outdent"] as const).map((kind) => ({
      name: editText[kind],
      disabled:
        disabled ||
        !activeTask ||
        editTasks(wbs.draft.tasks, { kind, id: activeTask.id }) ===
          wbs.draft.tasks,
      run: () => {
        if (activeTask) moveTask(activeTask, kind);
      },
    })),
    {
      name: editText.remove,
      disabled: disabled || !activeTask,
      run: () => {
        if (activeTask) removeTask(activeTask);
      },
    },
    {
      name: editText.undo,
      disabled: disabled || !wbs.draft.past.length,
      run: () => wbs.undo(false),
    },
    {
      name: editText.redo,
      disabled: disabled || !wbs.draft.future.length,
      run: () => wbs.undo(true),
    },
    { name: editText.copy, disabled: !selectedCount, run: copySelection },
    {
      name: editText.paste,
      disabled: disabled || !repository || !clipboard.length,
      run: pasteSelection,
    },
    {
      name: editText.bulkDuration,
      disabled: disabled || !canEditDuration,
      run: () => setBulkDuration(true),
    },
  ];

  return (
    <section
      className={plan.settings ? "plan has-schedule" : "plan"}
      aria-labelledby="plan-title"
      onKeyDown={(event) => {
        if (!(event.metaKey || event.ctrlKey) || paletteOpen) return;
        const key = event.key.toLowerCase();
        if (key === "k") {
          event.preventDefault();
          setPaletteOpen(true);
          return;
        }
        if (
          !editing ||
          disabled ||
          (event.target instanceof Element &&
            event.target.closest("input, textarea, select, [contenteditable]"))
        )
          return;
        if (key === "c" && selectedCount) {
          event.preventDefault();
          copySelection();
        }
        if (key === "v" && clipboard.length) {
          event.preventDefault();
          pasteSelection();
        }
        if (key === "z") {
          event.preventDefault();
          wbs.undo(event.shiftKey);
        }
      }}
    >
      {paletteOpen && (
        <CommandPalette
          language={language}
          onClose={() => setPaletteOpen(false)}
          commands={[
            {
              name: editing ? editText.done : editText.edit,
              disabled: !wbs.editable || wbs.applying,
              run: toggleEditing,
            },
            ...(editing ? editorCommands : []),
            {
              name: editText.review,
              disabled: disabled || !wbs.changes.length || wbs.rateBlocked,
              run: wbs.review,
            },
            {
              name: tracking.details,
              disabled: !activeTask,
              run: () => setDetailId(activeTask?.id),
            },
            {
              name: scheduleText.calendar,
              disabled: disabled || !plan.settings,
              run: () => setCalendarOpen(true),
            },
            {
              name: editText.columns,
              disabled: !wbs.canSaveLayout || !tasks.length,
              run: () => setColumnsOpen(true),
            },
            {
              name: editText.print,
              disabled: !tasks.length,
              run: () => setExportKind("print"),
            },
            {
              name: editText.downloadSvg,
              disabled: !tasks.length,
              run: () => setExportKind("svg"),
            },
          ]}
        />
      )}
      <div className="plan-toolbar">
        <div className="plan-heading">
          <button className="back quiet" type="button" onClick={onBack}>
            ← {text.back}
          </button>
          <button
            className="quiet"
            type="button"
            onClick={() => setPaletteOpen(true)}
          >
            {editText.commands}
          </button>
          <h2 id="plan-title" ref={headingRef} tabIndex={-1}>
            {plan.project.title}
          </h2>
          <p className="secondary">{text.taskCount(tasks.length)}</p>
          {cached && <p role="status">{text.cachedPlan}</p>}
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
            <button type="button" onClick={() => setExportKind("print")}>
              {editText.print}
            </button>
            <button type="button" onClick={() => setExportKind("svg")}>
              {editText.downloadSvg}
            </button>
            <button
              type="button"
              disabled={!wbs.canSaveLayout}
              aria-expanded={columnsOpen}
              onClick={() => setColumnsOpen(!columnsOpen)}
            >
              {editText.columns}
            </button>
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
      {exportKind && tasks.length > 0 && (
        <PlanExport
          kind={exportKind}
          title={plan.project.title}
          columns={shownColumns.map(({ id, columnDef }) => ({
            id,
            label: String(columnDef.header),
            width: id === "task" ? 250 : id === "wbs" ? 55 : 115,
          }))}
          rows={tasks}
          cell={exportCell}
          geometry={geometry}
          markers={markers}
          first={firstDay}
          end={endDay}
          dayWidth={dayWidth}
          onClose={() => setExportKind(undefined)}
        />
      )}
      {columnsOpen && (
        <fieldset className="column-settings" disabled={!wbs.canSaveLayout}>
          <legend>{editText.columns}</legend>
          {tableColumns.map((entry, index) => {
            const name = String(entry.columnDef.header);
            return (
              <div key={entry.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={entry.getIsVisible()}
                    disabled={entry.id === "task"}
                    onChange={(event) => {
                      const hidden = new Set(customColumns?.hidden);
                      if (event.currentTarget.checked) hidden.delete(entry.id);
                      else hidden.add(entry.id);
                      wbs.setColumnLayout({
                        order: tableColumns.map(({ id }) => id),
                        hidden: [...hidden],
                      });
                    }}
                  />
                  {name}
                </label>
                <button
                  type="button"
                  aria-label={editText.columnUp(name)}
                  disabled={index === 0}
                  onClick={() => moveColumn(index, -1)}
                >
                  ←
                </button>
                <button
                  type="button"
                  aria-label={editText.columnDown(name)}
                  disabled={index === tableColumns.length - 1}
                  onClick={() => moveColumn(index, 1)}
                >
                  →
                </button>
              </div>
            );
          })}
        </fieldset>
      )}
      {plan.settings && (
        <div className="wbs-actions">
          {wbs.editable && (
            <button
              type="button"
              disabled={wbs.applying || wbs.reviewing || calendarOpen}
              onClick={() => setCalendarOpen(true)}
            >
              {scheduleText.calendar}
            </button>
          )}
          {!config?.anchor.date && (
            <p className="secondary">{scheduleText.anchorRequired}</p>
          )}
        </div>
      )}
      {calendarOpen && (
        <CalendarEditor
          plan={plan}
          language={language}
          disabled={wbs.applying || wbs.rateBlocked}
          onPreview={setCalendarPreview}
          onSave={(value, original) =>
            wbs.saveCalendar(value.calendar, value.anchor, original)
          }
          onClose={closeCalendar}
        />
      )}
      {(wbs.editable || wbs.changes.length > 0) && (
        <div className="wbs-actions wbs-toolbar">
          {wbs.editable && (
            <button
              type="button"
              onClick={toggleEditing}
              disabled={wbs.applying}
            >
              {editing ? editText.done : editText.edit}
            </button>
          )}
          {wbs.editable && (
            <label>
              {editText.applyMode}{" "}
              <select
                value={wbs.applyMode}
                disabled={wbs.applying || wbs.reviewing}
                onChange={(event) =>
                  wbs.changeApplyMode(
                    event.currentTarget.value === "automatic"
                      ? "automatic"
                      : "manual",
                  )
                }
              >
                <option value="manual">{editText.manual}</option>
                <option value="automatic">{editText.automatic}</option>
              </select>
            </label>
          )}
          {wbs.changes.length > 0 &&
            (wbs.applyMode === "manual" || wbs.problem) && (
              <button
                type="button"
                onClick={wbs.review}
                disabled={disabled || wbs.rateBlocked}
              >
                {wbs.problem ? editText.retry : editText.review}
              </button>
            )}
          {(editing || wbs.changes.length > 0 || wbs.applying) && (
            <p role="status" className="secondary">
              {wbs.applying
                ? editText.remaining(wbs.changes.length)
                : wbs.changes.length
                  ? editText.pending(wbs.changes.length)
                  : editText.noChanges}
            </p>
          )}
        </div>
      )}
      {editing && wbs.editable && (
        <div className="wbs-editor">
          <div className="wbs-actions">
            {editorCommands.map(({ name, disabled, run }) => (
              <button
                key={name}
                type="button"
                disabled={disabled}
                onClick={run}
              >
                {name}
              </button>
            ))}
            {selectedCount > 1 && (
              <p role="status">{editText.selected(selectedCount)}</p>
            )}
          </div>
          {bulkDuration && canEditDuration && (
            <form
              className="wbs-actions"
              onSubmit={(event) => {
                event.preventDefault();
                const duration = Number(
                  new FormData(event.currentTarget).get("duration"),
                );
                if (
                  wbs.edit({ kind: "bulkDuration", ids: selectedIds, duration })
                ) {
                  setBulkDuration(false);
                }
              }}
            >
              <label>
                {scheduleText.duration}{" "}
                <input
                  type="number"
                  name="duration"
                  min="1"
                  step="1"
                  required
                  disabled={disabled}
                />
              </label>
              <button type="submit" disabled={disabled}>
                {editText.bulkSave}
              </button>
              <button type="button" onClick={() => setBulkDuration(false)}>
                {editText.cancel}
              </button>
            </form>
          )}
          <p className="secondary">{editText.instruction}</p>
          {plan.settings && (
            <p className="secondary">{scheduleText.dependencyHint}</p>
          )}
          {plan.settings && !scheduleEditable && (
            <p className="secondary">{scheduleText.missingFields}</p>
          )}
          {activeTask &&
            selectedCount <= 1 &&
            config &&
            scheduleEditable &&
            !parentIds.has(activeTask.id) && (
              <TaskScheduleEditor
                key={JSON.stringify([
                  activeTask.id,
                  activeTask.mode,
                  activeTask.duration,
                  activeTask.start,
                  activeTask.finish,
                  activeTask.deadline,
                  activeTask.fixedStart,
                  activeTask.fixedFinish,
                  activeTask.startNoEarlierThan,
                  activeTask.startNoLaterThan,
                  activeTask.finishNoEarlierThan,
                  activeTask.finishNoLaterThan,
                ])}
                task={activeTask}
                deadlineEditable={Boolean(plan.scheduleFields?.deadline)}
                alapEditable={Boolean(plan.scheduleFields?.mode?.options?.alap)}
                start={
                  schedule?.dates.get(activeTask.id)?.start ?? activeTask.start
                }
                finish={
                  schedule?.dates.get(activeTask.id)?.finish ??
                  activeTask.finish
                }
                calendar={config.calendar}
                language={language}
                disabled={disabled}
                onEdit={(patch) =>
                  wbs.edit({ kind: "schedule", id: activeTask.id, patch })
                }
              />
            )}
          {!repository && <p className="secondary">{editText.setupRequired}</p>}
          {entry && (
            <form
              className="wbs-actions"
              onSubmit={(event) => {
                event.preventDefault();
                saveName();
              }}
            >
              <label htmlFor="wbs-entry">
                {entry.id ? editText.title : editText.addTitle}
              </label>
              <input
                id="wbs-entry"
                ref={entryInput}
                required
                value={entry.value}
                disabled={disabled}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setEntry(undefined);
                }}
                onChange={(event) =>
                  setEntry({ ...entry, value: event.currentTarget.value })
                }
              />
              <button type="submit" disabled={disabled || !entry.value.trim()}>
                {editText.save}
              </button>
              <button type="button" onClick={() => setEntry(undefined)}>
                {editText.cancel}
              </button>
            </form>
          )}
          {removing && (
            <div className="wbs-actions">
              <p>
                {editText.removeFamily(removing.task.title, removing.children)}
              </p>
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  wbs.edit({ kind: "remove", id: removing.task.id });
                  setRemoving(undefined);
                }}
              >
                {editText.remove}
              </button>
              <button type="button" onClick={() => setRemoving(undefined)}>
                {editText.cancel}
              </button>
            </div>
          )}
        </div>
      )}
      <WbsPanel wbs={wbs} language={language} />
      {scheduleNotice && (
        <p role="status" className="notice">
          {scheduleNotice}
        </p>
      )}
      {dependencyError && (
        <p role="alert" className="notice error">
          {dependencyError}
        </p>
      )}
      {wbs.rejectedCycle && (
        <p role="alert" className="notice error">
          {scheduleText.cycle(cyclePath(wbs.rejectedCycle))}
        </p>
      )}
      {schedule && schedule.problems.length > 0 && (
        <ScheduleIssues
          language={language}
          problems={schedule.problems}
          tasks={plan.tasks}
          canConfirm={!disabled && Boolean(plan.scheduleFields?.actualFinish)}
          onSelect={(id) => {
            setSelected(id);
            setDetailId(id);
            const index = tasks.findIndex(({ task }) => task.id === id);
            if (index >= 0)
              virtualizer.scrollToIndex(index, { align: "center" });
            const bar = geometry.bars.get(id);
            if (bar && scroll.current)
              scroll.current.scrollLeft = x(bar.start) - width / 3;
          }}
          onConfirm={(dates) => wbs.edit({ kind: "confirmFinishes", dates })}
        />
      )}
      {detailTask && (
        <TaskDetails
          key={JSON.stringify([
            detailTask.id,
            detailTask.status,
            detailTask.actualFinish,
            detailTask.progress,
            detailTask.assignees,
          ])}
          task={detailTask}
          language={language}
          store={store}
          today={isoDate(today) ?? ""}
          start={schedule?.dates.get(detailTask.id)?.start ?? detailTask.start}
          progress={schedule?.progress.get(detailTask.id)}
          summary={parentIds.has(detailTask.id)}
          editable={!disabled}
          canTrackProgress={Boolean(plan.scheduleFields?.progress)}
          canWriteActualFinish={Boolean(plan.scheduleFields?.actualFinish)}
          onEdit={(patch) =>
            wbs.edit({ kind: "schedule", id: detailTask.id, patch })
          }
          onClose={() => setDetailId(undefined)}
        />
      )}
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
              style={layoutStyle}
            >
              <thead className="table-header">
                {table.getHeaderGroups().map((group) => (
                  <tr className="table-row" key={group.id} aria-rowindex={1}>
                    {group.headers.map((header) => (
                      <th
                        scope="col"
                        key={header.id}
                        data-column={header.column.id}
                      >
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
                      className={`table-row task-row${row.original.task.status === "cancelled" ? " cancelled-task" : ""}${detailId === row.original.task.id ? " detailed-task" : ""}`}
                      key={row.original.task.id}
                      style={{ top: index * rowHeight }}
                      onDragOver={
                        editing
                          ? (event) => {
                              if (
                                !disabled &&
                                dragged.current &&
                                dragged.current !== row.original.task.id
                              ) {
                                event.preventDefault();
                                event.dataTransfer.dropEffect = "move";
                              }
                            }
                          : undefined
                      }
                      onDrop={
                        editing
                          ? (event) => {
                              const id = dragged.current;
                              const target = row.original.task;
                              if (!id || disabled) return;
                              event.preventDefault();
                              const bounds =
                                event.currentTarget.getBoundingClientRect();
                              const where =
                                event.clientX - bounds.left > 170
                                  ? "child"
                                  : event.clientY <
                                      bounds.top + bounds.height / 2
                                    ? "before"
                                    : "after";
                              wbs.edit({
                                kind: "move",
                                id,
                                target: target.id,
                                where,
                              });
                              dragged.current = undefined;
                            }
                          : undefined
                      }
                    >
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} data-column={cell.column.id}>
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
                  onPointerCancel={() => {
                    ganttDrag.current = undefined;
                  }}
                  onPointerDown={(event) => {
                    if (
                      event.button !== 0 ||
                      disabled ||
                      !editing ||
                      !(event.target instanceof SVGElement)
                    )
                      return;
                    const { task, gesture } = event.target.dataset;
                    if (
                      !task ||
                      (gesture !== "move" &&
                        gesture !== "resize" &&
                        gesture !== "link")
                    )
                      return;
                    ganttDrag.current = {
                      id: task,
                      x: event.clientX,
                      kind: gesture,
                    };
                    event.currentTarget.setPointerCapture(event.pointerId);
                    event.preventDefault();
                  }}
                  onPointerUp={(event) => {
                    const bounds = event.currentTarget.getBoundingClientRect();
                    finishGanttDrag(
                      event.clientX,
                      firstRow +
                        Math.floor((event.clientY - bounds.top) / rowHeight),
                      left + event.clientX - bounds.left,
                    );
                  }}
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
                  {geometry.arrows.flatMap(({ from, to, type }) => {
                    if (
                      Math.min(from.row, to.row) >= endRow ||
                      Math.max(from.row, to.row) < firstRow
                    )
                      return [];
                    const startSide = type[0] === "S" ? -1 : 1;
                    const finishSide = type[1] === "S" ? -1 : 1;
                    const start =
                      x(startSide < 0 ? from.start : from.finish + 1) - left;
                    const finish =
                      x(finishSide < 0 ? to.start : to.finish + 1) - left;
                    const turn = start + startSide * 10;
                    const target = finish + finishSide * 10;
                    if (
                      Math.max(start, turn, finish, target) < 0 ||
                      Math.min(start, turn, finish, target) > width
                    )
                      return [];
                    const route =
                      startSide === -finishSide &&
                      (target - turn) * startSide >= 0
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
                    const start = x(bar.start) - left;
                    const finish = x(bar.finish + 1) - left;
                    const milestone = schedule?.dates.get(task.id)?.milestone;
                    const laidOut = schedule?.dates.get(task.id);
                    const barLabel =
                      task.status === "completed"
                        ? `${task.title} · ${tracking.actualFinish} ${laidOut?.finish ?? "—"}`
                        : task.title;
                    const slack = schedule?.slack.get(task.id);
                    const barClass = `task-bar${slack !== undefined && slack <= 0 ? " critical-bar" : ""}`;
                    const milestoneX = finish - dayWidth / 2;
                    const draggable = Boolean(
                      editing &&
                        scheduleEditable &&
                        !disabled &&
                        !parentIds.has(task.id) &&
                        !task.status &&
                        (task.progress ?? 0) < 1 &&
                        !task.fixedStart &&
                        !task.fixedFinish &&
                        (taskMode(task) === "manual" ||
                          !keepsStoredDates(task)),
                    );
                    const linkable =
                      editing &&
                      !disabled &&
                      plan.scheduleFields?.dependencyText;
                    return [
                      <g key={task.id}>
                        {milestone ? (
                          <rect
                            className={`${barClass} milestone`}
                            data-task={task.id}
                            data-gesture={draggable ? "move" : undefined}
                            x={milestoneX - 6}
                            y={y(index) - 6}
                            width={12}
                            height={12}
                            transform={`rotate(45 ${milestoneX} ${y(index)})`}
                          >
                            <title>
                              {barLabel} · {scheduleText.milestone}
                            </title>
                          </rect>
                        ) : (
                          <rect
                            className={`${barClass}${depth ? " child-bar" : ""}`}
                            data-task={task.id}
                            data-gesture={draggable ? "move" : undefined}
                            x={start}
                            y={y(index) - 8}
                            rx={4}
                            width={finish - start}
                            height={16}
                          >
                            <title>{barLabel}</title>
                          </rect>
                        )}
                        {draggable && (
                          <rect
                            className="resize-handle"
                            data-task={task.id}
                            data-gesture="resize"
                            x={finish - 5}
                            y={y(index) - 8}
                            width={5}
                            height={16}
                          />
                        )}
                        {linkable && (
                          <circle
                            className="link-handle"
                            data-task={task.id}
                            data-gesture="link"
                            cx={finish + 5}
                            cy={y(index)}
                            r={5}
                          />
                        )}
                      </g>,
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
