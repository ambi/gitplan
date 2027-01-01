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
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  type DateField,
  dateBlock,
  dateEdit,
  progressEdit,
} from "./cell-edits";
import { CellInput } from "./cell-input";
import { ColumnSettings } from "./column-settings";
import { type Language, messages } from "./messages";
import { PlanExport } from "./plan-export";
import {
  dateOf,
  dateParts,
  dayNumber,
  type DateStyle,
  formatDate,
  isoDate,
  weekdayOf,
} from "./dates";
import {
  columnTracks,
  contentWidth,
  savedTaskWidth,
  standardTaskWidth,
  textWidth,
} from "./columns";
import { useColumnResize } from "./use-column-resize";
import { HelpButton, type HelpTopic } from "./help-button";
import { HelpDialog, helpMessages } from "./help";
import {
  orderTasks,
  hasScheduleFields,
  type Plan,
  type PlanSettings,
  type PlanStore,
  type Task,
  type TaskRow,
} from "./plan";
import { hasStarted, shownDates, taskDependencies, taskMode } from "./schedule";
import { dependencyPatch } from "./schedule-fields";
import {
  DependencyEditor,
  describeDependency,
  dependencyMessages,
} from "./dependency-editor";
import {
  type Bar,
  type DragBlock,
  dragBlock,
  type DragKind,
  type DragReason,
  linkBlock,
  linkPatch,
  movedBars,
  previewDrag,
} from "./gantt-drag";
import { ganttMessages, GanttTip } from "./gantt-tip";
import { Icon, type IconName } from "./icon";
import { Notice } from "./notice";
import { below, IconButton, MenuButton, type Point, Popup } from "./popup";
import { formatDependencies } from "./predecessors";
import type { RowDrop } from "./row-drag";
import { useRowDrag } from "./use-row-drag";
import {
  CalendarEditor,
  scheduleMessages,
  TaskScheduleEditor,
} from "./schedule-view";
import { ScheduleIssues, TaskDetails, trackingMessages } from "./tracking-view";
import { useWbs } from "./use-wbs";
import {
  ConfirmDialog,
  shortcuts,
  TableHelp,
  type TaskCommand,
  TaskMenu,
  TaskNameInput,
} from "./task-table";
import { copyTasks, editTasks, families } from "./wbs";
import { ApplyDialog } from "./apply-dialog";
import { applyProblem, Conflicts, problemText } from "./wbs-panel";
import {
  AssignmentEditor,
  EffortEditor,
  ResourcePanel,
  resourceTitle,
  Workload,
  workloadTitle,
} from "./resource-view";
import { resourceLoad, withEffortDurations } from "./resource-schedule";
import { LevelingPanel, levelingTitle } from "./leveling-view";
import { scheduleWithLeveling } from "./leveling";
import type { Baseline } from "./baseline";
import {
  BaselinePanel,
  baselineTitle,
  baselineDateLabel,
} from "./baseline-view";
import { wbsMessages } from "./wbs-messages";
import { rowState } from "./row-state";
import {
  dayWidths,
  localToday,
  offDays,
  type Scale,
  ticks,
  timeline,
} from "./timeline";

const rowHeight = 30;
const headerHeight = 40;
const stateIcons = {
  cancelled: "close",
  completed: "done",
  late: "waiting",
  problem: "warning",
} as const;
const levelIndent = 13;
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

/** The panel on the right shows one of these at a time. */
type Panel =
  | "task"
  | "settings"
  | "resources"
  | "workload"
  | "leveling"
  | "baseline"
  | "conflicts";

type Props = {
  plan: Plan;
  store: PlanStore;
  language: Language;
  headingRef: RefObject<HTMLHeadingElement | null>;
  setupSaved: boolean;
  cached: boolean;
  onSetup: () => void;
  onSetupSeen: () => void;
  onBack: () => void;
  /** An error from outside the plan, such as a failed reload. */
  problem?: ReactNode;
  onDismissProblem: () => void;
  /** Settings of the whole app, shown at the end of the last menu. */
  appSettings: ReactNode;
};

export function PlanView({
  plan: opened,
  store,
  language,
  headingRef,
  setupSaved,
  cached,
  onSetup,
  onSetupSeen,
  onBack,
  problem,
  onDismissProblem,
  appSettings,
}: Props) {
  const text = messages[language];
  const editText = wbsMessages[language];
  const scheduleText = scheduleMessages[language];
  const tracking = trackingMessages[language];
  const ganttText = ganttMessages[language];
  const dependencyLabels = dependencyMessages[language];
  const wbs = useWbs(opened, store);
  const plan = wbs.plan;
  const [tool, setTool] = useState<{ kind: "columns" | "keys"; at: Point }>();
  const [help, setHelp] = useState<{ topic?: HelpTopic }>();
  const openHelp = (topic?: HelpTopic) => setHelp({ topic });
  const [exportKind, setExportKind] = useState<"print" | "svg">();
  const [panel, setPanel] = useState<Panel>();
  const [baseline, setBaseline] = useState<Baseline>();
  const calendarOpen = panel === "settings";
  const settingsDirty = useRef(false);
  const changeSettingsDirty = useCallback((dirty: boolean) => {
    settingsDirty.current = dirty;
  }, []);
  const [leavingSettings, setLeavingSettings] = useState<{
    next?: Panel;
    focus: boolean;
  }>();
  const planButton = useRef<HTMLButtonElement>(null);
  const applyButton = useRef<HTMLButtonElement>(null);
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
  const [bulkDuration, setBulkDuration] = useState<Point>();
  const panelHeading = useRef<HTMLHeadingElement>(null);
  // Dialogs keep the focus until they close, so this waits for them.
  const focusNext = useRef<RefObject<HTMLElement | null> | undefined>(
    undefined,
  );
  const [selectedLink, setSelectedLink] = useState<{
    from: string;
    to: string;
    at: Point;
  }>();
  const [predecessorsOf, setPredecessorsOf] = useState<{
    id: string;
    at: Point;
    /** The focus returns to the cell that a key opened. */
    byKey?: boolean;
  }>();
  // Closed messages stay hidden until the same place reports something else.
  const [dismissed, setDismissed] = useState<Record<string, unknown>>({});
  const dismiss = (key: string, value: unknown) =>
    setDismissed((known) => ({ ...known, [key]: value }));
  const [cellEdit, setCellEdit] = useState<{
    id: string;
    field: DateField | "progress";
    initial: string;
  }>();
  const cellText = useRef("");
  // Kept apart from other notices, because selecting another row clears those.
  const [unsaved, setUnsaved] = useState<string>();
  const [openEntry, setEntry] = useState<{ id?: string; after?: string }>();
  const entryText = useRef("");
  const [removing, setRemoving] = useState<{
    ids: ReadonlySet<string>;
    message: string;
  }>();
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [tabLeaves, setTabLeaves] = useState(false);
  const [tableNotice, setTableNotice] = useState<string>();
  const focusTask = useRef<
    { id: string; predecessor?: boolean; cell?: boolean } | undefined
  >(undefined);
  const [, renderForFocus] = useReducer((count: number) => count + 1, 0);
  const rowFocused = useRef(false);
  const restoringFocus = useRef(false);
  const lastSelectedIndex = useRef(0);
  const beforeTable = useRef<HTMLSpanElement>(null);
  const afterTable = useRef<HTMLSpanElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const repository = plan.settings?.config.defaultRepository;
  const config = calendarPreview ?? plan.settings?.config;
  const dragConfig = useMemo(
    () =>
      config
        ? {
            ...config,
            resources: plan.resources,
            delays: plan.leveling?.delays,
          }
        : undefined,
    [config, plan.resources, plan.leveling?.delays],
  );
  const cannotReview =
    wbs.applying ||
    !wbs.editable ||
    wbs.draft.conflicts.length > 0 ||
    calendarOpen;
  const applyDialogOpen = wbs.reviewing || wbs.discard !== undefined;
  const disabled =
    cannotReview || applyDialogOpen || Boolean(wbs.draft.pendingLeveling);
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
  const detailTask =
    panel === "task" && selectedCount === 1 ? singleTask : undefined;

  function showPanel(next?: Panel, focus = false) {
    focusNext.current = next
      ? focus
        ? panelHeading
        : undefined
      : panel === "settings" ||
          panel === "resources" ||
          panel === "workload" ||
          panel === "leveling" ||
          panel === "baseline"
        ? planButton
        : panel === "conflicts"
          ? applyButton
          : undefined;
    if ((panel === "settings" || panel === "resources") && next !== panel) {
      settingsDirty.current = false;
      setCalendarPreview(undefined);
    }
    if (panel === "task" && !next && wbs.editable && activeTask)
      focusTask.current = { id: activeTask.id };
    if (next !== "baseline") setBaseline(undefined);
    if (focusNext.current) focusTask.current = undefined;
    setPanel(next);
  }

  /** Asks first when unsaved plan settings would be lost. */
  function requestPanel(next?: Panel, focus = false) {
    if (
      (panel === "settings" || panel === "resources") &&
      next !== panel &&
      settingsDirty.current
    )
      setLeavingSettings({ next, focus });
    else showPanel(next, focus);
  }

  function openDetail(id?: string) {
    if (!id) return;
    if (selectedCount !== 1 || onlyId !== id) selectTask(id);
    requestPanel("task", true);
  }

  // Conflicts stop every edit, so show them as soon as they appear.
  const conflictCount = wbs.draft.conflicts.length;
  const [knownConflicts, setKnownConflicts] = useState(0);
  if (knownConflicts !== conflictCount) {
    setKnownConflicts(conflictCount);
    if (!knownConflicts && panel !== "settings") setPanel("conflicts");
    if (!conflictCount && panel === "conflicts") setPanel(undefined);
  }

  useLayoutEffect(() => {
    if (menu || removing || leavingSettings) return;
    const target = focusNext.current?.current;
    if (!target) return;
    target.focus({ preventScroll: true });
    focusNext.current = undefined;
  });

  useLayoutEffect(() => {
    const target = focusTask.current;
    if (!target || entry || menu || removing) return;
    const index = tasks.findIndex(({ task }) => task.id === target.id);
    if (index < 0) {
      focusTask.current = undefined;
      return;
    }
    virtualizer.scrollToIndex(index);
    const name = [
      ...(tablePane.current?.querySelectorAll<HTMLElement>("[data-wbs-task]") ??
        []),
    ].find((element) => element.dataset.wbsTask === target.id);
    // An off-screen row renders after the scroll above, then this runs again.
    if (!name) return;
    const predecessorCell = name
      .closest("tr")
      ?.querySelector<HTMLElement>(".predecessor-cell");
    const button = (target.cell && predecessorCell) || name;
    restoringFocus.current = true;
    button.focus({ preventScroll: true });
    restoringFocus.current = false;
    focusTask.current = undefined;
    if (target.predecessor)
      setPredecessorsOf({
        id: target.id,
        at: below(predecessorCell ?? name),
      });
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
    // Input methods for Japanese report the letter only by its position.
    const letter =
      command || shiftKey || altKey
        ? undefined
        : /^[a-z]$/i.test(key)
          ? key.toLowerCase()
          : /^Key([A-Z])$/.exec(event.code)?.[1].toLowerCase();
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
    } else if (letter === "r" || key === "F2") {
      event.preventDefault();
      if (single()) beginName(task);
    } else if (letter === "c") {
      event.preventDefault();
      copySelection();
    } else if (letter === "v") {
      event.preventDefault();
      pasteSelection();
    } else if (
      key === "Enter" &&
      !command &&
      !shiftKey &&
      !altKey &&
      repository
    ) {
      event.preventDefault();
      beginName(task, true);
    } else if (key === " " && !command && !shiftKey && !altKey) {
      event.preventDefault();
      // The focus stays on the row, so the arrow keys show the next task.
      if (single()) requestPanel(panel === "task" ? undefined : "task");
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
    selectionAnchor.current = id;
  }

  function clickTask(event: MouseEvent, id: string) {
    focusTask.current = { id };
    // Clicking the selected row changes nothing else, but must focus it.
    renderForFocus();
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

  /** Clicking a cell edits it, but keeps the usual keys for selecting rows. */
  function clickCell(event: MouseEvent, id: string, open: () => void) {
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      clickTask(event, id);
      return;
    }
    selectTask(id);
    open();
  }

  function saveCell(
    task: Task,
    field: DateField | "progress",
    value: string,
  ): string | undefined {
    if (value === cellEdit?.initial) return undefined;
    if (disabled || !dragConfig) return editText.blocked;
    const schedulePatch = (patch: Partial<Task>) =>
      wbs.edit({ kind: "schedule", id: task.id, patch })
        ? undefined
        : editText.blocked;
    if (field === "progress") {
      const start = schedule?.dates.get(task.id)?.start ?? task.start;
      const patch = progressEdit(task, start, value);
      return patch ? schedulePatch(patch) : tracking.invalidProgress;
    }
    const result = dateEdit({
      tasks: plan.tasks,
      config: dragConfig,
      bars: geometry.bars,
      id: task.id,
      field,
      date: value,
    });
    if ("problem" in result)
      return result.problem === "range"
        ? scheduleText.invalidRange
        : scheduleText.invalidDate;
    const refused = schedulePatch(result.patch);
    if (!refused) noticeSchedule(task.id, result);
    return refused;
  }

  function closeCell(
    { id, field }: { id: string; field: DateField | "progress" },
    label: string,
    by: "key" | "blur",
    refused: boolean,
  ) {
    setCellEdit((current) =>
      current?.id === id && current.field === field ? undefined : current,
    );
    if (by === "key") focusTask.current = { id };
    if (refused) setUnsaved(label);
  }

  /** Tells what a new date did beyond what was asked. */
  function noticeSchedule(
    id: string,
    { patch, reasons }: { patch: Partial<Task>; reasons: DragReason[] },
  ) {
    const { startNoEarlierThan } = patch;
    const text = [
      ...(startNoEarlierThan
        ? [scheduleText.lowerBound(startNoEarlierThan)]
        : []),
      ...reasons.map((reason) => ganttText.reason[reason]),
    ].join(" ");
    setScheduleNotice(text ? { id, text } : undefined);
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

  useEffect(() => {
    // The copy event reaches only the document when no text is selected.
    const copyNames = (event: ClipboardEvent) => {
      const focused = document.activeElement;
      if (
        !focused?.closest(".task-row") ||
        focused.matches("input") ||
        getSelection()?.toString()
      )
        return;
      const names = planRows
        .filter(({ task }) => selectedIds.has(task.id))
        .map(({ task }) => task.title);
      if (!names.length) return;
      event.preventDefault();
      event.clipboardData?.setData("text/plain", names.join("\n"));
    };
    document.addEventListener("copy", copyNames);
    return () => document.removeEventListener("copy", copyNames);
  });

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

  // Kept here as well, because nothing is saved while changes are applied.
  const [chosenScale, setChosenScale] = useState<Scale>();
  const scale = chosenScale ?? wbs.draft.scale ?? "day";
  const [left, setLeft] = useState(0);
  const [width, setWidth] = useState(800);
  const scroll = useRef<HTMLElement>(null);
  const tablePane = useRef<HTMLTableElement>(null);
  const anchor = useRef<number | null>(null);
  const previousScale = useRef<{ first: number; dayWidth: number } | null>(
    null,
  );
  const [today] = useState(() => localToday(new Date()));
  const scheduleTasks = useMemo(
    () => withEffortDurations(plan.tasks, plan.resources),
    [plan.tasks, plan.resources],
  );
  const schedule = useMemo(
    () =>
      config
        ? scheduleWithLeveling(
            plan.tasks,
            config,
            plan.resources,
            wbs.draft.pendingLeveling?.after ?? plan.leveling?.delays,
          )
        : undefined,
    [
      plan.tasks,
      plan.resources,
      plan.leveling,
      config,
      wbs.draft.pendingLeveling,
    ],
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
    return orderTasks(shown).map((row) => {
      const input = scheduleTasks.get(row.task.id) ?? row.task;
      return {
        ...row,
        task: {
          ...row.task,
          duration: input.duration,
          ...shownDates(input, schedule, config?.anchor.date),
        },
      };
    });
  }, [plan.tasks, scheduleTasks, config, schedule, adding, addAfter]);
  const planRows = useMemo(
    () => tasks.filter(({ task }) => task.id !== newRowId),
    [tasks],
  );
  const workload = useMemo(() => {
    if (panel !== "workload" || !plan.resources || !config) return undefined;
    return resourceLoad(
      planRows.map(({ task }) =>
        hasStarted(task) ? (plan.tasks.get(task.id) ?? task) : task,
      ),
      plan.resources,
      config.calendar,
    );
  }, [panel, plan.resources, config, plan.tasks, planRows]);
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
  const baselineDates = useMemo(
    () =>
      new Map(
        (panel === "baseline" ? (baseline?.tasks ?? []) : [])
          .filter(({ id }) => plan.tasks.has(id))
          .map((task) => [task.id, task]),
      ),
    [baseline, panel, plan.tasks],
  );
  const geometry = useMemo(
    () => timeline(tasks, today, baselineDates.values()),
    [tasks, today, baselineDates],
  );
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

  /** Where an arrow meets a bar, or the diamond in the middle of a day. */
  const barEdge = (id: string, bar: Bar, side: 1 | -1) =>
    schedule?.dates.get(id)?.milestone
      ? x(bar.finish + 0.5) + side * 9
      : x(side < 0 ? bar.start : bar.finish + 1);

  const dependenciesIn = (task: Task) =>
    taskDependencies(task).filter(({ from }) => plan.tasks.has(from));

  function removeDependency(from: string, to: Task) {
    setSelectedLink(undefined);
    focusTask.current = { id: to.id };
    updateDependencies(
      to,
      dependenciesIn(to).filter((dependency) => dependency.from !== from),
    );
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

  const tableBody = useRef<HTMLTableSectionElement>(null);
  const draggingSeveral = (id: string) =>
    selectedCount > 1 && selectedIds.has(id);
  const rowDrag = useRowDrag({
    rows: planRows,
    rowHeight,
    headerHeight,
    scroll,
    body: tableBody,
    enabled: wbs.editable && !disabled,
    onDrop: finishRowDrag,
    onCancel: (id) => {
      focusTask.current = { id };
    },
  });
  const rowMove = rowDrag.drop?.kind === "move" ? rowDrag.drop : undefined;
  const movedId = rowDrag.drag?.id;
  const moveTarget = rowMove?.target;
  const moveWhere = rowMove?.where;
  // biome-ignore lint/correctness/useExhaustiveDependencies: The check uses the current draft and is too slow to repeat on every pointer move.
  const moveCycle = useMemo(
    () =>
      movedId && moveTarget && moveWhere
        ? wbs.cycleAfter({
            kind: "move",
            id: movedId,
            target: moveTarget,
            where: moveWhere,
          })
        : undefined,
    [movedId, moveTarget, moveWhere, wbs.draft.tasks],
  );

  function finishRowDrag(id: string, drop: RowDrop) {
    focusTask.current = { id };
    if (draggingSeveral(id)) {
      refuse(editText.selectOne);
      return;
    }
    selectTask(id);
    if (drop.kind === "inside") refuse(editText.dropInside);
    if (drop.kind === "move")
      wbs.edit({ kind: "move", id, target: drop.target, where: drop.where });
  }

  function rowTip() {
    const { drag, drop } = rowDrag;
    const task = plan.tasks.get(drag?.id ?? "");
    if (!drag || !drop || !task) return null;
    const refused = draggingSeveral(task.id)
      ? editText.selectOne
      : drop.kind === "inside"
        ? editText.dropInside
        : moveCycle
          ? scheduleText.cycle(cyclePath(moveCycle))
          : undefined;
    return (
      <GanttTip at={drag} title={task.title} blocked={Boolean(refused)}>
        {refused && <p>{refused}</p>}
        {!refused && drop.kind === "move" && (
          <p>
            {drop.parent
              ? editText.dropUnder(plan.tasks.get(drop.parent)?.title ?? "")
              : editText.dropRoot}
          </p>
        )}
        <p className="secondary">{ganttText.escape}</p>
      </GanttTip>
    );
  }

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
      delta && dragConfig
        ? previewDrag({
            tasks: plan.tasks,
            config: dragConfig,
            bars: geometry.bars,
            id,
            kind,
            delta,
          })
        : undefined,
    [plan.tasks, dragConfig, geometry],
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
        ...dependenciesIn(to),
        { from: task.id, type: "FS", lag: 0 },
      ]);
      return;
    }
    const result = dragResult(drag.id, drag.gesture, dragDays(drag));
    if (!result) return;
    if (
      wbs.edit({ kind: "schedule", id: task.id, patch: result.patch }) &&
      result.patch.startNoEarlierThan
    )
      noticeSchedule(task.id, result);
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
    return to && patch && dragConfig
      ? movedBars(plan.tasks, dragConfig, geometry.bars, to.id, patch).moved
      : undefined;
  }, [plan.tasks, dragConfig, geometry, linkFrom, linkTarget, linkReason]);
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

  const problemIds = useMemo(
    () => new Set(schedule?.problems.map(({ id }) => id)),
    [schedule],
  );
  const stateOf = (task: Task) =>
    task.id === newRowId
      ? undefined
      : rowState(task, {
          progress: schedule?.progress.get(task.id) ?? 0,
          problem: problemIds.has(task.id),
          today: isoDate(today) ?? "",
        });

  /** A value that turns into an input where it is shown. */
  function cell(
    row: { index: number; original: TaskRow },
    field: DateField | "progress",
    header: string,
    value: string,
    text: string,
  ) {
    const { id } = row.original.task;
    const dated = field !== "progress" && value;
    const parts = dateParts(value, dateStyle, language);
    const shown = dated ? (
      <span
        className="cell-date"
        // The short style leaves out the year.
        title={dateStyle === "short" ? value : undefined}
      >
        {parts.date}
        {parts.weekday && <span className="weekday">{parts.weekday}</span>}
      </span>
    ) : (
      text
    );
    // The row shows calculated dates, so edits start from the plan's task.
    const task = plan.tasks.get(id);
    const editable =
      field === "progress" ? plan.scheduleFields?.progress : scheduleEditable;
    if (!wbs.editable || !config || !editable || !task) return shown;
    const summary = parentIds.has(id);
    const name = `${task.title} · ${header}`;
    if (cellEdit?.field === field && findTask(cellEdit.id)?.id === id)
      return (
        <CellInput
          text={cellText}
          type={field === "progress" ? "number" : "date"}
          name={`cell-${field}`}
          label={name}
          invalid={
            field === "progress"
              ? tracking.invalidProgress
              : scheduleText.invalidDate
          }
          onSave={(text) => saveCell(task, field, text)}
          onClose={(by, refused) => closeCell(cellEdit, name, by, refused)}
        />
      );
    const blockReason = () => {
      if (field === "progress") {
        if (summary) return editText.progressBlock.summary;
        return task.status ? editText.progressBlock.closed : undefined;
      }
      const placed = geometry.bars.has(id);
      const block = dateBlock(task, field, { summary, placed });
      return block && editText.dateBlock[block];
    };
    const reason = blockReason();
    if (reason) return <span title={reason}>{shown}</span>;
    return (
      <button
        type="button"
        className="cell-edit"
        data-field={field}
        tabIndex={row.index === tabStop ? 0 : -1}
        aria-label={`${name} ${dated ? value : text}`}
        disabled={disabled}
        onClick={(event) =>
          clickCell(event, id, () => {
            cellText.current = value;
            setCellEdit({ id, field, initial: value });
          })
        }
      >
        {shown}
      </button>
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
          paddingInlineStart: Math.min(row.original.depth, 8) * levelIndent,
        };
        const isNew = task.id === newRowId;
        const state = stateOf(task);
        // The percentage already tells that a task is in progress.
        const badge = state && state !== "active" && (
          <span
            className="state-badge"
            role="img"
            aria-label={editText.rowState[state]}
            title={editText.rowState[state]}
          >
            <Icon name={stateIcons[state]} />
          </span>
        );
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
        if (wbs.editable) {
          return (
            <>
              {fixed}
              <button
                className="task-edit"
                data-wbs-task={task.id}
                type="button"
                aria-pressed={selectedIds.has(task.id)}
                aria-describedby="table-hint"
                tabIndex={row.index === tabStop ? 0 : -1}
                style={{
                  paddingInlineStart: indentation.paddingInlineStart + 4,
                }}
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
              >
                <span>{task.title}</span>
                {!task.number && <small>{editText.draft}</small>}
                {badge}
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
              {badge}
              <small>{label}</small>
            </a>
          </>
        );
      },
    }),
    column.accessor((row) => row.task.start, {
      id: "start",
      header: text.start,
      cell: ({ getValue, row }) => {
        const value = getValue();
        return cell(row, "start", text.start, value ?? "", value ?? "—");
      },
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
              {cell(
                row,
                "finish",
                text.finish,
                getValue() ?? "",
                getValue() ?? "—",
              )}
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
              const { id } = row.original.task;
              const value = schedule?.progress.get(id);
              return cell(
                row,
                "progress",
                tracking.progress,
                String(plan.tasks.get(id)?.progress ?? 0),
                value === undefined ? "—" : `${value}%`,
              );
            },
          }),
          column.display({
            id: "predecessor",
            header: scheduleText.predecessor,
            cell: ({ row }) => {
              const task = row.original.task;
              const dependencies = taskDependencies(task);
              const value = formatDependencies(dependencies, wbsByTaskId);
              const words = dependencies
                .flatMap((dependency) => {
                  const wbs = wbsByTaskId.get(dependency.from);
                  const title = plan.tasks.get(dependency.from)?.title;
                  return wbs && title
                    ? [
                        describeDependency(
                          dependency,
                          `${wbs} ${title}`,
                          language,
                        ),
                      ]
                    : [];
                })
                .join("\n");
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
                return <span title={words}>{value || "—"}</span>;
              return (
                <button
                  type="button"
                  className="cell-edit predecessor-cell"
                  tabIndex={row.index === tabStop ? 0 : -1}
                  aria-haspopup="dialog"
                  aria-label={[
                    `${task.title} · ${scheduleText.predecessor}`,
                    words,
                  ].join(" ")}
                  title={words || undefined}
                  disabled={disabled}
                  onClick={(event) => {
                    const at = below(event.currentTarget);
                    const byKey = event.detail === 0;
                    clickCell(event, task.id, () =>
                      setPredecessorsOf({ id: task.id, at, byKey }),
                    );
                  }}
                >
                  {value}
                </button>
              );
            },
          }),
        ]
      : []),
  ];
  const customColumns = wbs.draft.columnLayout;
  const dateStyle: DateStyle = customColumns?.dateStyle ?? "iso";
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
  const textOf = useCallback(
    (id: string, row: TaskRow) => {
      const { task, wbs } = row;
      switch (id) {
        case "wbs":
          return wbs;
        case "task":
          return task.title;
        case "start":
          return task.start ? formatDate(task.start, dateStyle, language) : "—";
        case "finish": {
          const finish =
            task.status === "completed"
              ? plan.tasks.get(task.id)?.finish
              : task.finish;
          return finish ? formatDate(finish, dateStyle, language) : "—";
        }
        case "slack":
          return String(schedule?.slack.get(task.id) ?? "—");
        case "progress": {
          const value = schedule?.progress.get(task.id);
          return value === undefined ? "—" : `${value}%`;
        }
        case "predecessor":
          return formatDependencies(taskDependencies(task), wbsByTaskId) || "—";
        default:
          return "";
      }
    },
    [plan, schedule, dateStyle, language, wbsByTaskId],
  );
  const contentWidths = useMemo(
    () =>
      new Map(
        ["wbs", "start", "finish", "slack", "progress", "predecessor"].map(
          (id) => [
            id,
            contentWidth(
              tasks.map((row) =>
                id === "finish" && schedule?.warnings.has(row.task.id)
                  ? `${textOf(id, row)} ⚠`
                  : textOf(id, row),
              ),
              textWidth,
            ),
          ],
        ),
      ),
    [tasks, schedule, textOf],
  );
  const [standardWidth] = useState(() => standardTaskWidth(window.innerWidth));
  function resizeTask(taskWidth?: number) {
    if (!wbs.canSaveLayout) return;
    wbs.setColumnLayout({
      ...customColumns,
      order: customColumns?.order ?? [],
      hidden: customColumns?.hidden ?? [],
      taskWidth,
    });
  }
  const taskResize = useColumnResize(
    savedTaskWidth(customColumns?.taskWidth, standardWidth),
    resizeTask,
  );
  const shownWidths = shownColumns.map(({ id, columnDef }, index) => ({
    id,
    width:
      id === "task"
        ? taskResize.width
        : Math.max(
            contentWidths.get(id) ?? 0,
            contentWidth([String(columnDef.header)], textWidth),
          ) +
          // The first column leaves room for the handle.
          (index ? 0 : 6),
  }));
  const layoutStyle = {
    "--wide-columns": columnTracks(shownWidths, false),
    "--narrow-columns": columnTracks(shownWidths, true),
    "--columns-width": `${shownWidths.reduce((sum, { width }) => sum + width, 0)}px`,
  } as CSSProperties;

  const rows = table.getRowModel().rows;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => rowHeight,
    scrollMargin: headerHeight,
    scrollPaddingStart: headerHeight,
    overscan: 10,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: Later updates must not scroll back to the new row.
  useLayoutEffect(() => {
    const index = tasks.findIndex(({ task }) => task.id === newRowId);
    if (index >= 0) virtualizer.scrollToIndex(index);
  }, [adding, addAfter]);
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
    setChosenScale(next);
    wbs.setScale(next);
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
  const daysOff = useMemo(
    () => offDays(firstDay, endDay, config?.calendar),
    [firstDay, endDay, config],
  );
  const dayOff = (day: number) =>
    scale === "day"
      ? daysOff.find((off) => day >= off.day && day < off.day + off.length)
      : undefined;
  const offClassAt = (day: number) => {
    const off = dayOff(day);
    return off ? offClass(off) : "";
  };
  const offClass = (off: { holiday: boolean }) =>
    off.holiday ? "off-day holiday" : "off-day";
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

  const command = (
    kind: Exclude<keyof typeof shortcuts, "details">,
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
    run: () => {
      const row = scroll.current?.querySelector(".selected-task .task-edit");
      // The popup takes the focus instead of the row.
      focusTask.current = undefined;
      setBulkDuration(menu ?? (row ? below(row) : { x: 80, y: 80 }));
    },
  };
  const taskCommands: TaskCommand[] = [
    {
      name: tracking.details,
      keys: shortcuts.details,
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
    const count = wbs.changeCount;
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
  const applyState = (): { icon: IconName; label?: string; name: string } => {
    if (wbs.applying)
      return { icon: "busy", label: editText.stateApplying, name: "busy" };
    if (conflictCount)
      return { icon: "warning", label: editText.stateConflict, name: "failed" };
    if (wbs.applyFailed)
      return { icon: "warning", label: editText.stateFailed, name: "failed" };
    if (!wbs.changeCount) return { icon: "done", name: "done" };
    if (wbs.waiting)
      return { icon: "waiting", label: editText.stateWaiting, name: "waiting" };
    return { icon: "apply", name: "pending" };
  };
  const tableHint = () => {
    if (entry) return entry.id ? editText.renameHint : editText.addHint;
    if (tabLeaves) return editText.tabLeaves;
    return selectedCount ? editText.tabHint : editText.selectHint;
  };
  const menuNotes = [
    ...(selectedCount > 1 ? [editText.selected(selectedCount)] : []),
    ...(selectedCount > 1 && !canEditDuration ? [editText.bulkCondition] : []),
  ];
  const showToday = () => {
    if (scroll.current) scroll.current.scrollLeft = todayX - width / 2;
  };
  const openTool = (kind: "columns" | "keys", at?: Point) => {
    const button = planButton.current;
    setTool({ kind, at: at ?? (button ? below(button) : { x: 80, y: 80 }) });
  };
  const columnSettings = () => (
    <ColumnSettings
      columns={tableColumns}
      layout={customColumns}
      language={language}
      disabled={!wbs.canSaveLayout}
      taskWidth={taskResize.width}
      onChange={wbs.setColumnLayout}
      onResize={resizeTask}
    />
  );
  const predecessorTask = findTask(predecessorsOf?.id);
  const linkEditable =
    !disabled && Boolean(config && plan.scheduleFields?.dependencyText);
  const linkedTask = plan.tasks.get(selectedLink?.to ?? "");
  const linkedFrom = plan.tasks.get(selectedLink?.from ?? "");
  const selectedDependency =
    linkEditable && linkedTask
      ? dependenciesIn(linkedTask).find(
          ({ from }) => from === selectedLink?.from,
        )
      : undefined;
  // The name column can move, so the drop line follows its position.
  const nameOffset = () =>
    tablePane.current?.querySelector<HTMLElement>('th[data-column="task"]')
      ?.offsetLeft ?? 0;
  const lastRoot = () => planRows.findLast(({ depth }) => depth === 0)?.task;

  function dependencyEditor(task: Task, floating: boolean) {
    if (!config) return null;
    return (
      <DependencyEditor
        key={task.id}
        task={task}
        rows={planRows}
        tasks={plan.tasks}
        calendar={config.calendar}
        language={language}
        editable={wbs.editable && Boolean(plan.scheduleFields?.dependencyText)}
        disabled={disabled}
        floating={floating}
        onEdit={(dependencies) => updateDependencies(task, dependencies)}
        onRefuse={setTableNotice}
      />
    );
  }

  function taskPanel(task: Task) {
    const shown = schedule?.dates.get(task.id);
    const start = shown?.start ?? task.start;
    const finish = shown?.finish ?? task.finish;
    const onEdit = (patch: Partial<Task>) =>
      wbs.edit({ kind: "schedule", id: task.id, patch });
    return (
      <TaskDetails
        key={task.id}
        task={task}
        language={language}
        store={store}
        today={isoDate(today) ?? ""}
        start={start}
        progress={schedule?.progress.get(task.id)}
        summary={parentIds.has(task.id)}
        editable={wbs.editable}
        disabled={disabled}
        blocked={editText.blocked}
        canTrackProgress={Boolean(plan.scheduleFields?.progress)}
        canWriteActualFinish={Boolean(plan.scheduleFields?.actualFinish)}
        onEdit={onEdit}
        onAbandon={setUnsaved}
      >
        {plan.resources && !parentIds.has(task.id) && task.duration !== 0 && (
          <AssignmentEditor
            task={task}
            settings={plan.resources}
            language={language}
            editable={wbs.editable && !disabled}
            onEdit={onEdit}
          />
        )}
        {plan.resources && !parentIds.has(task.id) && task.duration !== 0 && (
          <EffortEditor
            task={task}
            settings={plan.resources}
            language={language}
            editable={wbs.editable && !disabled}
            onEdit={onEdit}
          />
        )}
        <section className="detail-section" aria-label={scheduleText.schedule}>
          <h3>{scheduleText.schedule}</h3>
          {wbs.editable &&
          config &&
          scheduleEditable &&
          !parentIds.has(task.id) ? (
            <TaskScheduleEditor
              task={task}
              deadlineEditable={Boolean(plan.scheduleFields?.deadline)}
              alapEditable={Boolean(plan.scheduleFields?.mode?.options?.alap)}
              start={start}
              finish={finish}
              calendar={config.calendar}
              language={language}
              disabled={disabled}
              blocked={editText.blocked}
              onEdit={onEdit}
              onAbandon={setUnsaved}
              onHelp={openHelp}
            />
          ) : (
            <p>{scheduleText.dates(start ?? "—", finish ?? "—")}</p>
          )}
          {wbs.editable && plan.settings && !scheduleEditable && (
            <p className="secondary">{scheduleText.missingFields}</p>
          )}
        </section>
        {config && task.status !== "cancelled" && (
          <section
            className="detail-section"
            aria-label={scheduleText.predecessor}
          >
            <h3 className="field-name">
              {scheduleText.predecessor}
              <HelpButton
                topic="predecessors"
                language={language}
                onOpen={openHelp}
              />
            </h3>
            {dependencyEditor(task, false)}
          </section>
        )}
      </TaskDetails>
    );
  }

  /** Messages over the bottom of the plan, so the table never moves. */
  function notices() {
    const closeLabel = editText.closeNotice;
    const lasting = (
      key: string,
      kind: "status" | "alert",
      value: unknown,
      content: ReactNode,
    ) =>
      value !== undefined &&
      dismissed[key] !== value && (
        <Notice
          key={key}
          kind={kind}
          closeLabel={closeLabel}
          onClose={() => dismiss(key, value)}
        >
          {content}
        </Notice>
      );
    const anchorMissing =
      wbs.editable && config && !config.anchor.date && !calendarOpen;
    return (
      <>
        {cached && (
          <Notice kind="status" closeLabel={closeLabel}>
            {text.cachedPlan}
          </Notice>
        )}
        {problem && (
          <Notice
            kind="alert"
            closeLabel={closeLabel}
            onClose={onDismissProblem}
          >
            {problem}
          </Notice>
        )}
        {lasting(
          "apply",
          "alert",
          applyDialogOpen ? undefined : wbs.problem,
          applyMessage,
        )}
        {lasting(
          "sync",
          "status",
          wbs.syncProblem,
          <>
            {editText.sync}{" "}
            {wbs.syncProblem && problemText(wbs.syncProblem, language)}
          </>,
        )}
        {dependencyError && (
          <Notice
            kind="alert"
            closeLabel={closeLabel}
            onClose={() => setDependencyError(undefined)}
          >
            {dependencyError}
          </Notice>
        )}
        {wbs.rejectedCycle && (
          <Notice
            kind="alert"
            closeLabel={closeLabel}
            onClose={wbs.dismissCycle}
          >
            {scheduleText.cycle(cyclePath(wbs.rejectedCycle))}
          </Notice>
        )}
        {anchorMissing &&
          lasting(
            "anchor",
            "status",
            true,
            <>
              {scheduleText.anchorRequired}{" "}
              <button
                type="button"
                disabled={disabled}
                onClick={() => requestPanel("settings", true)}
              >
                {scheduleText.settings}
              </button>
            </>,
          )}
        {setupSaved && (
          <Notice
            kind="status"
            temporary
            closeLabel={closeLabel}
            onClose={onSetupSeen}
          >
            {text.setupSuccess}
          </Notice>
        )}
        {scheduleNotice && (
          <Notice
            key={`${scheduleNotice.id}:${scheduleNotice.text}`}
            kind="status"
            temporary
            closeLabel={closeLabel}
            onClose={() => setScheduleNotice(undefined)}
          >
            {scheduleNotice.text}{" "}
            <button type="button" onClick={() => openDetail(scheduleNotice.id)}>
              {tracking.details}
            </button>
          </Notice>
        )}
        {unsaved && (
          <Notice
            key={`unsaved:${unsaved}`}
            kind="status"
            temporary
            closeLabel={closeLabel}
            onClose={() => setUnsaved(undefined)}
          >
            {editText.valueNotSaved(unsaved)}
          </Notice>
        )}
        {tableNotice && (
          <Notice
            key={tableNotice}
            kind="status"
            temporary
            closeLabel={closeLabel}
            onClose={() => setTableNotice(undefined)}
          >
            {tableNotice}
          </Notice>
        )}
      </>
    );
  }

  const status = applyState();
  const problemTasks = new Set(schedule?.problems.map(({ id }) => id)).size;
  const applyMessage = applyProblem({ wbs, language });

  return (
    <section
      className={plan.settings ? "plan has-schedule" : "plan"}
      aria-labelledby="plan-title"
      data-busy={wbs.applying || undefined}
      onKeyDown={(event) => {
        if (!(event.metaKey || event.ctrlKey)) return;
        const key = event.key.toLowerCase();
        if (
          !wbs.editable ||
          disabled ||
          (event.target instanceof Element &&
            event.target.closest("input, textarea, select, [contenteditable]"))
        )
          return;
        if (key === "z") {
          event.preventDefault();
          wbs.undo(event.shiftKey);
        }
      }}
    >
      <header className="plan-bar">
        <h1 id="plan-title" ref={headingRef} tabIndex={-1}>
          <MenuButton
            buttonRef={planButton}
            className="plan-menu-button"
            label={plan.project.title}
            content={plan.project.title}
          >
            {(close) => (
              <>
                {/* A narrow window has no room for these in the bar. */}
                {[
                  ...(wbs.editable ? undoCommands : []),
                  { name: text.today, run: showToday, disabled: false },
                  {
                    name: editText.columns,
                    run: () => openTool("columns"),
                    disabled: !wbs.canSaveLayout,
                  },
                ].map(({ name, run, disabled }) => (
                  <button
                    key={name}
                    type="button"
                    className="narrow-only"
                    disabled={disabled}
                    onClick={() => {
                      close();
                      run();
                    }}
                  >
                    {name}
                  </button>
                ))}
                <hr className="narrow-only" />
                <button type="button" onClick={onBack}>
                  {text.back}
                </button>
                {plan.settings && (
                  <button
                    type="button"
                    disabled={wbs.applying || applyDialogOpen}
                    onClick={() => {
                      close();
                      requestPanel("settings", true);
                    }}
                  >
                    {scheduleText.settings}
                  </button>
                )}
                {!plan.settings && plan.canInitialize && (
                  <button type="button" onClick={onSetup}>
                    {text.setup}
                  </button>
                )}
                {plan.settings && (wbs.editable || plan.resources) && (
                  <button
                    type="button"
                    disabled={wbs.applying || applyDialogOpen}
                    onClick={() => {
                      close();
                      requestPanel("resources", true);
                    }}
                  >
                    {resourceTitle(language)}
                  </button>
                )}
                {plan.resources && (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      requestPanel("workload", true);
                    }}
                  >
                    {workloadTitle(language)}
                  </button>
                )}
                {plan.resources && (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      requestPanel("leveling", true);
                    }}
                  >
                    {levelingTitle(language)}
                  </button>
                )}
                {plan.resources && (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      requestPanel("baseline", true);
                    }}
                  >
                    {baselineTitle(language)}
                  </button>
                )}
                <p className="menu-note task-count">
                  {text.taskCount(planRows.length)}
                </p>
                {plan.hasDrafts && (
                  <div className="menu-note draft-help">
                    <p>{text.draftHelp}</p>
                    {plan.projectUrl?.startsWith("https://github.com/") && (
                      <a
                        href={plan.projectUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {text.projectOnGitHub}
                      </a>
                    )}
                    <a
                      href={`https://docs.github.com/${language}/issues/planning-and-tracking-with-projects/managing-items-in-your-project/converting-draft-issues-to-issues`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {text.draftGuide}
                    </a>
                  </div>
                )}
                <hr />
                {(["print", "svg"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    disabled={!tasks.length}
                    onClick={() => {
                      close();
                      setExportKind(kind);
                    }}
                  >
                    {kind === "print" ? editText.print : editText.downloadSvg}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    close();
                    openTool("keys");
                  }}
                >
                  {editText.keys}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    openHelp();
                  }}
                >
                  {helpMessages[language].title}
                </button>
                <hr />
                {appSettings}
              </>
            )}
          </MenuButton>
        </h1>
        {wbs.editable && (
          <IconButton
            icon="add"
            label={repository ? editText.add : text.setup}
            keys={repository ? shortcuts.add : undefined}
            disabled={repository ? disabled : false}
            onClick={() =>
              repository ? beginName(activeTask, true) : onSetup()
            }
          />
        )}
        {wbs.editable &&
          undoCommands.map(({ name, keys, disabled, run }, index) => (
            <IconButton
              key={name}
              icon={index ? "redo" : "undo"}
              className="wide-only"
              label={name}
              keys={keys}
              disabled={disabled}
              onClick={run}
            />
          ))}
        <span className="bar-space" />
        <MenuButton
          className="icon-button wide-only columns-button"
          label={editText.columns}
          tip={editText.columns}
          content={<Icon name="columns" />}
        >
          {columnSettings}
        </MenuButton>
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
        <IconButton
          icon="today"
          className="wide-only"
          label={text.today}
          onClick={showToday}
        />
        {schedule && schedule.problems.length > 0 && (
          <MenuButton
            className="bar-button issues-button"
            label={`${tracking.problems} (${problemTasks})`}
            tip={tracking.problems}
            content={
              <>
                <Icon name="warning" />
                {problemTasks}
              </>
            }
          >
            {(close) => (
              <ScheduleIssues
                language={language}
                problems={schedule.problems}
                rows={planRows}
                canConfirm={
                  !disabled && Boolean(plan.scheduleFields?.actualFinish)
                }
                onSelect={(id) => {
                  close();
                  openDetail(id);
                  const index = tasks.findIndex(({ task }) => task.id === id);
                  if (index >= 0)
                    virtualizer.scrollToIndex(index, { align: "center" });
                  const bar = geometry.bars.get(id);
                  if (bar && scroll.current)
                    scroll.current.scrollLeft = x(bar.start) - width / 3;
                }}
                onConfirm={(dates) => {
                  if (wbs.edit({ kind: "confirmFinishes", dates })) close();
                }}
              />
            )}
          </MenuButton>
        )}
        {(wbs.editable || wbs.changeCount > 0) && (
          <MenuButton
            buttonRef={applyButton}
            className={`bar-button apply-button apply-${status.name}`}
            label={`${editText.applyMode} · ${applyStatus()}`}
            tip={applyStatus()}
            content={
              <>
                <Icon name={status.icon} />
                {status.label && (
                  <span className="apply-state">{status.label}</span>
                )}
                {wbs.changeCount > 0 && wbs.changeCount}
              </>
            }
          >
            {(close) => (
              <>
                <section className="apply-summary">
                  <h2>{applyStatus()}</h2>
                  {applyMessage && (
                    <p className="field-error">{applyMessage}</p>
                  )}
                  {conflictCount > 0 ? (
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        close();
                        requestPanel("conflicts", true);
                      }}
                    >
                      {editText.resolveConflicts}
                    </button>
                  ) : (
                    wbs.changeCount > 0 && (
                      <button
                        type="button"
                        className="primary"
                        disabled={cannotReview}
                        onClick={() => {
                          close();
                          wbs.review();
                        }}
                      >
                        {wbs.problem ? editText.retry : editText.review}
                      </button>
                    )
                  )}
                </section>
                {wbs.editable && (
                  <section className="apply-mode">
                    <h2 id="apply-mode">{editText.applyMode}</h2>
                    <fieldset
                      className="segmented"
                      aria-labelledby="apply-mode"
                    >
                      {(["manual", "automatic"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          disabled={wbs.applying || wbs.reviewing}
                          aria-pressed={wbs.applyMode === mode}
                          onClick={() => wbs.changeApplyMode(mode)}
                        >
                          {editText[mode]}
                        </button>
                      ))}
                    </fieldset>
                    <p>{editText.applyModeHint[wbs.applyMode]}</p>
                  </section>
                )}
                {wbs.changeCount > 0 && wbs.editable && (
                  <section>
                    <button
                      type="button"
                      className="danger-outline"
                      disabled={wbs.applying || calendarOpen}
                      onClick={() => {
                        close();
                        wbs.confirmDiscard(true);
                      }}
                    >
                      {editText.discard}
                    </button>
                    {wbs.applying && !wbs.savingSettings && (
                      <p>{editText.discardAfterApply}</p>
                    )}
                  </section>
                )}
              </>
            )}
          </MenuButton>
        )}
      </header>
      <p role="status" className="visually-hidden apply-status">
        {applyStatus()}
      </p>
      {wbs.editable && (
        <p id="table-hint" className="visually-hidden">
          {tableHint()}
        </p>
      )}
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
          cell={textOf}
          geometry={geometry}
          markers={markers}
          dayLabel={
            scale === "day"
              ? (day) => ({
                  date: label.format(dateOf(day)),
                  weekday: weekdayOf(day, language),
                })
              : undefined
          }
          daysOff={daysOff}
          first={firstDay}
          end={endDay}
          dayWidth={dayWidth}
          onClose={() => setExportKind(undefined)}
        />
      )}
      {tool && (
        <Popup
          at={tool.at}
          label={tool.kind === "columns" ? editText.columns : editText.keys}
          onClose={(restoreFocus) => {
            setTool(undefined);
            if (restoreFocus) planButton.current?.focus();
          }}
        >
          {tool.kind === "columns" ? (
            columnSettings()
          ) : (
            <TableHelp language={language} />
          )}
        </Popup>
      )}
      {help && (
        <HelpDialog
          topic={help.topic}
          language={language}
          onClose={() => setHelp(undefined)}
        />
      )}
      {applyDialogOpen && <ApplyDialog wbs={wbs} language={language} />}
      {wbs.effortSwitch && (
        <ConfirmDialog
          label={
            language === "ja"
              ? "期間指定への切り替え"
              : "Switch to fixed duration"
          }
          confirm={
            language === "ja"
              ? "期間を保存して続ける"
              : "Keep duration and continue"
          }
          cancel={language === "ja" ? "キャンセル" : "Cancel"}
          onConfirm={() => wbs.finishEffortSwitch(true)}
          onClose={() => wbs.finishEffortSwitch(false)}
        >
          <p>
            {language === "ja"
              ? "次のタスクの工数指定を外して、期間を保存します。"
              : "This change switches the following tasks to a fixed duration."}
          </p>
          <ul>
            {wbs.effortSwitch.map((id) => (
              <li key={id}>{plan.tasks.get(id)?.title ?? id}</li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
      {removing && (
        <ConfirmDialog
          label={editText.remove}
          confirm={editText.remove}
          cancel={editText.cancel}
          disabled={disabled}
          onConfirm={() => {
            setRemoving(undefined);
            removeTasks(removing.ids);
          }}
          onClose={() => {
            setRemoving(undefined);
            if (activeTask) focusTask.current = { id: activeTask.id };
          }}
        >
          <p>{removing.message}</p>
          <p>
            {editText.issueKept}{" "}
            {wbs.applyMode === "automatic"
              ? editText.appliesAutomatically
              : editText.notApplied}
          </p>
        </ConfirmDialog>
      )}
      {leavingSettings && (
        <ConfirmDialog
          label={scheduleText.settings}
          confirm={editText.discardSettings}
          cancel={editText.keepSettings}
          onConfirm={() => {
            setLeavingSettings(undefined);
            showPanel(leavingSettings.next, leavingSettings.focus);
          }}
          onClose={() => setLeavingSettings(undefined)}
        >
          <p>{editText.leaveSettings}</p>
        </ConfirmDialog>
      )}
      {menu && (
        <TaskMenu
          commands={taskCommands}
          label={editText.rowActions}
          notes={menuNotes}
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
      {bulkDuration && canEditDuration && (
        <Popup
          at={bulkDuration}
          label={editText.bulkDuration}
          onClose={(restoreFocus) => {
            setBulkDuration(undefined);
            if (restoreFocus && activeTask)
              focusTask.current = { id: activeTask.id };
          }}
        >
          <form
            className="wbs-actions"
            onSubmit={(event) => {
              event.preventDefault();
              const duration = Number(
                new FormData(event.currentTarget).get("duration"),
              );
              if (
                !wbs.edit({ kind: "bulkDuration", ids: selectedIds, duration })
              )
                return;
              setBulkDuration(undefined);
              if (activeTask) focusTask.current = { id: activeTask.id };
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
          </form>
        </Popup>
      )}
      {selectedLink && selectedDependency && linkedTask && linkedFrom && (
        <Popup
          key={`${linkedFrom.id}-${linkedTask.id}`}
          at={selectedLink.at}
          label={dependencyLabels.title}
          className="link-popup"
          onClose={(restoreFocus) => {
            setSelectedLink(undefined);
            if (restoreFocus) focusTask.current = { id: linkedTask.id };
          }}
        >
          <strong>{`${linkedFrom.title} → ${linkedTask.title}`}</strong>
          <p>
            {dependencyLabels.types[selectedDependency.type]}
            {selectedDependency.lag !== 0 &&
              ` · ${dependencyLabels.lagDays(selectedDependency.lag)}`}
          </p>
          <button
            type="button"
            onClick={() => removeDependency(linkedFrom.id, linkedTask)}
            onKeyDown={(event) => {
              if (event.key !== "Delete" && event.key !== "Backspace") return;
              event.preventDefault();
              event.stopPropagation();
              removeDependency(linkedFrom.id, linkedTask);
            }}
          >
            {dependencyLabels.removeLink}
            <kbd>Delete</kbd>
          </button>
        </Popup>
      )}
      {predecessorTask && predecessorsOf && config && (
        <Popup
          at={predecessorsOf.at}
          label={`${predecessorTask.title} · ${scheduleText.predecessor}`}
          className="predecessor-popup"
          onClose={(restoreFocus) => {
            setPredecessorsOf(undefined);
            if (restoreFocus)
              focusTask.current = {
                id: predecessorTask.id,
                cell: predecessorsOf.byKey,
              };
          }}
        >
          {dependencyEditor(predecessorTask, true)}
          <HelpButton
            topic="predecessors"
            language={language}
            onOpen={openHelp}
          />
        </Popup>
      )}
      <div className="plan-workspace" style={layoutStyle}>
        <section
          className={`plan-scroll${wbs.editable ? " editable" : ""}`}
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
            <div className="table-side">
              <table
                className="table-pane"
                aria-label={text.table}
                aria-rowcount={rows.length + 1}
                ref={tablePane}
              >
                <thead
                  className="table-header"
                  onContextMenu={(event) => {
                    if (!wbs.canSaveLayout) return;
                    event.preventDefault();
                    openTool("columns", { x: event.clientX, y: event.clientY });
                  }}
                >
                  {table.getHeaderGroups().map((group) => (
                    <tr className="table-row" key={group.id} aria-rowindex={1}>
                      {group.headers.map((header) => (
                        <th
                          scope="col"
                          key={header.id}
                          data-column={header.column.id}
                        >
                          {String(header.column.columnDef.header)}
                          {wbs.canSaveLayout && header.column.id === "task" && (
                            <span
                              className="column-resizer"
                              aria-hidden="true"
                              {...taskResize.handlers}
                            />
                          )}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody
                  className="table-body"
                  ref={tableBody}
                  style={{ height: rows.length * rowHeight }}
                  {...rowDrag.handlers}
                >
                  {visible.map(({ index }) => {
                    const row = rows[index];
                    return (
                      <tr
                        aria-rowindex={index + 2}
                        className={`table-row task-row${stateOf(row.original.task) ? ` state-${stateOf(row.original.task)}` : ""}${rowDrag.drag?.id === row.original.task.id ? " dragged-row" : ""}${selectedIds.has(row.original.task.id) ? " selected-task" : ""}`}
                        key={
                          rowKeys.get(row.original.task.id) ??
                          row.original.task.id
                        }
                        data-row={
                          row.original.task.id === newRowId
                            ? undefined
                            : row.original.task.id
                        }
                        style={{ top: index * rowHeight }}
                        onClick={
                          row.original.task.id !== newRowId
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
                      >
                        {row.getVisibleCells().map((cell, position) => (
                          <td key={cell.id} data-column={cell.column.id}>
                            {!position &&
                              wbs.editable &&
                              row.original.task.id !== newRowId && (
                                <span className="row-grip" aria-hidden="true">
                                  ⠿
                                </span>
                              )}
                            {renderCell(cell)}
                            {cell.column.id === "task" &&
                              row.original.task.id !== newRowId && (
                                <span className="row-menu">
                                  <button
                                    type="button"
                                    className="row-open"
                                    aria-label={`${tracking.details} · ${row.original.task.title}`}
                                    aria-expanded={
                                      panel === "task" &&
                                      onlyId === row.original.task.id
                                    }
                                    title={
                                      wbs.editable
                                        ? `${tracking.details} (${shortcuts.details})`
                                        : tracking.details
                                    }
                                    tabIndex={wbs.editable ? -1 : 0}
                                    onClick={() => {
                                      const { id } = row.original.task;
                                      if (panel === "task" && onlyId === id)
                                        requestPanel();
                                      else openDetail(id);
                                    }}
                                  >
                                    <Icon name="panel" />
                                  </button>
                                  {wbs.editable && (
                                    <button
                                      type="button"
                                      aria-label={`${editText.rowActions} · ${row.original.task.title}`}
                                      aria-haspopup="menu"
                                      title={editText.rowActions}
                                      tabIndex={index === tabStop ? 0 : -1}
                                      onClick={(event) =>
                                        openMenu(
                                          event.currentTarget,
                                          row.original.task.id,
                                        )
                                      }
                                    >
                                      <Icon name="more" />
                                    </button>
                                  )}
                                </span>
                              )}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {wbs.canSaveLayout && (
                <span
                  className="table-resizer"
                  aria-hidden="true"
                  {...taskResize.handlers}
                />
              )}
              {rowMove &&
                movedId &&
                !draggingSeveral(movedId) &&
                !moveCycle && (
                  <div
                    className="drop-line"
                    data-depth={rowMove.depth}
                    style={{
                      top: headerHeight + rowMove.row * rowHeight,
                      left:
                        nameOffset() + Math.min(rowMove.depth, 8) * levelIndent,
                    }}
                  />
                )}
              {tasks.length === 0 && (
                <p className="empty-plan">{text.emptyPlan}</p>
              )}
              {wbs.editable && (
                <button
                  ref={addButton}
                  type="button"
                  className="add-row"
                  disabled={repository ? addCommand.disabled : false}
                  onClick={() =>
                    repository ? beginName(lastRoot(), true) : onSetup()
                  }
                >
                  ＋ {repository ? editText.add : text.setup}
                </button>
              )}
            </div>
            <div className="chart-pane">
              <div className="chart-header" aria-hidden="true">
                {markers.map(({ day, date, length }) => (
                  <span
                    className={`tick ${offClassAt(day)}`}
                    key={day}
                    style={{ left: x(day), width: dayWidth * length }}
                  >
                    {label.format(date)}
                    {scale === "day" && (
                      <small className="tick-weekday">
                        {weekdayOf(day, language)}
                      </small>
                    )}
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
                style={{
                  height: (rows.length + Number(wbs.editable)) * rowHeight,
                }}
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
                  {visible.flatMap(({ index }) => {
                    const { task } = tasks[index];
                    const state = stateOf(task);
                    const selected = selectedIds.has(task.id);
                    return state || selected
                      ? [
                          <rect
                            key={task.id}
                            className={`row-tint${state ? ` state-${state}` : ""}${selected ? " selected-tint" : ""}`}
                            y={(index - firstRow) * rowHeight}
                            width={width}
                            height={rowHeight - 1}
                          />,
                        ]
                      : [];
                  })}
                  {daysOff.map((off) => (
                    <rect
                      key={off.day}
                      className={offClass(off)}
                      data-day={isoDate(off.day)}
                      x={x(off.day) - left}
                      width={off.length * dayWidth}
                      height={(endRow - firstRow) * rowHeight}
                    >
                      <title>
                        {off.holiday ? ganttText.holiday : ganttText.weeklyOff}
                      </title>
                    </rect>
                  ))}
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
                  {visible.map(({ index }) => {
                    const { id } = tasks[index].task;
                    const dates = baselineDates.get(id);
                    if (
                      !dates?.start ||
                      !dates.finish ||
                      dates.finish < dates.start
                    )
                      return null;
                    const start = x(dayNumber(dates.start)) - left;
                    const finish = x(dayNumber(dates.finish) + 1) - left;
                    return (
                      <rect
                        key={id}
                        className="baseline-bar"
                        data-baseline-task={id}
                        x={start}
                        y={y(index) + 9}
                        width={finish - start}
                        height={4}
                        rx={2}
                      >
                        <title>
                          {baselineDateLabel(language)} · {dates.start} –{" "}
                          {dates.finish}
                        </title>
                      </rect>
                    );
                  })}
                  {geometry.arrows.flatMap(({ from, to, type }) => {
                    if (
                      Math.min(from.row, to.row) >= endRow ||
                      Math.max(from.row, to.row) < firstRow
                    )
                      return [];
                    const source = tasks[from.row].task;
                    const target = tasks[to.row].task;
                    const startSide = type[0] === "S" ? -1 : 1;
                    const finishSide = type[1] === "S" ? -1 : 1;
                    const start = barEdge(source.id, from, startSide) - left;
                    const finish = barEdge(target.id, to, finishSide) - left;
                    const turn = start + startSide * 10;
                    const end = finish + finishSide * 10;
                    if (
                      Math.max(start, turn, finish, end) < 0 ||
                      Math.min(start, turn, finish, end) > width
                    )
                      return [];
                    const route =
                      startSide === -finishSide && (end - turn) * startSide >= 0
                        ? `H${turn}V${y(to.row)}H${finish}`
                        : `H${turn}V${y(to.row) - rowHeight / 2 + 3}H${end}V${y(to.row)}H${finish}`;
                    const line = `M${start} ${y(from.row)}${route}`;
                    return [
                      <g
                        key={`${source.id}-${target.id}`}
                        className={`dependency-link${selectedDependency && selectedLink?.from === source.id && selectedLink.to === target.id ? " selected-link" : ""}`}
                        data-from={source.id}
                        data-to={target.id}
                      >
                        {linkEditable && (
                          // The thin line alone would be hard to click.
                          // biome-ignore lint/a11y/noStaticElementInteractions: The predecessor field offers the same with the keyboard.
                          <path
                            className="dependency-hit"
                            d={line}
                            onClick={({ clientX, clientY }) =>
                              setSelectedLink({
                                from: source.id,
                                to: target.id,
                                at: { x: clientX + 8, y: clientY + 8 },
                              })
                            }
                          >
                            <title>{`${source.title} → ${target.title}`}</title>
                          </path>
                        )}
                        <path
                          className="dependency"
                          d={line}
                          markerEnd="url(#dependency-tip)"
                        />
                      </g>,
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
                    // The handles stay next to the diamond in a wide day.
                    const handleX = milestone ? milestoneX + 14 : finish;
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
                            x={handleX - 5}
                            y={y(index) - 8}
                            width={5}
                            height={16}
                          >
                            <title>{ganttText.resizeHandle}</title>
                          </rect>
                        )}
                        {linkEditable && (
                          <circle
                            className="link-handle"
                            data-task={task.id}
                            data-gesture="link"
                            cx={handleX + 5}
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
          {rowTip()}
        </section>
        {panel && (
          <aside className="side-panel" aria-labelledby="panel-title">
            <header className="panel-header">
              <h2 id="panel-title" ref={panelHeading} tabIndex={-1}>
                {panel === "settings"
                  ? scheduleText.settings
                  : panel === "resources"
                    ? resourceTitle(language)
                    : panel === "workload"
                      ? workloadTitle(language)
                      : panel === "leveling"
                        ? levelingTitle(language)
                        : panel === "baseline"
                          ? baselineTitle(language)
                          : panel === "conflicts"
                            ? editText.conflicts
                            : (detailTask?.title ?? tracking.details)}
              </h2>
              <button
                type="button"
                className="icon-button"
                aria-label={tracking.close}
                disabled={wbs.savingSettings}
                onClick={() => requestPanel()}
              >
                <Icon name="close" />
              </button>
            </header>
            {panel === "settings" && (
              <CalendarEditor
                // The form starts from the settings that can be edited.
                key={String(wbs.editable)}
                readOnly={!wbs.editable}
                plan={plan}
                language={language}
                id="plan-settings"
                disabled={wbs.applying || wbs.rateBlocked}
                saving={wbs.savingSettings}
                onPreview={setCalendarPreview}
                onDirty={changeSettingsDirty}
                onSave={(value, original) =>
                  wbs.saveCalendar(value.calendar, value.anchor, original)
                }
                onClose={(saved) => (saved ? showPanel() : requestPanel())}
              />
            )}
            {panel === "conflicts" && (
              <Conflicts wbs={wbs} language={language} />
            )}
            {panel === "resources" && (
              <ResourcePanel
                plan={plan}
                store={store}
                language={language}
                disabled={disabled}
                editable={wbs.editable}
                onSave={wbs.saveResources}
                onDirty={changeSettingsDirty}
              />
            )}
            {panel === "task" && !detailTask && (
              <p className="secondary">
                {selectedCount > 1
                  ? editText.selected(selectedCount)
                  : editText.selectForDetails}
              </p>
            )}
            {panel === "workload" && workload && (
              <Workload
                result={workload}
                plan={plan}
                language={language}
                onTask={openDetail}
              />
            )}
            {panel === "leveling" && (
              <LevelingPanel
                plan={plan}
                language={language}
                clean={wbs.cleanTasks}
                editable={!cannotReview && !applyDialogOpen}
                pending={Boolean(wbs.draft.pendingLeveling)}
                queue={wbs.queueLeveling}
                cancel={wbs.cancelLeveling}
              />
            )}
            {panel === "baseline" && (
              <BaselinePanel
                plan={plan}
                current={new Map(planRows.map(({ task }) => [task.id, task]))}
                store={store}
                language={language}
                canSave={
                  wbs.editable &&
                  wbs.cleanTasks &&
                  wbs.changeCount === 0 &&
                  !wbs.rateBlocked
                }
                busy={wbs.applying}
                baseline={baseline}
                onSelect={setBaseline}
                onSave={wbs.saveBaseline}
              />
            )}
            {detailTask && taskPanel(detailTask)}
          </aside>
        )}
      </div>
      <div className="plan-notices">{notices()}</div>
    </section>
  );
}
