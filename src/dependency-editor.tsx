import {
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { linkBlock } from "./gantt-drag";
import { ganttMessages } from "./gantt-tip";
import { Icon } from "./icon";
import type { Language } from "./messages";
import type { Dependency, PlanSettings, Task, TaskRow } from "./plan";
import { findTasks, readPredecessors } from "./predecessors";
import { taskDependencies } from "./schedule";
import { dependencyTypes } from "./schedule-fields";
import { scheduleMessages } from "./schedule-view";

export const dependencyMessages = {
  ja: {
    title: "先行タスク",
    none: "先行タスクはありません。",
    types: {
      FS: "先行タスクが終わったら開始",
      SS: "先行タスクが始まったら開始",
      FF: "先行タスクが終わったら終了",
      SF: "先行タスクが始まったら終了",
    },
    type: "依存の種類",
    lag: "ラグ（稼働日）",
    lagDays: (days: number) =>
      days > 0 ? `${days} 稼働日空ける` : `${-days} 稼働日前倒し`,
    choose: "先行タスクを追加",
    placeholder: "名前か番号で探す（例: 3FS+2d）",
    noMatch: "当てはまるタスクはありません。",
    enter: "Enter で追加",
    notSaved: "先行タスクを変更できませんでした。",
    problem: {
      format: (part: string) =>
        `「${part}」を読み取れません。タスクの名前か、3FS+2d のように番号、種類、ラグを入力してください。`,
      unknown: (part: string) => `「${part}」の番号のタスクはありません。`,
      duplicate: (part: string) =>
        `「${part}」と同じタスクを 2 回指定しています。`,
    },
    remove: "外す",
    removeLink: "依存を削除",
    outside: "プランに含まれないタスク",
  },
  en: {
    title: "Predecessors",
    none: "No predecessors.",
    types: {
      FS: "Start after the predecessor finishes",
      SS: "Start after the predecessor starts",
      FF: "Finish after the predecessor finishes",
      SF: "Finish after the predecessor starts",
    },
    type: "Dependency type",
    lag: "Lag (workdays)",
    lagDays: (days: number) =>
      days > 0 ? `${days} workdays later` : `${-days} workdays earlier`,
    choose: "Add predecessor",
    placeholder: "Find by name or number (such as 3FS+2d)",
    noMatch: "No matching tasks.",
    enter: "Press Enter to add",
    notSaved: "The predecessors did not change.",
    problem: {
      format: (part: string) =>
        `Could not read “${part}”. Enter a task name, or a number, type, and lag such as 3FS+2d.`,
      unknown: (part: string) => `No task has the number in “${part}”.`,
      duplicate: (part: string) => `“${part}” repeats the same task.`,
    },
    remove: "Remove",
    removeLink: "Delete dependency",
    outside: "Not in this plan",
  },
};

/** Says a dependency in words, such as in tooltips and previews. */
export function describeDependency(
  { type, lag }: Dependency,
  name: string,
  language: Language,
) {
  const text = dependencyMessages[language];
  return [name, text.types[type], ...(lag ? [text.lagDays(lag)] : [])].join(
    " · ",
  );
}

const shownCandidates = 50;

function LagInput({
  lag,
  label,
  disabled,
  onSave,
}: {
  lag: number;
  label: string;
  disabled: boolean;
  onSave: (lag: number) => boolean;
}) {
  const [draft, setDraft] = useState({ saved: lag, text: String(lag) });
  // Undo and other edits can change the saved lag while this input is open.
  if (draft.saved !== lag) setDraft({ saved: lag, text: String(lag) });
  function save() {
    const value = Number(draft.text);
    if (draft.text !== "" && value === lag) return;
    if (draft.text === "" || !Number.isSafeInteger(value) || !onSave(value))
      setDraft({ saved: lag, text: String(lag) });
  }
  return (
    <input
      type="number"
      step="1"
      aria-label={label}
      disabled={disabled}
      value={draft.text}
      onChange={(event) =>
        setDraft({ saved: lag, text: event.currentTarget.value })
      }
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        save();
      }}
    />
  );
}

export function DependencyEditor({
  task,
  rows,
  tasks,
  calendar,
  language,
  editable,
  disabled,
  floating,
  onEdit,
  onRefuse,
}: {
  task: Task;
  rows: readonly TaskRow[];
  tasks: ReadonlyMap<string, Task>;
  calendar: PlanSettings["calendar"];
  language: Language;
  editable: boolean;
  disabled: boolean;
  /** In its own popup, the candidates are always listed. */
  floating: boolean;
  /** Receives the predecessors in this plan and tells whether they were saved. */
  onEdit: (dependencies: Dependency[]) => boolean;
  /** Shows why text entered before leaving this editor was not saved. */
  onRefuse: (reason: string) => void;
}) {
  const text = dependencyMessages[language];
  const all = taskDependencies(task);
  const local = all.filter(({ from }) => tasks.has(from));
  const outside = all.filter(({ from }) => !tasks.has(from));
  const search = useRef<HTMLInputElement>(null);
  const numbers = useMemo(
    () => new Map(rows.map((row) => [row.task.id, row.wbs])),
    [rows],
  );
  const name = (from: string) =>
    `${numbers.get(from) ?? ""} ${tasks.get(from)?.title ?? from}`.trim();
  const unreadable = Boolean(task.dependencyText && !task.dependencyDetails);

  function replace(from: string, patch: Partial<Dependency>) {
    return onEdit(
      local.map((entry) =>
        entry.from === from ? { ...entry, ...patch } : entry,
      ),
    );
  }

  return (
    <div className="dependency-editor">
      {unreadable && (
        <p className="schedule-warning">
          {scheduleMessages[language].invalidRemote}
        </p>
      )}
      {all.length === 0 && <p className="secondary">{text.none}</p>}
      <ul className="dependency-list">
        {local.map((dependency) => {
          const { from, type, lag } = dependency;
          return (
            <li key={from} className="dependency-row">
              <span className="dependency-name">{name(from)}</span>
              {editable && !unreadable ? (
                <>
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`${text.remove} · ${name(from)}`}
                    disabled={disabled}
                    onClick={() => {
                      if (onEdit(local.filter((entry) => entry.from !== from)))
                        search.current?.focus();
                    }}
                  >
                    <Icon name="close" />
                  </button>
                  <select
                    aria-label={`${name(from)} · ${text.type}`}
                    value={type}
                    disabled={disabled}
                    onChange={(event) => {
                      const { value } = event.currentTarget;
                      const next = dependencyTypes.find(
                        (type) => type === value,
                      );
                      if (next) replace(from, { type: next });
                    }}
                  >
                    {dependencyTypes.map((type) => (
                      <option key={type} value={type}>
                        {text.types[type]} ({type})
                      </option>
                    ))}
                  </select>
                  {/* biome-ignore lint/a11y/noLabelWithoutControl: LagInput renders the input. */}
                  <label>
                    {text.lag}
                    <LagInput
                      lag={lag}
                      label={`${name(from)} · ${text.lag}`}
                      disabled={disabled}
                      onSave={(lag) => replace(from, { lag })}
                    />
                  </label>
                </>
              ) : (
                !unreadable && (
                  <span>
                    {text.types[type]} ({type})
                    {lag !== 0 && ` · ${text.lagDays(lag)}`}
                  </span>
                )
              )}
            </li>
          );
        })}
        {outside.map(({ from }) => {
          const issue = task.predecessorRefs?.find(({ id }) => id === from);
          return (
            <li key={from} className="dependency-row">
              <span className="dependency-name">
                {issue ? `${issue.repository}#${issue.number}` : from}
              </span>
              <span className="secondary">{text.outside}</span>
            </li>
          );
        })}
      </ul>
      {editable && !unreadable && (
        <PredecessorSearch
          inputRef={search}
          task={task}
          rows={rows}
          tasks={tasks}
          calendar={calendar}
          language={language}
          disabled={disabled}
          floating={floating}
          name={name}
          onAdd={(added) =>
            onEdit([
              ...local.map(
                (entry) =>
                  added.find(({ from }) => from === entry.from) ?? entry,
              ),
              ...added.filter(
                ({ from }) => !local.some((entry) => entry.from === from),
              ),
            ])
          }
          onRefuse={onRefuse}
        />
      )}
    </div>
  );
}

/** Finds a predecessor by name or number, and also reads text like 3FS+2d. */
function PredecessorSearch({
  inputRef,
  task,
  rows,
  tasks,
  calendar,
  language,
  disabled,
  floating,
  name,
  onAdd,
  onRefuse,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  task: Task;
  rows: readonly TaskRow[];
  tasks: ReadonlyMap<string, Task>;
  calendar: PlanSettings["calendar"];
  language: Language;
  disabled: boolean;
  floating: boolean;
  name: (id: string) => string;
  onAdd: (dependencies: Dependency[]) => boolean;
  onRefuse: (reason: string) => void;
}) {
  const text = dependencyMessages[language];
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [moved, setMoved] = useState<number>();
  const [error, setError] = useState<string>();
  const ids = useMemo(
    () => new Map(rows.map(({ wbs, task }) => [wbs, task.id])),
    [rows],
  );
  const block = useMemo(
    () => linkBlock(tasks, calendar, { to: task.id }),
    [tasks, calendar, task.id],
  );
  const reason = (id: string) => {
    const kind = block(id);
    return kind && ganttMessages[language].linkBlock[kind];
  };

  const typed = query.trim();
  const reading = readPredecessors(query, ids);
  const written =
    "dependencies" in reading && reading.dependencies.length
      ? reading.dependencies
      : undefined;
  // A lone number is also a search, so the matching task stays in the list.
  const onlyNumber = /^[0-9.]+$/.test(typed);
  const interpreted = onlyNumber ? undefined : written;
  const candidates = interpreted
    ? []
    : findTasks(rows, query)
        .filter(({ wbs, task: { id, status } }) => {
          if (onlyNumber && wbs === typed) return true;
          const kind = block(id);
          return status !== "cancelled" && kind !== "self" && kind !== "linked";
        })
        // Tasks that can be chosen come first, except for an exact number.
        .toSorted(
          (a, b) =>
            Number(Boolean(block(a.task.id)) && a.wbs !== typed) -
            Number(Boolean(block(b.task.id)) && b.wbs !== typed),
        )
        .slice(0, shownCandidates);
  const active = Math.min(moved ?? (typed ? 0 : -1), candidates.length - 1);
  const open = floating || focused;
  const problem =
    "problem" in reading
      ? text.problem[reading.problem](reading.part)
      : text.noMatch;

  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function change(value: string) {
    setQuery(value);
    setMoved(undefined);
    setError(undefined);
  }

  /** Returns why the dependencies were not added. */
  function add(dependencies: Dependency[]) {
    // Naming a predecessor again replaces its type and lag.
    const refused = dependencies.find(
      ({ from }) => !["linked", undefined].includes(block(from)),
    );
    // The edit itself reports the path of a circular dependency.
    if ((!refused || block(refused.from) === "cycle") && onAdd(dependencies)) {
      change("");
      return undefined;
    }
    return refused
      ? `${name(refused.from)} · ${reason(refused.from)}`
      : text.notSaved;
  }

  function choose(from: string) {
    setError(
      block(from) === "linked"
        ? reason(from)
        : add([{ from, type: "FS", lag: 0 }]),
    );
    inputRef.current?.focus();
  }

  return (
    <div className="predecessor-search">
      <input
        ref={inputRef}
        name="predecessor"
        data-first-focus={floating || undefined}
        role="combobox"
        aria-label={text.choose}
        aria-expanded={open && candidates.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={
          open && active >= 0
            ? `${id}-${candidates[active].task.id}`
            : undefined
        }
        aria-describedby={`${id}-reading`}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder={text.placeholder}
        readOnly={disabled}
        value={query}
        onFocus={() => setFocused(true)}
        onChange={(event) => change(event.currentTarget.value)}
        onBlur={(event) => {
          setFocused(false);
          // Looking up how to write a predecessor keeps the text.
          if (event.relatedTarget?.closest(".help-button")) return;
          // Switching windows also fires blur, but keeps this element active.
          if (document.activeElement === inputRef.current || !typed) return;
          const refused = written && !disabled ? add(written) : undefined;
          if (refused) onRefuse(refused);
          change("");
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || disabled) return;
          if (event.key === "Enter") {
            event.preventDefault();
            if (interpreted) setError(add(interpreted));
            else if (candidates[active]) choose(candidates[active].task.id);
            else if (typed) setError(problem);
          } else if (event.key === "Escape") {
            // Leaving with Esc must not save what was typed.
            if (typed && !floating) event.stopPropagation();
            flushSync(() => change(""));
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (!candidates.length) return;
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setMoved(
              (Math.max(active, step > 0 ? -1 : 0) + step + candidates.length) %
                candidates.length,
            );
          }
        }}
      />
      <p id={`${id}-reading`} className="predecessor-reading">
        {interpreted && (
          <>
            {interpreted.map((dependency) => (
              <span key={dependency.from} className="predecessor-reading-line">
                {describeDependency(
                  dependency,
                  name(dependency.from),
                  language,
                )}
              </span>
            ))}
            <span className="secondary">{text.enter}</span>
          </>
        )}
        {typed && !interpreted && !candidates.length && !error && problem}
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {open && candidates.length > 0 && (
        <div
          ref={list}
          id={`${id}-list`}
          role="listbox"
          aria-label={text.choose}
          className="predecessor-list"
        >
          {candidates.map(({ task: { id: from } }, index) => {
            const blocked = reason(from);
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: The combobox handles the keyboard for its options.
              // biome-ignore lint/a11y/useFocusableInteractive: The combobox keeps the focus and points to the active option.
              <div
                key={from}
                id={`${id}-${from}`}
                role="option"
                className="predecessor-option"
                aria-selected={index === active}
                aria-disabled={blocked ? true : undefined}
                // Keep the focus, so leaving the input does not save the text.
                onPointerDown={(event) => event.preventDefault()}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (!disabled) choose(from);
                }}
              >
                {name(from)}
                {blocked && <small>{blocked}</small>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
