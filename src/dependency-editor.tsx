import { useId, useMemo, useRef, useState } from "react";
import { linkBlock } from "./gantt-drag";
import { ganttMessages } from "./gantt-tip";
import type { Language } from "./messages";
import type { Dependency, PlanSettings, Task, TaskRow } from "./plan";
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
    lagHint: "ラグは、正の数なら空ける日数、負の数なら前倒しする日数です。",
    lagDays: (days: number) =>
      days > 0 ? `${days} 稼働日空ける` : `${-days} 稼働日前倒し`,
    choose: "追加する先行タスク",
    placeholder: "タスクを選択",
    add: "先行タスクを追加",
    remove: "外す",
    outside: "計画に含まれないタスク",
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
    lagHint: "A positive lag adds days between tasks. A negative lag overlaps.",
    lagDays: (days: number) =>
      days > 0 ? `${days} workdays later` : `${-days} workdays earlier`,
    choose: "Predecessor to add",
    placeholder: "Choose a task",
    add: "Add predecessor",
    remove: "Remove",
    outside: "Not in this plan",
  },
};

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
  onEdit,
}: {
  task: Task;
  rows: readonly TaskRow[];
  tasks: ReadonlyMap<string, Task>;
  calendar: PlanSettings["calendar"];
  language: Language;
  editable: boolean;
  disabled: boolean;
  /** Receives the predecessors in this plan and tells whether they were saved. */
  onEdit: (dependencies: Dependency[]) => boolean;
}) {
  const text = dependencyMessages[language];
  const id = useId();
  const chooser = useRef<HTMLSelectElement>(null);
  const [chosen, setChosen] = useState("");
  const all = taskDependencies(task);
  const local = all.filter(({ from }) => tasks.has(from));
  const outside = all.filter(({ from }) => !tasks.has(from));
  const wbs = useMemo(
    () => new Map(rows.map((row) => [row.task.id, row.wbs])),
    [rows],
  );
  const block = useMemo(
    () => linkBlock(tasks, calendar, { to: task.id }),
    [tasks, calendar, task.id],
  );
  const name = (from: string) =>
    `${wbs.get(from) ?? ""} ${tasks.get(from)?.title ?? from}`.trim();
  const unreadable = Boolean(task.dependencyText && !task.dependencyDetails);

  function replace(from: string, patch: Partial<Dependency>) {
    return onEdit(
      local.map((entry) =>
        entry.from === from ? { ...entry, ...patch } : entry,
      ),
    );
  }

  return (
    <section
      className="wbs-panel dependency-editor"
      aria-labelledby={`${id}-title`}
    >
      <h4 id={`${id}-title`}>{text.title}</h4>
      {unreadable && (
        <p className="schedule-warning">
          {scheduleMessages[language].invalidRemote}
        </p>
      )}
      {all.length === 0 && <p className="secondary">{text.none}</p>}
      <ul className="dependency-list">
        {local.map(({ from, type, lag }) => (
          <li key={from} className="dependency-row">
            <span className="dependency-name">{name(from)}</span>
            {editable && !unreadable ? (
              <>
                <select
                  aria-label={`${name(from)} · ${text.type}`}
                  value={type}
                  disabled={disabled}
                  onChange={(event) => {
                    const { value } = event.currentTarget;
                    const next = dependencyTypes.find((type) => type === value);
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
                <button
                  type="button"
                  aria-label={`${text.remove} · ${name(from)}`}
                  disabled={disabled}
                  onClick={() => {
                    if (onEdit(local.filter((entry) => entry.from !== from)))
                      chooser.current?.focus();
                  }}
                >
                  {text.remove}
                </button>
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
        ))}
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
        <>
          <form
            className="wbs-actions"
            onSubmit={(event) => {
              event.preventDefault();
              if (!chosen || block(chosen)) return;
              if (onEdit([...local, { from: chosen, type: "FS", lag: 0 }])) {
                setChosen("");
                chooser.current?.focus();
              }
            }}
          >
            <label>
              {text.choose}
              <select
                ref={chooser}
                name="predecessor"
                required
                value={chosen}
                disabled={disabled}
                onChange={(event) => setChosen(event.currentTarget.value)}
              >
                <option value="">{text.placeholder}</option>
                {rows.map(({ task: { id, title, status }, wbs }) => {
                  const reason = block(id);
                  if (reason === "self" || reason === "linked") return null;
                  if (status === "cancelled") return null;
                  return (
                    <option key={id} value={id} disabled={Boolean(reason)}>
                      {title} ({wbs})
                      {reason &&
                        ` · ${ganttMessages[language].linkBlock[reason]}`}
                    </option>
                  );
                })}
              </select>
            </label>
            <button type="submit" disabled={disabled}>
              {text.add}
            </button>
          </form>
          <p className="secondary">{text.lagHint}</p>
        </>
      )}
    </section>
  );
}
