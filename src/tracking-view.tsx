import { type RefObject, useState } from "react";
import type { Language } from "./messages";
import type { PlanStore, Task } from "./plan";
import type { ScheduleProblem } from "./schedule";

export const trackingMessages = {
  ja: {
    details: "タスクの詳細",
    close: "詳細を閉じる",
    description: "説明",
    noDescription: "説明はありません。",
    assignees: "担当者",
    assigneeHint: "GitHub のユーザー名をカンマで区切って入力",
    saveAssignees: "担当者を更新",
    unknownAssignee:
      "リポジトリで担当者に指定できるユーザー名を確認してください。",
    assigneeError: "担当者を取得できませんでした。もう一度お試しください。",
    progress: "進捗率",
    saveProgress: "進捗率を更新",
    actualFinish: "実際の終了日",
    plannedFinish: "終了予定日",
    confirmFinishes: "仮の終了日をまとめて確定",
    complete: "タスクを完了",
    reopen: "タスクを再開",
    open: "未完了",
    completed: "完了",
    cancelled: "中止",
    workingDays: (days: number) => `${days} 稼働日`,
    slack: "余裕",
    critical: "クリティカル",
    problems: "日程の問題",
    dependency: (from: string, days: number) =>
      `${from} との依存関係を守るには ${days} 稼働日足りません。`,
    deadline: (days: number) => `期限を ${days} 稼働日超過しています。`,
    constraint: (days: number) => `日付の制約と ${days} 稼働日の差があります。`,
    planFinish: (days: number) =>
      `計画の終了日を ${days} 稼働日超過しています。`,
    actualBeforeStart: (days: number) =>
      `実際の終了日が開始日より ${days} 稼働日前です。`,
    provisional: "GitHub の終了日を確認してください。",
    save: "更新",
  },
  en: {
    details: "Task details",
    close: "Close details",
    description: "Description",
    noDescription: "No description.",
    assignees: "Assignees",
    assigneeHint: "Enter GitHub usernames separated by commas",
    saveAssignees: "Update assignees",
    unknownAssignee:
      "Check that each username can be assigned in the repository.",
    assigneeError: "Could not load assignees. Try again.",
    progress: "Progress",
    saveProgress: "Update progress",
    actualFinish: "Actual finish",
    plannedFinish: "Planned finish",
    confirmFinishes: "Confirm provisional finish dates",
    complete: "Complete task",
    reopen: "Reopen task",
    open: "Open",
    completed: "Completed",
    cancelled: "Cancelled",
    workingDays: (days: number) => `${days} workdays`,
    slack: "Slack",
    critical: "Critical",
    problems: "Schedule issues",
    dependency: (from: string, days: number) =>
      `Dependency on ${from} requires ${days} more workdays.`,
    deadline: (days: number) => `The deadline is exceeded by ${days} workdays.`,
    constraint: (days: number) =>
      `The date conflicts with a constraint by ${days} workdays.`,
    planFinish: (days: number) =>
      `The plan finish is exceeded by ${days} workdays.`,
    actualBeforeStart: (days: number) =>
      `The actual finish is ${days} workdays before the start.`,
    provisional: "Review the finish date from GitHub.",
    save: "Update",
  },
};

export function TaskDetails({
  headingRef,
  task,
  language,
  store,
  start,
  progress,
  summary,
  editable,
  canTrackProgress,
  canWriteActualFinish,
  today,
  onEdit,
  onClose,
}: {
  headingRef: RefObject<HTMLHeadingElement | null>;
  task: Task;
  language: Language;
  store: PlanStore;
  start?: string;
  progress?: number;
  summary: boolean;
  editable: boolean;
  canTrackProgress: boolean;
  canWriteActualFinish: boolean;
  today: string;
  onEdit: (patch: Partial<Task>) => boolean;
  onClose: () => void;
}) {
  const text = trackingMessages[language];
  const [percent, setPercent] = useState(String(task.progress ?? 0));
  const [finish, setFinish] = useState(task.actualFinish ?? today);
  const [assignees, setAssignees] = useState(
    (task.assignees ?? []).map(({ login }) => login).join(", "),
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const status = task.status ?? "open";

  async function saveAssignees() {
    if (!store.findAssignees || pending || !editable) return;
    setError(undefined);
    const wanted = [
      ...new Set(
        assignees
          .split(/[\s,、]+/)
          .filter(Boolean)
          .map((login) => login.replace(/^@/, "").toLowerCase()),
      ),
    ];
    if (wanted.length > 10 || wanted.includes("")) {
      setError(text.unknownAssignee);
      return;
    }
    const existing = task.assignees ?? [];
    const keep = existing.filter(({ login }) =>
      wanted.includes(login.toLowerCase()),
    );
    const lookup = wanted.filter(
      (login) => !keep.some((user) => user.login.toLowerCase() === login),
    );
    setPending(true);
    try {
      const found = lookup.length
        ? await store.findAssignees(task.repository, lookup)
        : [];
      if (found.length !== lookup.length) {
        setError(text.unknownAssignee);
        return;
      }
      const users = [...keep, ...found].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      onEdit({ assignees: users.length ? users : undefined });
    } catch {
      setError(text.assigneeError);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="wbs-panel task-details" aria-label={text.details}>
      <div className="wbs-actions">
        <h3 ref={headingRef} tabIndex={-1}>
          {task.title}
        </h3>
        <button type="button" onClick={onClose}>
          {text.close}
        </button>
      </div>
      <p>
        {text[status]}
        {progress === undefined ? "" : ` · ${progress}%`}
      </p>
      <dl>
        <dt>{text.plannedFinish}</dt>
        <dd>{task.finish ?? "—"}</dd>
        <dt>{text.actualFinish}</dt>
        <dd>{status === "completed" ? (task.actualFinish ?? "—") : "—"}</dd>
        <dt>{text.description}</dt>
        <dd className="issue-description">
          {task.description || text.noDescription}
        </dd>
        <dt>{text.assignees}</dt>
        <dd>
          {task.assignees?.map(({ login }) => `@${login}`).join(", ") || "—"}
        </dd>
      </dl>
      {editable && store.findAssignees && (
        <form
          className="wbs-actions"
          onSubmit={(event) => {
            event.preventDefault();
            void saveAssignees();
          }}
        >
          <label>
            {text.assignees}
            <input
              value={assignees}
              placeholder={text.assigneeHint}
              disabled={pending}
              onChange={(event) => setAssignees(event.currentTarget.value)}
            />
          </label>
          <button type="submit" disabled={pending}>
            {text.saveAssignees}
          </button>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
      {editable && !summary && status === "open" && canTrackProgress && (
        <form
          className="wbs-actions"
          onSubmit={(event) => {
            event.preventDefault();
            const progress = Number(percent);
            onEdit({
              progress,
              ...(progress >= 1
                ? {
                    start:
                      (task.progress ?? 0) >= 1
                        ? (task.start ?? start)
                        : (start ?? task.start),
                  }
                : {}),
            });
          }}
        >
          <label>
            {text.progress}
            <input
              type="number"
              min="0"
              max="100"
              step="any"
              required
              value={percent}
              onChange={(event) => setPercent(event.currentTarget.value)}
            />
          </label>
          <button type="submit">{text.saveProgress}</button>
        </form>
      )}
      {editable &&
        !summary &&
        canWriteActualFinish &&
        status !== "cancelled" && (
          <form
            className="wbs-actions"
            onSubmit={(event) => {
              event.preventDefault();
              if (!finish || (start && finish < start)) return;
              onEdit({
                status: "completed",
                actualFinish: finish,
                start: start ?? task.start,
              });
            }}
          >
            <label>
              {text.actualFinish}
              <input
                type="date"
                min={start}
                required
                value={finish}
                onChange={(event) => setFinish(event.currentTarget.value)}
              />
            </label>
            <button type="submit">
              {status === "open" ? text.complete : text.save}
            </button>
          </form>
        )}
      {editable && status !== "open" && (
        <button
          type="button"
          onClick={() => onEdit({ status: undefined, actualFinish: undefined })}
        >
          {text.reopen}
        </button>
      )}
    </section>
  );
}

export function ScheduleIssues({
  language,
  problems,
  tasks,
  canConfirm,
  onSelect,
  onConfirm,
}: {
  language: Language;
  problems: ScheduleProblem[];
  tasks: ReadonlyMap<string, Task>;
  canConfirm: boolean;
  onSelect: (id: string) => void;
  onConfirm: (dates: ReadonlyMap<string, string>) => void;
}) {
  const text = trackingMessages[language];
  const provisional = problems.filter(
    (problem) => problem.kind === "provisional",
  );
  const taskTitle = (id: string) => tasks.get(id)?.title ?? id;
  return (
    <details className="wbs-panel schedule-issues">
      <summary>
        {text.problems} ({problems.length})
      </summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const input = new FormData(event.currentTarget);
          const dates = new Map(
            provisional.map(({ id }) => [id, String(input.get(id) ?? "")]),
          );
          onConfirm(dates);
        }}
      >
        <ul>
          {problems.map((problem) => {
            const { id, kind } = problem;
            const title = taskTitle(id);
            const message =
              kind === "cycle"
                ? problem.path.map(taskTitle).join(" → ")
                : kind === "dependency"
                  ? text.dependency(taskTitle(problem.from), problem.days)
                  : kind === "provisional"
                    ? text.provisional
                    : text[kind](problem.days);
            return (
              <li
                key={`${id}:${kind}:${kind === "dependency" ? problem.from : kind === "cycle" ? problem.path.join("/") : ""}`}
              >
                <button type="button" onClick={() => onSelect(id)}>
                  {title}
                </button>{" "}
                {message}
                {kind === "provisional" &&
                  (canConfirm ? (
                    <label>
                      {text.actualFinish}
                      <input
                        name={id}
                        type="date"
                        min={tasks.get(id)?.start}
                        required
                        key={problem.date}
                        defaultValue={problem.date}
                      />
                    </label>
                  ) : (
                    <time dateTime={problem.date}>{problem.date}</time>
                  ))}
              </li>
            );
          })}
        </ul>
        {canConfirm && provisional.length > 0 && (
          <button type="submit">{text.confirmFinishes}</button>
        )}
      </form>
    </details>
  );
}
