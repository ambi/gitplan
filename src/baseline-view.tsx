import { useEffect, useEffectEvent, useState } from "react";
import {
  type Baseline,
  type BaselineEntry,
  captureBaseline,
  compareBaseline,
} from "./baseline";
import { GitHubError } from "./github";
import { committedPlanKey } from "./leveling";
import { type Language, messages } from "./messages";
import type { Plan, PlanStore } from "./plan";

const copy = {
  ja: {
    title: "ベースライン",
    setup: "計画の変更を GitHub に反映してから保存してください。",
    name: "ベースライン名",
    preview: "保存内容を確認",
    save: "ベースラインを保存",
    select: "比較するベースライン",
    task: "タスク",
    saved: "保存時の日程",
    current: "現在の日程",
    start: "開始差（日）",
    finish: "終了差（日）",
    status: "状態",
    scheduled: "計画済み",
    added: "追加",
    removed: "Project から除外",
    cancelled: "中止",
    unscheduled: "日程未定",
    listed: "保存時",
    unnamedTask: (wbs: string) => `タスク ${wbs}`,
    noRecords: "保存済みのベースラインはありません。",
    history: "保存内容は設定用リポジトリと Git の履歴に残ります。",
    invalid: "割り当てと工数を確認してから、もう一度プレビューしてください。",
  },
  en: {
    title: "Baselines",
    setup: "Apply pending changes to GitHub before saving a baseline.",
    name: "Baseline name",
    preview: "Review baseline",
    save: "Save baseline",
    select: "Compare with baseline",
    task: "Task",
    saved: "Saved dates",
    current: "Current dates",
    start: "Start difference (days)",
    finish: "Finish difference (days)",
    status: "Status",
    scheduled: "Scheduled",
    added: "Added",
    removed: "Removed from project",
    cancelled: "Cancelled",
    unscheduled: "Unscheduled",
    listed: "At save",
    unnamedTask: (wbs: string) => `Task ${wbs}`,
    noRecords: "There are no saved baselines.",
    history:
      "The saved baseline remains in the settings repository and its Git history.",
    invalid: "Check assignments and effort before previewing again.",
  },
};
export const baselineTitle = (language: Language) => copy[language].title;
export const baselineDateLabel = (language: Language) => copy[language].saved;

export function BaselinePanel({
  plan,
  current,
  store,
  language,
  canSave,
  busy,
  baseline,
  onSelect,
  onSave,
}: {
  plan: Plan;
  current: Plan["tasks"];
  store: PlanStore;
  language: Language;
  canSave: boolean;
  busy: boolean;
  baseline?: Baseline;
  onSelect: (baseline?: Baseline) => void;
  onSave: (
    baseline: Baseline,
    key: string,
  ) => Promise<BaselineEntry | undefined>;
}) {
  const text = copy[language];
  const [entries, setEntries] = useState<BaselineEntry[]>();
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [preview, setPreview] = useState<{ snapshot: Baseline; key: string }>();
  const [problem, setProblem] = useState<string>();
  const [reading, setReading] = useState(false);
  const { viewerId } = plan;
  const projectId = plan.project.id;
  const repository = plan.settings?.repository;
  const showError = (error: unknown) =>
    setProblem(
      messages[language].errors[
        error instanceof GitHubError ? error.kind : "network"
      ],
    );
  const list = useEffectEvent((signal: AbortSignal) => {
    void store.listBaselines(plan, signal).then(
      (entries) => {
        if (!signal.aborted) setEntries(entries);
      },
      (error: unknown) => {
        if (!signal.aborted) showError(error);
      },
    );
  });
  useEffect(() => {
    if (!viewerId || !projectId || !repository) return;
    const controller = new AbortController();
    list(controller.signal);
    return () => controller.abort();
  }, [viewerId, projectId, repository]);

  const read = useEffectEvent((value: string, signal: AbortSignal) => {
    setReading(true);
    setProblem(undefined);
    onSelect();
    void store
      .readBaseline(plan, value, signal)
      .then(
        (saved) => {
          if (!signal.aborted) onSelect(saved);
        },
        (error: unknown) => {
          if (!signal.aborted) {
            onSelect();
            showError(error);
          }
        },
      )
      .finally(() => {
        if (!signal.aborted) setReading(false);
      });
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh access to saved tasks whenever the current issue data is reloaded.
  useEffect(() => {
    if (!id || !viewerId) return;
    const controller = new AbortController();
    read(id, controller.signal);
    return () => controller.abort();
  }, [id, viewerId, plan.tasks]);

  const rows = baseline && compareBaseline(baseline, current);
  const dates = (task?: { start?: string; finish?: string }) =>
    task?.start || task?.finish
      ? `${task.start ?? "—"} – ${task.finish ?? "—"}`
      : "—";
  const difference = (days?: number) =>
    days === undefined ? "—" : days > 0 ? `+${days}` : String(days);
  return (
    <section className="detail-section">
      {!canSave && plan.canInitialize && <p>{text.setup}</p>}
      {plan.canInitialize && (
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            if (!canSave) return;
            setProblem(undefined);
            const snapshot = captureBaseline(
              plan,
              crypto.randomUUID(),
              name,
              new Date().toISOString(),
            );
            if (!snapshot) {
              setProblem(text.invalid);
              return;
            }
            setPreview({ snapshot, key: await committedPlanKey(plan) });
          }}
        >
          <label>
            {text.name}
            <input
              value={name}
              required
              onChange={(event) => {
                setName(event.currentTarget.value);
                setPreview(undefined);
              }}
            />
          </label>
          <button type="submit" disabled={!canSave || busy}>
            {text.preview}
          </button>
        </form>
      )}
      {problem && <p role="alert">{problem}</p>}
      {preview && (
        <div className="detail-section">
          <h3>{preview.snapshot.name}</h3>
          <p>
            {text.history} {plan.settings?.repository}
          </p>
          <ul>
            {preview.snapshot.tasks.map((task) => (
              <li key={task.id}>
                {plan.tasks.get(task.id)?.title ?? text.unnamedTask(task.wbs)} ·{" "}
                {dates(task)}
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={!canSave || busy}
            onClick={async () => {
              const saved = await onSave(preview.snapshot, preview.key);
              if (!saved) return;
              setEntries((entries) => [
                saved,
                ...(entries ?? []).filter((entry) => entry.id !== saved.id),
              ]);
              setPreview(undefined);
              setName("");
              onSelect();
              setId(saved.id);
            }}
          >
            {text.save}
          </button>
        </div>
      )}
      {entries?.length ? (
        <label>
          {text.select}
          <select
            value={id}
            onChange={(event) => {
              setId(event.currentTarget.value);
              setReading(false);
              onSelect();
            }}
          >
            <option value="">—</option>
            {entries.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name} ·{" "}
                {new Date(entry.savedAt).toLocaleString(language)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        entries && <p>{text.noRecords}</p>
      )}
      {rows && !reading && (
        <div className="resource-load-scroll">
          <table className="resource-load">
            <thead>
              <tr>
                {[
                  text.task,
                  text.saved,
                  text.current,
                  text.start,
                  text.finish,
                  text.status,
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row">
                    {row.current?.title ??
                      text.unnamedTask(row.saved?.wbs ?? "")}
                  </th>
                  <td>{dates(row.saved)}</td>
                  <td>{dates(row.current)}</td>
                  <td>{difference(row.startDelta)}</td>
                  <td>{difference(row.finishDelta)}</td>
                  <td>{text[row.kind]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
