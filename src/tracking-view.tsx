import type { ReactNode } from "react";
import { useState } from "react";
import { progressEdit } from "./cell-edits";
import { FieldInput } from "./field-input";
import { Icon } from "./icon";
import type { Language } from "./messages";
import type { PlanStore, Task, TaskRow } from "./plan";
import type { ScheduleProblem } from "./schedule";

const workdays = (days: number) =>
  `${days} ${days === 1 ? "workday" : "workdays"}`;

export const trackingMessages = {
  ja: {
    details: "タスクの詳細",
    close: "詳細を閉じる",
    description: "説明",
    noDescription: "説明はありません。",
    assignees: "担当者",
    assigneeHint: "GitHub のユーザー名をカンマで区切って入力",
    unknownAssignee:
      "リポジトリで担当者に指定できるユーザー名を確認してください。",
    assigneeError: "担当者を取得できませんでした。もう一度お試しください。",
    progress: "進捗率",
    progressLabel: "進捗率（%）",
    invalidProgress: "0 から 100 までの数値を入力してください。",
    invalidFinish: "開始日以降の日付を入力してください。",
    actualFinish: "作業が終わった日",
    confirmFinishes: "終了日を保存",
    complete: "タスクを完了",
    reopen: "タスクを再開",
    open: "未完了",
    completed: "完了",
    cancelled: "中止",
    workingDays: (days: number) => `${days} 稼働日`,
    slack: "余裕",
    critical: "クリティカル",
    problems: "確認が必要なタスク",
    openTask: "タスクの詳細を開く",
    dependency: (from: string, days: number) =>
      `「${from}」との順序を守るには、あと ${days} 稼働日後ろにずらす必要があります。`,
    deadline: (days: number) => `終了日が、期限を ${days} 稼働日過ぎています。`,
    constraint: (days: number) =>
      `日付の制約と ${days} 稼働日ずれています。制約か日程を見直してください。`,
    planFinish: (days: number) =>
      `終了日が、プランの終了日を ${days} 稼働日過ぎています。`,
    actualBeforeStart: (days: number) =>
      `作業が終わった日が、開始日より ${days} 稼働日早くなっています。`,
    cycle: (path: string) => `先行タスクが循環しています: ${path}`,
    provisionalTitle: "作業が終わった日の確認",
    provisional:
      "GitHub で完了にしたタスクです。完了にした日を、作業が終わった日として仮に使っています。",
    provisionalAction: "違っていれば日付を直して、保存してください。",
  },
  en: {
    details: "Task details",
    close: "Close details",
    description: "Description",
    noDescription: "No description.",
    assignees: "Assignees",
    assigneeHint: "Enter GitHub usernames separated by commas",
    unknownAssignee:
      "Check that each username can be assigned in the repository.",
    assigneeError: "Could not load assignees. Try again.",
    progress: "Progress",
    progressLabel: "Progress (%)",
    invalidProgress: "Enter a number from 0 to 100.",
    invalidFinish: "Enter a date on or after the start.",
    actualFinish: "Actual finish",
    confirmFinishes: "Save finish dates",
    complete: "Complete task",
    reopen: "Reopen task",
    open: "Open",
    completed: "Completed",
    cancelled: "Cancelled",
    workingDays: (days: number) => `${days} workdays`,
    slack: "Slack",
    critical: "Critical",
    problems: "Tasks to check",
    openTask: "Open the task details",
    dependency: (from: string, days: number) =>
      `This must move ${workdays(days)} later to follow “${from}”.`,
    deadline: (days: number) =>
      `The finish is ${workdays(days)} after the deadline.`,
    constraint: (days: number) =>
      `The dates are ${workdays(days)} outside a date constraint. Review the constraint or the schedule.`,
    planFinish: (days: number) =>
      `The finish is ${workdays(days)} after the plan finish.`,
    actualBeforeStart: (days: number) =>
      `The actual finish is ${workdays(days)} before the start.`,
    cycle: (path: string) => `The predecessors form a circle: ${path}`,
    provisionalTitle: "Check when the work finished",
    provisional:
      "These tasks were closed on GitHub. GitPlan is using the day each was closed as the day the work finished.",
    provisionalAction: " Correct any date that is wrong, then save.",
  },
};

export function TaskDetails({
  task,
  language,
  store,
  start,
  progress,
  summary,
  editable,
  disabled,
  blocked,
  canTrackProgress,
  canWriteActualFinish,
  today,
  onEdit,
  onAbandon,
  children,
}: {
  task: Task;
  language: Language;
  store: PlanStore;
  start?: string;
  progress?: number;
  summary: boolean;
  /** Whether the viewer may edit this plan at all. */
  editable: boolean;
  /** Whether editing is on hold, for example while changes are applied. */
  disabled: boolean;
  /** Why an edit was refused while editing is on hold. */
  blocked: string;
  canTrackProgress: boolean;
  canWriteActualFinish: boolean;
  today: string;
  onEdit: (patch: Partial<Task>) => boolean;
  onAbandon: (label: string) => void;
  /** The schedule and the predecessors, shown after the progress. */
  children: ReactNode;
}) {
  const text = trackingMessages[language];
  const [finish, setFinish] = useState(task.actualFinish ?? today);
  const status = task.status ?? "open";
  const edit = (patch: Partial<Task>) => (onEdit(patch) ? undefined : blocked);
  const field = { readOnly: disabled, onAbandon };

  async function saveAssignees(value: string) {
    if (!store.findAssignees) return undefined;
    const wanted = [
      ...new Set(
        value
          .split(/[\s,、]+/)
          .filter(Boolean)
          .map((login) => login.replace(/^@/, "").toLowerCase()),
      ),
    ];
    if (wanted.length > 10 || wanted.includes("")) return text.unknownAssignee;
    const keep = (task.assignees ?? []).filter(({ login }) =>
      wanted.includes(login.toLowerCase()),
    );
    const lookup = wanted.filter(
      (login) => !keep.some((user) => user.login.toLowerCase() === login),
    );
    try {
      const found = lookup.length
        ? await store.findAssignees(task.repository, lookup)
        : [];
      if (found.length !== lookup.length) return text.unknownAssignee;
      const users = [...keep, ...found].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      return edit({ assignees: users.length ? users : undefined });
    } catch {
      return text.assigneeError;
    }
  }

  function saveProgress(value: string) {
    const patch = progressEdit(task, start, value);
    return patch ? edit(patch) : text.invalidProgress;
  }

  function complete(actualFinish: string) {
    if (!actualFinish || (start && actualFinish < start))
      return text.invalidFinish;
    return edit({
      status: "completed",
      actualFinish,
      start: start ?? task.start,
    });
  }

  const canComplete = editable && !summary && canWriteActualFinish;
  return (
    <div className="task-details">
      <section className="detail-section" aria-label={text.progress}>
        <p>
          <strong>{text[status]}</strong>
          {progress === undefined ? "" : ` · ${progress}%`}
        </p>
        {editable && !summary && status === "open" && canTrackProgress && (
          <FieldInput
            {...field}
            type="number"
            name="progress"
            min="0"
            max="100"
            label={text.progressLabel}
            value={String(task.progress ?? 0)}
            invalid={text.invalidProgress}
            onSave={saveProgress}
          />
        )}
        {status === "completed" &&
          (canComplete ? (
            <FieldInput
              {...field}
              type="date"
              name="actualFinish"
              min={start}
              label={text.actualFinish}
              value={task.actualFinish ?? ""}
              invalid={text.invalidFinish}
              onSave={complete}
            />
          ) : (
            <p className="detail-field">
              <span>{text.actualFinish}</span>
              <span>{task.actualFinish ?? "—"}</span>
            </p>
          ))}
        {canComplete && status === "open" && (
          <form
            className="complete-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!disabled) complete(finish);
            }}
          >
            <label>
              {text.actualFinish}
              <input
                type="date"
                name="actualFinish"
                min={start}
                required
                value={finish}
                onChange={(event) => setFinish(event.currentTarget.value)}
              />
            </label>
            <button type="submit" disabled={disabled}>
              {text.complete}
            </button>
          </form>
        )}
        {editable && status !== "open" && (
          <button
            type="button"
            disabled={disabled}
            onClick={() =>
              onEdit({ status: undefined, actualFinish: undefined })
            }
          >
            {text.reopen}
          </button>
        )}
      </section>
      {children}
      <section className="detail-section" aria-label={text.assignees}>
        {editable && store.findAssignees ? (
          <FieldInput
            {...field}
            name="assignees"
            label={text.assignees}
            placeholder={text.assigneeHint}
            value={(task.assignees ?? []).map(({ login }) => login).join(", ")}
            invalid={text.unknownAssignee}
            onSave={saveAssignees}
          />
        ) : (
          <p className="detail-field">
            <span>{text.assignees}</span>
            {task.assignees?.map(({ login }) => `@${login}`).join(", ") || "—"}
          </p>
        )}
      </section>
      <section className="detail-section" aria-label={text.description}>
        <h3>{text.description}</h3>
        <p className="issue-description">
          {task.description || text.noDescription}
        </p>
      </section>
    </div>
  );
}

/** Lists each task once, with what is wrong and what to do about it. */
export function ScheduleIssues({
  language,
  problems,
  rows,
  canConfirm,
  onSelect,
  onConfirm,
}: {
  language: Language;
  problems: ScheduleProblem[];
  rows: readonly TaskRow[];
  canConfirm: boolean;
  onSelect: (id: string) => void;
  onConfirm: (dates: ReadonlyMap<string, string>) => void;
}) {
  const text = trackingMessages[language];
  const known = new Map(rows.map((row) => [row.task.id, row]));
  const title = (id: string) => known.get(id)?.task.title ?? id;
  const provisional = problems.filter(
    (problem) => problem.kind === "provisional",
  );
  const messages = new Map<string, string[]>();
  for (const problem of problems) {
    if (problem.kind === "provisional") continue;
    const message =
      problem.kind === "cycle"
        ? text.cycle(problem.path.map(title).join(" → "))
        : problem.kind === "dependency"
          ? text.dependency(title(problem.from), problem.days)
          : text[problem.kind](problem.days);
    messages.set(problem.id, [...(messages.get(problem.id) ?? []), message]);
  }
  const taskButton = (id: string, details: string[] = []) => (
    <button type="button" title={text.openTask} onClick={() => onSelect(id)}>
      <span>
        <span className="secondary">{known.get(id)?.wbs}</span>{" "}
        <strong>{title(id)}</strong>
        {details.map((message) => (
          <small key={message}>{message}</small>
        ))}
      </span>
      <Icon name="next" />
    </button>
  );
  return (
    <div className="schedule-issues">
      {messages.size > 0 && (
        <section aria-label={text.problems}>
          <h2>{text.problems}</h2>
          <ul>
            {[...messages].map(([id, details]) => (
              <li key={id}>{taskButton(id, details)}</li>
            ))}
          </ul>
        </section>
      )}
      {provisional.length > 0 && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const input = new FormData(event.currentTarget);
            onConfirm(
              new Map(
                provisional.map(({ id }) => [id, String(input.get(id) ?? "")]),
              ),
            );
          }}
        >
          <h2>{text.provisionalTitle}</h2>
          <p>
            {text.provisional}
            {canConfirm && text.provisionalAction}
          </p>
          <ul>
            {provisional.map(({ id, date }) => (
              <li key={id}>
                {taskButton(id)}
                {canConfirm ? (
                  <input
                    name={id}
                    type="date"
                    aria-label={`${text.actualFinish} · ${title(id)}`}
                    min={known.get(id)?.task.start}
                    required
                    key={date}
                    defaultValue={date}
                  />
                ) : (
                  <time dateTime={date}>{date}</time>
                )}
              </li>
            ))}
          </ul>
          {canConfirm && (
            <button type="submit" className="primary">
              {text.confirmFinishes}
            </button>
          )}
        </form>
      )}
    </div>
  );
}
