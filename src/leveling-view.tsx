import { useState } from "react";
import {
  committedPlanKey,
  createLeveling,
  type Delays,
  scheduleWithLeveling,
} from "./leveling";
import type { Language } from "./messages";
import type { Plan } from "./plan";
import { sameValue } from "./schedule-fields";

const copy = {
  ja: {
    title: "平準化",
    horizon: "探索の終了日",
    review: "平準化案を確認",
    stage: "下書きに加える",
    staged:
      "下書きに加えました。反映メニューで GitHub への変更を確認できます。",
    restore: "前回の平準化を取り消す案を確認",
    cancel: "平準化の下書きを取り消す",
    dirty: "平準化の前に、タスクの編集を反映するか破棄してください。",
    moved: "変更される日程",
    before: "変更前",
    after: "変更後",
    clear: "解消した過負荷",
    remains: "残る過負荷",
    none: "なし",
    noChange: "日程の変更はありません。",
    retained: "元の日程に保ったタスク",
    capacity: "探索の終了日までに、必要な人員・設備の枠を確保できません。",
    constraint: "制約や依存を守って移動できる日が見つかりません。",
    anchor: "プランに基準の開始日を設定してください。",
    reverse: "終了日から逆算するプランでは平準化を使えません。",
    input:
      "日程未定、依存の循環、読み取れない割り当てや工数を確認してください。",
    horizonProblem: "探索の終了日を、プランの基準日以降に指定してください。",
    ignored: "保存済みの遅延を適用できないタスク",
  },
  en: {
    title: "Resource leveling",
    horizon: "Search through",
    review: "Preview leveling",
    stage: "Add to draft",
    staged:
      "Added to the draft. Review the GitHub changes from the apply menu.",
    restore: "Preview undoing the last leveling change",
    cancel: "Discard draft leveling",
    dirty: "Apply or discard task edits before leveling.",
    moved: "Schedule changes",
    before: "Before",
    after: "After",
    clear: "Resolved overloads",
    remains: "Remaining overloads",
    none: "None",
    noChange: "There are no schedule changes.",
    retained: "Tasks kept in place",
    capacity:
      "The required people or equipment are unavailable through the search end date.",
    constraint: "No move satisfies the schedule constraints and dependencies.",
    anchor: "Set the plan’s start date to use leveling.",
    reverse: "Leveling is unavailable for plans scheduled from a finish date.",
    input:
      "Check unscheduled tasks, dependency cycles, unreadable assignments, and effort.",
    horizonProblem:
      "Choose a search end date on or after the plan’s start date.",
    ignored: "Tasks whose saved delay no longer applies",
  },
};

export const levelingTitle = (language: Language) => copy[language].title;

type Proposal = ReturnType<typeof createLeveling>;

export function LevelingPanel({
  plan,
  language,
  clean,
  editable,
  pending,
  queue,
  cancel,
}: {
  plan: Plan;
  language: Language;
  clean: boolean;
  editable: boolean;
  pending: boolean;
  queue: (delays: Delays, key: string) => boolean;
  cancel: () => void;
}) {
  const text = copy[language];
  const [horizon, setHorizon] = useState("");
  const [preview, setPreview] = useState<{ plan: Plan; proposal: Proposal }>();
  const [staged, setStaged] = useState(false);
  const config = plan.settings?.config;
  const resources = plan.resources;
  if (!config || !resources) return null;
  const saved = plan.leveling?.delays ?? {};
  const initial = scheduleWithLeveling(plan.tasks, config, resources, saved);
  const end = [...initial.dates.values()].reduce(
    (end, { finish }) => (finish && finish > end ? finish : end),
    "",
  );
  const prior = plan.leveling?.previous;
  const schedule = preview?.proposal;
  const names = new Map(resources.resources.map(({ id, name }) => [id, name]));
  const title = (id: string) => plan.tasks.get(id)?.title ?? id;
  const ignored = Object.keys(saved).filter((id) => {
    const task = plan.tasks.get(id);
    return (
      !task ||
      Boolean(
        task.fixedStart || task.fixedFinish || task.progress || task.status,
      ) ||
      task.mode === "manual" ||
      task.mode === "alap"
    );
  });
  function show(restore: boolean) {
    if (!config || !resources) return;
    const proposal = createLeveling(
      plan.tasks,
      config,
      resources,
      saved,
      horizon || undefined,
      restore ? prior : undefined,
    );
    setStaged(false);
    setPreview({ plan, proposal });
  }
  return (
    <section className="detail-section">
      {!clean && <p>{text.dirty}</p>}
      {ignored.length > 0 && (
        <p>
          {text.ignored} · {ignored.map(title).join(", ")}
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          show(false);
        }}
      >
        <label>
          {text.horizon}
          <input
            type="date"
            value={horizon || end}
            onChange={(event) => {
              setHorizon(event.currentTarget.value);
              setPreview(undefined);
            }}
          />
        </label>
        <button type="submit">{text.review}</button>
      </form>
      {prior && !sameValue(prior, saved) && (
        <button type="button" onClick={() => show(true)}>
          {text.restore}
        </button>
      )}
      {pending && (
        <button type="button" onClick={cancel}>
          {text.cancel}
        </button>
      )}
      {staged && pending && <p role="status">{text.staged}</p>}
      {schedule?.failure && (
        <p role="alert">
          {schedule.failure === "horizon"
            ? text.horizonProblem
            : text[schedule.failure]}
        </p>
      )}
      {preview && schedule && !schedule.failure && (
        <>
          <h3>{text.moved}</h3>
          {[...schedule.after.dates].some(
            ([id, dates]) => !sameValue(schedule.before.dates.get(id), dates),
          ) ? (
            <ul>
              {[...schedule.after.dates].map(([id, dates]) => {
                const before = schedule.before.dates.get(id);
                return sameValue(before, dates) ? null : (
                  <li key={id}>
                    {title(id)}
                    <br />
                    {text.before} · {before?.start ?? "—"} –{" "}
                    {before?.finish ?? "—"}
                    <br />
                    {text.after} · {dates.start ?? "—"} – {dates.finish ?? "—"}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>{text.noChange}</p>
          )}
          {schedule.unplaced.size > 0 && (
            <>
              <h3>{text.retained}</h3>
              <ul>
                {[...schedule.unplaced].map(([id, reason]) => (
                  <li key={id}>
                    {title(id)} · {text[reason]}
                  </li>
                ))}
              </ul>
            </>
          )}
          {(
            [
              [text.clear, schedule.resolved],
              [text.remains, schedule.remaining],
            ] as const
          ).map(([label, rows]) => (
            <div key={label}>
              <h3>{label}</h3>
              {rows.length ? (
                <ul>
                  {rows.map(({ resourceId, date, excess, tasks }) => (
                    <li key={`${resourceId}:${date}`}>
                      {names.get(resourceId)} · {date} · +{excess} ·{" "}
                      {tasks.map(title).join(", ")}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{text.none}</p>
              )}
            </div>
          ))}
          <button
            type="button"
            disabled={!editable || !clean || sameValue(schedule.delays, saved)}
            onClick={async () => {
              const key = await committedPlanKey(preview.plan);
              setStaged(queue(schedule.delays, key));
            }}
          >
            {text.stage}
          </button>
        </>
      )}
    </section>
  );
}
