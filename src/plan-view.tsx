import {
  type Cell,
  createColumnHelper,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ColumnSettings } from "./column-settings";
import { CommandPalette } from "./command-palette";
import { type Language, messages } from "./messages";
import { PlanExport } from "./plan-export";
import { isoDate } from "./dates";
import { settingsLocation } from "./github";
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
  shownDates,
  taskDependencies,
  taskMode,
} from "./schedule";
import { dependencyPatch } from "./schedule-fields";
import { DependencyEditor } from "./dependency-editor";
import {
  type DragBlock,
  dragBlock,
  type DragKind,
  linkBlock,
  linkPatch,
  movedBars,
  previewDrag,
} from "./gantt-drag";
import { ganttMessages, GanttTip } from "./gantt-tip";
import {
  CalendarEditor,
  parsePredecessors,
  PredecessorInput,
  scheduleMessages,
  TaskScheduleEditor,
} from "./schedule-view";
import { ScheduleIssues, TaskDetails, trackingMessages } from "./tracking-view";
import { useWbs } from "./use-wbs";
import {
  RemoveDialog,
  shortcuts,
  TableHelp,
  type TaskCommand,
  TaskMenu,
  TaskNameInput,
} from "./task-table";
import { copyTasks, editTasks, families } from "./wbs";
import { ApplyDialog } from "./apply-dialog";
import { WbsPanel } from "./wbs-panel";
import { wbsMessages } from "./wbs-messages";
import { dayWidths, localToday, type Scale, ticks, timeline } from "./timeline";

const rowHeight = 38;
const headerHeight = 54;
// Shown in the table while a new task is being named. It is not part of the plan.
const newRowId = "new-task-row";
const column = createColumnHelper<TaskRow>();
const scales = ["day", "week", "month"] as const;

function issueUrl({ repository, number }: Task) {
  const path = repository.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${path}/issues/${number}`;
}

// Column definitions change on every render. Calling the renderer directly,
// unlike flexRender, keeps the cell's elements and their focus.
function renderCell(cell: Cell<TaskRow, unknown>) {
  const render = cell.column.columnDef.cell;
  return typeof render === "function" ? render(cell.getContext()) : render;
}

type ChartPoint = {
  x: number;
  row: number;
  /** Viewport positions of the chart's top edge and the pointer. */
  top: number;
  clientX: number;
  clientY: number;
};

type GanttDrag = {
  id: string;
  gesture: DragKind | "link" | "blocked";
  pointer: number;
  /** Where the drag began, in chart pixels, so scrolling keeps the distance. */
  from: number;
  at: ChartPoint;
  reason?: DragBlock;
};

const tipAt = ({ at }: GanttDrag) => ({ x: at.clientX, y: at.clientY });

type Props = {
  plan: Plan;
  store: PlanStore;
  language: Language;
  headingRef: RefObject<HTMLHeadingElement | null>;
  setupSaved: boolean;
  cached: boolean;
  onSetup: () => void;
  paletteOpen: boolean;
  onClosePalette: () => void;
};

export function PlanView({
  plan: opened,
  store,
  language,
  headingRef,
  setupSaved,
  cached,
  onSetup,
  paletteOpen,
  onClosePalette,
}: Props) {
  const text = messages[language];
  const editText = wbsMessages[language];
  const scheduleText = scheduleMessages[language];
  const tracking = trackingMessages[language];
  const ganttText = ganttMessages[language];
  const wbs = useWbs(opened, store);
  const plan = wbs.plan;
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [exportKind, setExportKind] = useState<"print" | "svg">();
  const [calendarOpen, setCalendarOpen] = useState(false);
  const calendarWasOpen = useRef(false);
  const calendarButton = useRef<HTMLButtonElement>(null);
  const [calendarPreview, setCalendarPreview] =
    useState<Pick<PlanSettings, "calendar" | "anchor">>();
  const [scheduleNotice, setScheduleNotice] = useState<{
    id: string;
    text: string;
  }>();
  const [dependencyError, setDependencyError] = useState<string>();
  // The ref serves pointer events that arrive before the next render.
  const ganttDrag = useRef<GanttDrag | undefined>(undefined);
  const [activeDrag, setActiveDrag] = useState<GanttDrag>();
  const changeGanttDrag = useCallback((drag?: GanttDrag) => {
    ganttDrag.current = drag;
    setActiveDrag(drag);
  }, []);
  const dragging = activeDrag !== undefined;
  useEffect(() => {
    if (!dragging) return;
    const cancel = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      changeGanttDrag(undefined);
    };
    window.addEventListener("keydown", cancel, true);
    return () => window.removeEventListener("keydown", cancel, true);
  }, [dragging, changeGanttDrag]);
  const [selected, setSelected] = useState<string>();
  const [selection, setSelection] = useState<Set<string>>();
  const selectionAnchor = useRef<string | undefined>(undefined);
  const [clipboard, setClipboard] = useState<Task[]>([]);
  const [bulkDuration, setBulkDuration] = useState(false);
  const [detailId, setDetailId] = useState<string>();
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const focusDetail = useRef<"open" | "saved" | undefined>(undefined);
  const [editingPredecessors, setEditingPredecessors] = useState(false);
  const [openEntry, setEntry] = useState<{ id?: string; after?: string }>();
  const entryText = useRef("");
  const [removing, setRemoving] = useState<{
    ids: ReadonlySet<string>;
    message: string;
  }>();
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [tabLeaves, setTabLeaves] = useState(false);
  const [tableNotice, setTableNotice] = useState<string>();
  const focusTask = useRef<{ id: string; predecessor?: boolean } | undefined>(
    undefined,
  );
  const rowFocused = useRef(false);
  const restoringFocus = useRef(false);
  const lastSelectedIndex = useRef(0);
  const beforeTable = useRef<HTMLSpanElement>(null);
  const afterTable = useRef<HTMLSpanElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const dragged = useRef<string | undefined>(undefined);
  const repository = plan.settings?.config.defaultRepository;
  const config = calendarPreview ?? plan.settings?.config;
  const cannotReview =
    wbs.applying ||
    !wbs.editable ||
    wbs.draft.conflicts.length > 0 ||
    calendarOpen;
  const applyDialogOpen = wbs.reviewing || wbs.discard !== undefined;
  const disabled = cannotReview || applyDialogOpen;
  const applyDialogWasOpen = useRef(false);
  useLayoutEffect(() => {
    // The button that opened the dialog can disappear after applying or discarding.
    if (
      applyDialogWasOpen.current &&
      !applyDialogOpen &&
      (!document.activeElement || document.activeElement === document.body)
    )
      headingRef.current?.focus({ preventScroll: true });
    applyDialogWasOpen.current = applyDialogOpen;
  }, [applyDialogOpen, headingRef]);
  const findTask = (id?: string) =>
    id ? plan.tasks.get(wbs.issueIds.get(id) ?? id) : undefined;
  // Applying a new task replaces its ID, so row keys keep the original one.
  const rowKeys = useMemo(
    () => new Map([...wbs.issueIds].map(([draft, issue]) => [issue, draft])),
    [wbs.issueIds],
  );
  const activeTask = findTask(selected);
  const selectedIds = new Set(
    [...(selection ?? [selected])].flatMap((id) => findTask(id)?.id ?? []),
  );
  const selectedCount = selectedIds.size;
  const [onlyId] = selectedIds;
  const singleTask = selectedCount === 1 ? plan.tasks.get(onlyId) : undefined;
  const entry =
    wbs.editable && openEntry && (!openEntry.id || findTask(openEntry.id))
      ? openEntry
      : undefined;
  const adding = Boolean(entry && !entry.id);
  const addAfter = findTask(entry?.after)?.id;
  const scheduleEditable = hasScheduleFields(plan.scheduleFields);
  const detailTask = findTask(detailId);

  const sharedFile = settingsLocation(plan);

  useLayoutEffect(() => {
    // Saving or canceling removes the button that had focus.
    if (
      calendarWasOpen.current &&
      !calendarOpen &&
      (!document.activeElement || document.activeElement === document.body)
    )
      calendarButton.current?.focus();
    calendarWasOpen.current = calendarOpen;
  }, [calendarOpen]);

  function closeCalendar() {
    setCalendarOpen(false);
    setCalendarPreview(undefined);
  }

  function openDetail(id?: string) {
    if (!id) return;
    setDetailId(id);
    focusTask.current = undefined;
    focusDetail.current = "open";
  }

  useLayoutEffect(() => {
    if (!focusDetail.current || !detailHeading.current) return;
    if (menu || removing || paletteOpen) return;
    // Saving replaces the form, so the button that had focus is gone.
    if (
      focusDetail.current === "open" ||
      !document.activeElement ||
      document.activeElement === document.body
    )
      detailHeading.current.focus({
        preventScroll: focusDetail.current === "saved",
      });
    focusDetail.current = undefined;
  });

  useLayoutEffect(() => {
    const target = focusTask.current;
    if (!target || entry || menu || removing || paletteOpen) return;
    const index = tasks.findIndex(({ task }) => task.id === target.id);
    if (index < 0) {
      focusTask.current = undefined;
      return;
    }
    virtualizer.scrollToIndex(index);
    const button = [
      ...(tablePane.current?.querySelectorAll<HTMLElement>("[data-wbs-task]") ??
        []),
    ].find((element) => element.dataset.wbsTask === target.id);
    // An off-screen row renders after the scroll above, then this runs again.
    if (!button) return;
    const input = target.predecessor
      ? button.closest("tr")?.querySelector<HTMLElement>(".predecessor-input")
      : undefined;
    restoringFocus.current = true;
    (input ?? button).focus({ preventScroll: true });
    restoringFocus.current = false;
    focusTask.current = undefined;
  });

  function refuse(reason: string) {
    setTableNotice(reason);
    return false;
  }

  function beginName(task?: Task, adding = false) {
    if (adding && !repository) return;
    if (disabled) {
      refuse(editText.blocked);
      return;
    }
    if (task) selectTask(task.id);
    entryText.current = adding ? "" : (task?.title ?? "");
    setEntry(adding ? { after: task?.id } : { id: task?.id });
    const index = adding
      ? tasks.findIndex(({ task: row }) => row.id === task?.id)
      : -1;
    if (adding) virtualizer.scrollToIndex(index < 0 ? tasks.length : index + 1);
  }

  function saveName(by: "enter" | "blur") {
    if (!entry) return;
    const title = entryText.current.trim();
    const renamed = findTask(entry.id);
    const keepFocus = (id?: string) => {
      if (by === "enter" && id) focusTask.current = { id };
    };
    if (!title || title === renamed?.title) {
      setEntry(undefined);
      keepFocus(renamed?.id ?? addAfter);
      return;
    }
    if (disabled) {
      refuse(editText.blocked);
      return;
    }
    if (renamed) {
      if (!wbs.edit({ kind: "rename", id: renamed.id, title })) return;
      setEntry(undefined);
      keepFocus(renamed.id);
      return;
    }
    if (!repository) return;
    const task = {
      id: `draft-${crypto.randomUUID()}`,
      number: 0,
      title,
      repository,
      parent: findTask(findTask(addAfter)?.parent)?.id,
      blockedBy: [],
      mode:
        config?.anchor.direction === "from-finish" &&
        plan.scheduleFields?.mode?.options?.alap
          ? ("alap" as const)
          : undefined,
    };
    if (!wbs.edit({ kind: "add", task, after: addAfter })) return;
    selectTask(task.id);
    entryText.current = "";
    setEntry(by === "enter" ? { after: task.id } : undefined);
  }

  function cancelName() {
    const id = findTask(entry?.id)?.id ?? addAfter;
    setEntry(undefined);
    if (id) focusTask.current = { id };
  }

  function moveTask(task: Task, kind: "up" | "down" | "indent" | "outdent") {
    if (disabled) return refuse(editText.blocked);
    const action = { kind, id: task.id };
    const tasks = wbs.draft.tasks;
    if (editTasks(tasks, action) === tasks) return refuse(editText.cannotMove);
    focusTask.current = { id: task.id };
    return wbs.edit(action);
  }

  function requestRemoval(ids: ReadonlySet<string>) {
    if (disabled) {
      refuse(editText.blocked);
      return;
    }
    const children = families(wbs.draft.tasks, ids).size - ids.size;
    if (!children) {
      removeTasks(ids);
      return;
    }
    const [id] = ids;
    setRemoving({
      ids,
      message:
        ids.size > 1
          ? editText.removeFamilies(ids.size, children)
          : editText.removeFamily(plan.tasks.get(id)?.title ?? id, children),
    });
  }

  function removeTasks(ids: ReadonlySet<string>) {
    const removed = families(wbs.draft.tasks, ids);
    const first = planRows.findIndex(({ task }) => removed.has(task.id));
    const next =
      planRows.slice(first).find(({ task }) => !removed.has(task.id)) ??
      planRows[first - 1];
    if (!wbs.edit({ kind: "remove", ids })) return;
    selectTask(next?.task.id);
    if (next) focusTask.current = { id: next.task.id };
    else addButton.current?.focus();
    setTableNotice(
      [
        editText.removed(removed.size),
        editText.issueKept,
        wbs.applyMode === "automatic"
          ? editText.appliesAutomatically
          : editText.notApplied,
      ].join(" "),
    );
  }

  function taskShortcut(event: KeyboardEvent<HTMLButtonElement>, task: Task) {
    const { key, shiftKey, altKey } = event;
    const command = event.metaKey || event.ctrlKey;
    if (["Shift", "Alt", "Control", "Meta"].includes(key)) return;
    setTableNotice(undefined);
    if (key === "Escape") {
      setTabLeaves(true);
      return;
    }
    if (key === "Tab" && tabLeaves) {
      // The browser continues from this marker, past the rest of the table.
      (shiftKey ? beforeTable : afterTable).current?.focus({
        preventScroll: true,
      });
      return;
    }
    setTabLeaves(false);
    const direction = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0;
    if (direction && !altKey) {
      const index = tasks.findIndex(({ task: row }) => row.id === task.id);
      const next = tasks[index + direction]?.task.id;
      if (next) {
        event.preventDefault();
        if (shiftKey) extendSelection(next, task.id);
        else selectTask(next);
        focusTask.current = { id: next };
      }
      return;
    }
    const single = () => {
      if (selectedCount > 1 && selectedIds.has(task.id))
        return refuse(editText.selectOne);
      if (!selectedIds.has(task.id)) selectTask(task.id);
      return true;
    };
    if (key === "Tab" && !command && !altKey) {
      event.preventDefault();
      if (single()) moveTask(task, shiftKey ? "outdent" : "indent");
    } else if (direction) {
      event.preventDefault();
      if (single()) moveTask(task, direction < 0 ? "up" : "down");
    } else if ((key === "Enter" && command) || key === "F2") {
      event.preventDefault();
      if (single()) beginName(task);
    } else if (key === "Enter" && !shiftKey && !altKey && repository) {
      event.preventDefault();
      beginName(task, true);
    } else if ((key === "Delete" || key === "Backspace") && !command) {
      event.preventDefault();
      requestRemoval(
        selectedIds.has(task.id) ? selectedIds : new Set([task.id]),
      );
    } else if (key === "ContextMenu" || (key === "F10" && shiftKey)) {
      event.preventDefault();
      openMenu(event.currentTarget, task.id);
    }
  }

  function selectTask(id?: string) {
    setSelected(id);
    setSelection(undefined);
    setTableNotice(undefined);
    setBulkDuration(false);
    selectionAnchor.current = id;
  }

  function clickTask(event: MouseEvent, id: string) {
    focusTask.current = { id };
    if (event.shiftKey) {
      extendSelection(id, id);
      return;
    }
    if (!event.metaKey && !event.ctrlKey) {
      selectTask(id);
      return;
    }
    const next = new Set(selectedIds);
    if (!next.delete(id)) next.add(id);
    setSelected(id);
    setSelection(next);
    selectionAnchor.current = id;
  }

  function openMenu(from: Element, id?: string) {
    if (id && !selectedIds.has(id)) selectTask(id);
    const { left, bottom } = from.getBoundingClientRect();
    setMenu({ x: left, y: bottom });
  }

  function extendSelection(id: string, fallback: string) {
    const position = (id?: string) => {
      const target = findTask(id)?.id;
      return planRows.findIndex(({ task }) => task.id === target);
    };
    const first = position(selectionAnchor.current ?? fallback);
    const last = position(id);
    if (first < 0 || last < 0) return;
    selectionAnchor.current = planRows[first].task.id;
    setSelected(id);
    setSelection(
      new Set(
        planRows
          .slice(Math.min(first, last), Math.max(first, last) + 1)
          .map(({ task }) => task.id),
      ),
    );
  }

  function copySelection() {
    setClipboard(
      planRows.flatMap(({ task }) => {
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
      findTask(activeTask?.parent)?.id,
    );
    if (wbs.edit({ kind: "paste", tasks: pasted, after: activeTask?.id })) {
      setSelection(new Set(pasted.map(({ id }) => id)));
      setSelected(pasted[0].id);
      selectionAnchor.current = pasted[0].id;
      focusTask.current = { id: pasted[0].id };
    }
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
  const tasks = useMemo(() => {
    const shown = adding
      ? new Map(
          editTasks([...plan.tasks.values()], {
            kind: "add",
            after: addAfter,
            task: {
              id: newRowId,
              number: 0,
              title: "",
              repository: "",
              parent: plan.tasks.get(addAfter ?? "")?.parent,
              blockedBy: [],
            },
          }).map((task) => [task.id, task]),
        )
      : plan.tasks;
    return orderTasks(shown).map((row) => ({
      ...row,
      task: {
        ...row.task,
        ...shownDates(row.task, schedule, config?.anchor.date),
      },
    }));
  }, [plan.tasks, config, schedule, adding, addAfter]);
  const planRows = useMemo(
    () => tasks.filter(({ task }) => task.id !== newRowId),
    [tasks],
  );
  useLayoutEffect(() => {
    if (!selected) return;
    const index = planRows.findIndex(({ task }) => task.id === activeTask?.id);
    if (index >= 0) {
      lastSelectedIndex.current = index;
      return;
    }
    const next =
      planRows[Math.min(lastSelectedIndex.current, planRows.length - 1)]?.task
        .id;
    setSelected(next);
    setSelection(undefined);
    if (rowFocused.current && next) focusTask.current = { id: next };
  }, [planRows, selected, activeTask]);

  const taskIdsByWbs = useMemo(
    () => new Map(planRows.map(({ wbs, task }) => [wbs, task.id])),
    [planRows],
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
    const patch = dependencyPatch(
      task,
      [...external, ...dependencies],
      plan.tasks,
    );
    if (!patch) {
      setDependencyError(scheduleText.dependencyLimit);
      return false;
    }
    setDependencyError(undefined);
    return wbs.edit({
      kind: "schedule",
      id: task.id,
      patch,
    });
  }

  const chartPoint = (event: PointerEvent<SVGSVGElement>): ChartPoint => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: left + event.clientX - bounds.left,
      row: firstRow + Math.floor((event.clientY - bounds.top) / rowHeight),
      top: bounds.top,
      clientX: event.clientX,
      clientY: event.clientY,
    };
  };

  function barAt(point: ChartPoint) {
    const id = tasks[point.row]?.task.id;
    const bar = geometry.bars.get(id);
    return bar &&
      point.x >= x(bar.start) - 6 &&
      point.x <= x(bar.finish + 1) + 6
      ? id
      : undefined;
  }

  const dragDays = ({ from, at }: GanttDrag) =>
    Math.round((at.x - from) / dayWidth);

  const dragResult = useCallback(
    (id: string, kind: DragKind, delta: number) =>
      delta && config
        ? previewDrag({
            tasks: plan.tasks,
            config,
            bars: geometry.bars,
            id,
            kind,
            delta,
          })
        : undefined,
    [plan.tasks, config, geometry],
  );

  function finishGanttDrag(point: ChartPoint) {
    const current = ganttDrag.current;
    changeGanttDrag(undefined);
    if (!current || disabled || !config) return;
    setScheduleNotice(undefined);
    const drag = { ...current, at: point };
    const task = plan.tasks.get(drag.id);
    if (!task || drag.gesture === "blocked") return;
    if (drag.gesture === "link") {
      const to = plan.tasks.get(barAt(point) ?? "");
      if (
        !to ||
        linkBlock(plan.tasks, config.calendar, { from: task.id })(to.id)
      )
        return;
      updateDependencies(to, [
        ...taskDependencies(to).filter(({ from }) => plan.tasks.has(from)),
        { from: task.id, type: "FS", lag: 0 },
      ]);
      return;
    }
    const result = dragResult(drag.id, drag.gesture, dragDays(drag));
    if (!result) return;
    const { startNoEarlierThan } = result.patch;
    if (
      wbs.edit({ kind: "schedule", id: task.id, patch: result.patch }) &&
      startNoEarlierThan
    )
      setScheduleNotice({
        id: task.id,
        text: [
          scheduleText.lowerBound(startNoEarlierThan),
          ...result.reasons.map((reason) => ganttText.reason[reason]),
        ].join(" "),
      });
  }

  // Keep the last calculation while the pointer stays on the same day or bar.
  const drag = disabled ? undefined : activeDrag;
  const dragDelta =
    drag && drag.gesture !== "link" && drag.gesture !== "blocked"
      ? dragDays(drag)
      : 0;
  const dragId = drag?.id;
  const dragKind =
    drag?.gesture === "move" || drag?.gesture === "resize"
      ? drag.gesture
      : undefined;
  const dragPreview = useMemo(
    () =>
      dragId && dragKind ? dragResult(dragId, dragKind, dragDelta) : undefined,
    [dragResult, dragId, dragKind, dragDelta],
  );
  const linkFrom = drag?.gesture === "link" ? drag.id : undefined;
  const linkBlocked = useMemo(
    () =>
      linkFrom && config
        ? linkBlock(plan.tasks, config.calendar, { from: linkFrom })
        : undefined,
    [linkFrom, plan.tasks, config],
  );
  const linkTarget = drag && linkFrom ? barAt(drag.at) : undefined;
  const linkReason = linkTarget ? linkBlocked?.(linkTarget) : undefined;
  const linkMoves = useMemo(() => {
    const to = plan.tasks.get(linkTarget ?? "");
    const patch =
      to && linkFrom && !linkReason
        ? linkPatch(plan.tasks, linkFrom, to)
        : undefined;
    return to && patch && config
      ? movedBars(plan.tasks, config, geometry.bars, to.id, patch).moved
      : undefined;
  }, [plan.tasks, config, geometry, linkFrom, linkTarget, linkReason]);
  const movedPreview = dragPreview?.moved ?? linkMoves;
  const linkSource = linkFrom ? geometry.bars.get(linkFrom) : undefined;

  function dragTip() {
    if (!drag) return null;
    const task = plan.tasks.get(drag.id);
    const bar = geometry.bars.get(
      drag.gesture === "link" ? (linkTarget ?? "") : drag.id,
    );
    if (!task) return null;
    const dates = (start?: string, finish?: string) =>
      start && finish ? <p>{ganttText.dates(start, finish)}</p> : null;
    const others = (id: string) => {
      const count = [...(movedPreview?.keys() ?? [])].filter(
        (moved) => moved !== id,
      ).length;
      return count > 0 && <p>{ganttText.others(count)}</p>;
    };
    if (drag.gesture === "blocked")
      return (
        <GanttTip at={tipAt(drag)} title={task.title} blocked>
          <p>{drag.reason && ganttText.block[drag.reason]}</p>
        </GanttTip>
      );
    if (drag.gesture === "link") {
      const target = plan.tasks.get(linkTarget ?? "");
      const next = linkMoves?.get(linkTarget ?? "") ?? bar;
      return (
        <GanttTip
          at={tipAt(drag)}
          title={
            target && !linkReason
              ? ganttText.link(task.title, target.title)
              : (target?.title ?? task.title)
          }
          blocked={Boolean(linkReason)}
        >
          {!target && <p>{ganttText.chooseTarget}</p>}
          {linkReason && <p>{ganttText.linkBlock[linkReason]}</p>}
          {target && !linkReason && (
            <>
              {dates(isoDate(next?.start), isoDate(next?.finish))}
              {others(target.id)}
            </>
          )}
          <p className="secondary">{ganttText.escape}</p>
        </GanttTip>
      );
    }
    const refused = dragDelta !== 0 && !dragPreview;
    return (
      <GanttTip at={tipAt(drag)} title={task.title} blocked={refused}>
        {refused ? (
          <p>{ganttText.outOfRange}</p>
        ) : (
          dates(
            dragPreview?.start ?? isoDate(bar?.start),
            dragPreview?.finish ?? isoDate(bar?.finish),
          )
        )}
        {dragPreview?.patch.duration !== undefined && (
          <p>{ganttText.duration(dragPreview.patch.duration)}</p>
        )}
        {dragPreview?.reasons.map((reason) => (
          <p key={reason}>{ganttText.reason[reason]}</p>
        ))}
        {others(task.id)}
        <p className="secondary">{ganttText.escape}</p>
      </GanttTip>
    );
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
        const indentation = {
          paddingInlineStart: Math.min(row.original.depth, 8) * 13,
        };
        const isNew = task.id === newRowId;
        if (entry && (isNew || task.id === findTask(entry.id)?.id))
          return (
            <TaskNameInput
              key={isNew ? `after:${entry.after ?? ""}` : task.id}
              value={entryText}
              label={isNew ? editText.addTitle : editText.title}
              style={{ marginInlineStart: indentation.paddingInlineStart }}
              onSave={saveName}
              onCancel={cancelName}
            />
          );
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
            onClick={() => openDetail(task.id)}
          >
            …
          </button>
        );
        if (wbs.editable) {
          return (
            <>
              <button
                type="button"
                className="task-details-button"
                aria-label={`${editText.rowActions} · ${task.title}`}
                aria-haspopup="menu"
                title={editText.rowActions}
                tabIndex={row.index === tabStop ? 0 : -1}
                onClick={(event) => openMenu(event.currentTarget, task.id)}
              >
                …
              </button>
              {fixed}
              <button
                className="task-edit"
                data-wbs-task={task.id}
                type="button"
                aria-pressed={selectedIds.has(task.id)}
                aria-describedby="table-hint"
                tabIndex={row.index === tabStop ? 0 : -1}
                draggable={!disabled}
                style={indentation}
                onFocus={(event) => {
                  rowFocused.current = true;
                  // Pressing the mouse focuses first; the click then selects.
                  if (
                    !restoringFocus.current &&
                    !event.currentTarget.matches(":active") &&
                    !selectedIds.has(task.id)
                  )
                    selectTask(task.id);
                }}
                onBlur={() => {
                  rowFocused.current = false;
                  setTabLeaves(false);
                }}
                onClick={(event) => clickTask(event, task.id)}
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
        const label = `${task.repository}#${task.number}`;
        return (
          <>
            {details}
            {fixed}
            <a
              className="task-link"
              href={issueUrl(task)}
              target="_blank"
              rel="noreferrer"
              title={`${task.title} · ${label}`}
              style={indentation}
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
              if (
                !wbs.editable ||
                !plan.scheduleFields?.dependencyText ||
                task.id === newRowId
              )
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
                  tabStop={row.index === tabStop}
                  hint={scheduleText.dependencyHint}
                  onActive={setEditingPredecessors}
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
  const tabStop = (
    visible.find(({ index }) => tasks[index].task.id === activeTask?.id) ??
    visible.find(({ index }) => tasks[index].task.id !== newRowId)
  )?.index;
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
    changeGanttDrag(undefined);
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

  const command = (
    kind: keyof typeof shortcuts,
    disabled: boolean,
    run: () => void,
  ): TaskCommand => ({
    name: editText[kind],
    keys: shortcuts[kind],
    disabled,
    run,
  });
  const addCommand = command("add", disabled || !repository, () =>
    beginName(activeTask, true),
  );
  const undoCommands = [
    command("undo", disabled || !wbs.draft.past.length, () => wbs.undo(false)),
    command("redo", disabled || !wbs.draft.future.length, () => wbs.undo(true)),
  ];
  const durationCommand: TaskCommand = {
    name: editText.bulkDuration,
    disabled: disabled || !canEditDuration,
    run: () => setBulkDuration(true),
  };
  const taskCommands: TaskCommand[] = [
    {
      name: tracking.details,
      disabled: !singleTask,
      run: () => openDetail(singleTask?.id),
    },
    ...(singleTask?.number
      ? [
          {
            name: editText.openOnGitHub,
            href: issueUrl(singleTask),
            run: () =>
              window.open(issueUrl(singleTask), "_blank", "noreferrer"),
          },
        ]
      : []),
    addCommand,
    command("rename", disabled || !singleTask, () => beginName(singleTask)),
    ...(["indent", "outdent", "up", "down"] as const).map((kind) =>
      command(
        kind,
        disabled ||
          !singleTask ||
          editTasks(wbs.draft.tasks, { kind, id: singleTask.id }) ===
            wbs.draft.tasks,
        () => {
          if (singleTask) moveTask(singleTask, kind);
        },
      ),
    ),
    ...(plan.settings && plan.scheduleFields?.dependencyText
      ? [
          {
            name: editText.editPredecessors,
            disabled: disabled || !singleTask,
            run: () => {
              if (wbs.draft.columnLayout?.hidden.includes("predecessor"))
                openDetail(singleTask?.id);
              else if (singleTask)
                focusTask.current = { id: singleTask.id, predecessor: true };
            },
          },
        ]
      : []),
    command("copy", !selectedCount, copySelection),
    command(
      "paste",
      disabled || !repository || !clipboard.length,
      pasteSelection,
    ),
    ...(selectedCount > 1 ? [durationCommand] : []),
    command("remove", disabled || !selectedCount, () =>
      requestRemoval(selectedIds),
    ),
  ];
  const applyStatus = () => {
    const count = wbs.changes.length;
    if (wbs.savingSettings) return scheduleText.savingCalendar;
    if (wbs.applying) return editText.remaining(count);
    const pending = count ? editText.pending(count) : editText.noChanges;
    if (wbs.draft.conflicts.length)
      return `${editText.awaitingConflicts} · ${pending}`;
    if (!count) return pending;
    if (wbs.applyFailed) return `${editText.applyStopped} · ${pending}`;
    if (wbs.waiting) return `${editText.awaitingAutomatic} · ${pending}`;
    return pending;
  };
  const tableHint = () => {
    if (tableNotice) return tableNotice;
    if (entry) return entry.id ? editText.renameHint : editText.addHint;
    if (editingPredecessors) return scheduleText.dependencyHint;
    if (tabLeaves) return editText.tabLeaves;
    if (selectedCount > 1 && !canEditDuration) return editText.bulkCondition;
    return selectedCount ? editText.tabHint : editText.selectHint;
  };

  return (
    <section
      className={plan.settings ? "plan has-schedule" : "plan"}
      aria-labelledby="plan-title"
      data-busy={wbs.applying || undefined}
      onKeyDown={(event) => {
        if (!(event.metaKey || event.ctrlKey) || paletteOpen) return;
        const key = event.key.toLowerCase();
        if (
          !wbs.editable ||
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
          onClose={onClosePalette}
          commands={[
            ...(wbs.editable ? [...taskCommands, ...undoCommands] : []),
            {
              name: editText.review,
              disabled: cannotReview || !wbs.changes.length,
              run: wbs.review,
            },
            {
              name: scheduleText.settings,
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
          <h2 id="plan-title" ref={headingRef} tabIndex={-1}>
            {plan.project.title}
          </h2>
          <p className="secondary">{text.taskCount(planRows.length)}</p>
          {cached && <p role="status">{text.cachedPlan}</p>}
          {sharedFile && (
            <details className="shared-settings">
              <summary>{text.setupShared(sharedFile.repository)}</summary>
              <p className="settings-note">{text.setupSharedScope}</p>
              <a href={sharedFile.url} target="_blank" rel="noreferrer">
                {text.setupSharedFile}
              </a>
            </details>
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
            <details
              className="plan-export-menu"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  event.currentTarget.open = false;
                }
              }}
              onKeyDown={(event) => {
                if (event.key !== "Escape" || !event.currentTarget.open) return;
                event.stopPropagation();
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }}
            >
              <summary>{editText.export}</summary>
              <div className="plan-export-options">
                {(["print", "svg"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={(event) => {
                      const menu = event.currentTarget.closest("details");
                      if (menu) {
                        menu.open = false;
                        menu.querySelector("summary")?.focus();
                      }
                      setExportKind(kind);
                    }}
                  >
                    {kind === "print" ? editText.print : editText.downloadSvg}
                  </button>
                ))}
              </div>
            </details>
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
          rows={planRows}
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
        <ColumnSettings
          columns={tableColumns}
          layout={customColumns}
          language={language}
          disabled={!wbs.canSaveLayout}
          onChange={wbs.setColumnLayout}
        />
      )}
      {plan.settings && (
        <div className="wbs-actions">
          {wbs.editable && (
            <button
              type="button"
              ref={calendarButton}
              disabled={wbs.applying || applyDialogOpen}
              aria-expanded={calendarOpen}
              aria-controls={calendarOpen ? "plan-settings" : undefined}
              onClick={() =>
                calendarOpen ? closeCalendar() : setCalendarOpen(true)
              }
            >
              {scheduleText.settings}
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
          id="plan-settings"
          disabled={wbs.applying || wbs.rateBlocked}
          saving={wbs.savingSettings}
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
            (wbs.applyMode === "manual" || wbs.problem || !wbs.waiting) && (
              <button
                type="button"
                onClick={wbs.review}
                disabled={cannotReview}
              >
                {wbs.problem ? editText.retry : editText.review}
              </button>
            )}
          {(wbs.editable || wbs.changes.length > 0 || wbs.applying) && (
            <p role="status" className="secondary">
              {applyStatus()}
            </p>
          )}
          {wbs.applying &&
            !wbs.savingSettings &&
            !applyDialogOpen &&
            wbs.changes.length > 0 && (
              <p className="secondary">{editText.discardAfterApply}</p>
            )}
        </div>
      )}
      <WbsPanel wbs={wbs} language={language} />
      {applyDialogOpen && <ApplyDialog wbs={wbs} language={language} />}
      {scheduleNotice && (
        <p role="status" className="notice">
          {scheduleNotice.text}{" "}
          <button type="button" onClick={() => openDetail(scheduleNotice.id)}>
            {tracking.details}
          </button>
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
            selectTask(id);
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
          headingRef={detailHeading}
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
          onClose={() => {
            setDetailId(undefined);
            if (wbs.editable) focusTask.current = { id: detailTask.id };
          }}
        />
      )}
      {detailTask &&
        wbs.editable &&
        config &&
        scheduleEditable &&
        !parentIds.has(detailTask.id) && (
          <TaskScheduleEditor
            key={JSON.stringify([
              detailTask.id,
              detailTask.mode,
              detailTask.duration,
              detailTask.start,
              detailTask.finish,
              detailTask.deadline,
              detailTask.fixedStart,
              detailTask.fixedFinish,
              detailTask.startNoEarlierThan,
              detailTask.startNoLaterThan,
              detailTask.finishNoEarlierThan,
              detailTask.finishNoLaterThan,
            ])}
            task={detailTask}
            deadlineEditable={Boolean(plan.scheduleFields?.deadline)}
            alapEditable={Boolean(plan.scheduleFields?.mode?.options?.alap)}
            start={
              schedule?.dates.get(detailTask.id)?.start ?? detailTask.start
            }
            finish={
              schedule?.dates.get(detailTask.id)?.finish ?? detailTask.finish
            }
            calendar={config.calendar}
            language={language}
            disabled={disabled}
            onEdit={(patch) => {
              if (wbs.edit({ kind: "schedule", id: detailTask.id, patch }))
                focusDetail.current = "saved";
            }}
          />
        )}
      {detailTask && config && detailTask.status !== "cancelled" && (
        <DependencyEditor
          key={detailTask.id}
          task={detailTask}
          rows={planRows}
          tasks={plan.tasks}
          calendar={config.calendar}
          language={language}
          editable={
            wbs.editable && Boolean(plan.scheduleFields?.dependencyText)
          }
          disabled={disabled}
          onEdit={(dependencies) =>
            updateDependencies(detailTask, dependencies)
          }
        />
      )}
      {detailTask && wbs.editable && plan.settings && !scheduleEditable && (
        <p className="secondary">{scheduleText.missingFields}</p>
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
      {removing && (
        <RemoveDialog
          message={removing.message}
          language={language}
          automatic={wbs.applyMode === "automatic"}
          disabled={disabled}
          onRemove={() => {
            setRemoving(undefined);
            removeTasks(removing.ids);
          }}
          onClose={() => {
            setRemoving(undefined);
            if (activeTask) focusTask.current = { id: activeTask.id };
          }}
        />
      )}
      {menu && (
        <TaskMenu
          commands={taskCommands}
          label={editText.rowActions}
          at={menu}
          onRun={(command) => {
            setMenu(undefined);
            if (activeTask) focusTask.current = { id: activeTask.id };
            command.run();
          }}
          onClose={(restoreFocus) => {
            setMenu(undefined);
            if (restoreFocus && activeTask)
              focusTask.current = { id: activeTask.id };
          }}
        />
      )}
      {wbs.editable && (
        <div className="table-actions">
          <div className="wbs-actions">
            <button
              ref={addButton}
              type="button"
              disabled={addCommand.disabled}
              onClick={addCommand.run}
            >
              {addCommand.name}
            </button>
            {selectedCount > 0 && (
              <>
                <strong className="selection-label">
                  {singleTask
                    ? editText.selectedTask(singleTask.title)
                    : editText.selected(selectedCount)}
                </strong>
                <button
                  type="button"
                  aria-haspopup="menu"
                  onClick={(event) => openMenu(event.currentTarget)}
                >
                  {editText.rowActions}
                </button>
              </>
            )}
            {selectedCount > 1 && !(bulkDuration && canEditDuration) && (
              <button
                type="button"
                disabled={durationCommand.disabled}
                onClick={durationCommand.run}
              >
                {durationCommand.name}
              </button>
            )}
            {bulkDuration && canEditDuration && (
              <form
                className="wbs-actions"
                onSubmit={(event) => {
                  event.preventDefault();
                  const duration = Number(
                    new FormData(event.currentTarget).get("duration"),
                  );
                  if (
                    wbs.edit({
                      kind: "bulkDuration",
                      ids: selectedIds,
                      duration,
                    })
                  )
                    setBulkDuration(false);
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
            <span className="table-actions-end">
              {undoCommands.map(({ name, keys, disabled, run }) => (
                <button
                  key={name}
                  type="button"
                  disabled={disabled}
                  onClick={run}
                >
                  {name}
                  <kbd>{keys}</kbd>
                </button>
              ))}
              <TableHelp
                language={language}
                dependencies={Boolean(plan.scheduleFields?.dependencyText)}
              />
            </span>
          </div>
          {!repository && <p className="secondary">{editText.setupRequired}</p>}
          <p id="table-hint" className="table-hint secondary" role="status">
            {tableHint()}
          </p>
        </div>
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
            <span ref={beforeTable} className="focus-marker" tabIndex={-1} />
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
                        {String(header.column.columnDef.header)}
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
                      className={`table-row task-row${row.original.task.status === "cancelled" ? " cancelled-task" : ""}${detailId === row.original.task.id ? " detailed-task" : ""}${selectedIds.has(row.original.task.id) ? " selected-task" : ""}`}
                      key={
                        rowKeys.get(row.original.task.id) ??
                        row.original.task.id
                      }
                      style={{ top: index * rowHeight }}
                      onClick={
                        wbs.editable && row.original.task.id !== newRowId
                          ? (event) => {
                              if (
                                event.target instanceof Element &&
                                !event.target.closest("button, input, a")
                              )
                                clickTask(event, row.original.task.id);
                            }
                          : undefined
                      }
                      onContextMenu={
                        wbs.editable && row.original.task.id !== newRowId
                          ? (event) => {
                              if (
                                event.target instanceof Element &&
                                event.target.closest("input")
                              )
                                return;
                              event.preventDefault();
                              const { id } = row.original.task;
                              if (!selectedIds.has(id)) selectTask(id);
                              setMenu({ x: event.clientX, y: event.clientY });
                            }
                          : undefined
                      }
                      onDragOver={
                        wbs.editable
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
                        wbs.editable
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
                          {renderCell(cell)}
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
                  onPointerCancel={() => changeGanttDrag(undefined)}
                  onPointerDown={(event) => {
                    if (
                      event.button !== 0 ||
                      disabled ||
                      !config ||
                      ganttDrag.current ||
                      !(event.target instanceof SVGElement)
                    )
                      return;
                    const { task, gesture } = event.target.dataset;
                    if (
                      !task ||
                      (gesture !== "move" &&
                        gesture !== "resize" &&
                        gesture !== "link" &&
                        gesture !== "blocked")
                    )
                      return;
                    const at = chartPoint(event);
                    const pressed = plan.tasks.get(task);
                    changeGanttDrag({
                      id: task,
                      gesture,
                      pointer: event.pointerId,
                      from: at.x,
                      at,
                      reason:
                        gesture === "blocked" && pressed
                          ? dragBlock(pressed, parentIds.has(task))
                          : undefined,
                    });
                    event.currentTarget.setPointerCapture(event.pointerId);
                    event.preventDefault();
                  }}
                  onPointerMove={(event) => {
                    const current = ganttDrag.current;
                    if (current?.pointer === event.pointerId)
                      changeGanttDrag({ ...current, at: chartPoint(event) });
                  }}
                  onPointerUp={(event) => {
                    if (ganttDrag.current?.pointer === event.pointerId)
                      finishGanttDrag(chartPoint(event));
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
                    const canSchedule = scheduleEditable && !disabled && config;
                    const block = dragBlock(task, parentIds.has(task.id));
                    const draggable = Boolean(canSchedule && !block);
                    const gesture = canSchedule
                      ? block
                        ? "blocked"
                        : "move"
                      : undefined;
                    const barTitle = [
                      barLabel,
                      ...(milestone ? [scheduleText.milestone] : []),
                      ...(canSchedule
                        ? [
                            block
                              ? ganttText.block[block]
                              : ganttText.moveHandle,
                          ]
                        : []),
                    ].join(" · ");
                    const linkable =
                      !disabled &&
                      config &&
                      plan.scheduleFields?.dependencyText;
                    const linkClass =
                      linkBlocked && task.id !== linkFrom
                        ? linkBlocked(task.id)
                          ? " link-blocked"
                          : task.id === linkTarget
                            ? " link-target link-hover"
                            : " link-target"
                        : "";
                    return [
                      <g
                        key={task.id}
                        className={`bar-group${movedPreview?.has(task.id) ? " bar-moving" : ""}${linkClass}`}
                      >
                        {milestone ? (
                          <rect
                            className={`${barClass} milestone`}
                            data-task={task.id}
                            data-gesture={gesture}
                            x={milestoneX - 6}
                            y={y(index) - 6}
                            width={12}
                            height={12}
                            transform={`rotate(45 ${milestoneX} ${y(index)})`}
                          >
                            <title>{barTitle}</title>
                          </rect>
                        ) : (
                          <rect
                            className={`${barClass}${depth ? " child-bar" : ""}`}
                            data-task={task.id}
                            data-gesture={gesture}
                            x={start}
                            y={y(index) - 8}
                            rx={4}
                            width={finish - start}
                            height={16}
                          >
                            <title>{barTitle}</title>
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
                          >
                            <title>{ganttText.resizeHandle}</title>
                          </rect>
                        )}
                        {linkable && (
                          <circle
                            className="link-handle"
                            data-task={task.id}
                            data-gesture="link"
                            cx={finish + 5}
                            cy={y(index)}
                            r={5}
                          >
                            <title>{ganttText.linkHandle}</title>
                          </circle>
                        )}
                      </g>,
                    ];
                  })}
                  {visible.flatMap(({ index }) => {
                    const { id } = tasks[index].task;
                    const bar = movedPreview?.get(id);
                    if (!bar) return [];
                    const start = x(bar.start) - left;
                    const finish = x(bar.finish + 1) - left;
                    const name = `drag-preview${id === drag?.id ? " dragged-bar" : ""}`;
                    const center = finish - dayWidth / 2;
                    return [
                      schedule?.dates.get(id)?.milestone &&
                      bar.start === bar.finish ? (
                        <rect
                          key={id}
                          className={name}
                          data-preview={id}
                          x={center - 6}
                          y={y(index) - 6}
                          width={12}
                          height={12}
                          transform={`rotate(45 ${center} ${y(index)})`}
                        />
                      ) : (
                        <rect
                          key={id}
                          className={name}
                          data-preview={id}
                          x={start}
                          y={y(index) - 8}
                          rx={4}
                          width={finish - start}
                          height={16}
                        />
                      ),
                    ];
                  })}
                  {drag && linkSource && (
                    <line
                      className="link-preview"
                      x1={x(linkSource.finish + 1) + 5 - left}
                      y1={y(linkSource.row)}
                      x2={drag.at.x - left}
                      y2={
                        linkTarget
                          ? y(drag.at.row)
                          : drag.at.clientY - drag.at.top
                      }
                    />
                  )}
                </svg>
              </div>
            </div>
          </div>
          <span ref={afterTable} className="focus-marker" tabIndex={-1} />
          {dragTip()}
        </section>
      )}
    </section>
  );
}
