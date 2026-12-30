import { GitHubError } from "./github";
import { type Language, messages } from "./messages";
import { scheduleMessages } from "./schedule-view";
import type { useWbs } from "./use-wbs";
import { wbsMessages } from "./wbs-messages";

type Props = { wbs: ReturnType<typeof useWbs>; language: Language };

function problemText(
  error: NonNullable<Props["wbs"]["problem"]>,
  language: Language,
) {
  return error instanceof GitHubError
    ? messages[language].errors[error.kind]
    : wbsMessages[language][error];
}

export function ApplyProblem({ wbs, language }: Props) {
  if (!wbs.problem) return null;
  return (
    <p className="notice error" role="alert">
      {problemText(wbs.problem, language)}{" "}
      {wbs.rateBlocked &&
        messages[language].retryAfter(
          new Intl.DateTimeFormat(language, {
            dateStyle: "medium",
            timeStyle: "medium",
          }).format(wbs.rateUntil),
        )}
    </p>
  );
}

export function WbsPanel({ wbs, language }: Props) {
  const text = wbsMessages[language];
  const schedule = scheduleMessages[language];
  return (
    <>
      {!wbs.reviewing && !wbs.discard && (
        <ApplyProblem wbs={wbs} language={language} />
      )}
      {wbs.syncProblem && (
        <p className="notice" role="status">
          {text.sync} {problemText(wbs.syncProblem, language)}
        </p>
      )}
      {wbs.draft.conflicts.length > 0 && (
        <section className="wbs-panel" aria-labelledby="wbs-conflicts">
          <h3 id="wbs-conflicts">{text.conflicts}</h3>
          <ul>
            {wbs.draft.conflicts.map((conflict) => (
              <li key={conflict.key}>
                <p>
                  {conflict.title || text.root} · {text.conflict[conflict.kind]}
                </p>
                {conflict.kind === "automaticDates" ? (
                  <>
                    <p>
                      {schedule.externalDates} {conflict.remote}
                    </p>
                    <div className="wbs-actions">
                      <button
                        type="button"
                        disabled={wbs.applying || !conflict.remote}
                        onClick={() =>
                          wbs.chooseAutomaticDates(conflict, "fixed")
                        }
                      >
                        {schedule.fixed}
                      </button>
                      <button
                        type="button"
                        disabled={wbs.applying}
                        onClick={() =>
                          wbs.chooseAutomaticDates(conflict, "manual")
                        }
                      >
                        {schedule.keepManual}
                      </button>
                      <button
                        type="button"
                        disabled={wbs.applying}
                        onClick={() =>
                          wbs.chooseAutomaticDates(conflict, "recalculate")
                        }
                      >
                        {schedule.recalculate}
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="wbs-actions">
                    <button
                      type="button"
                      disabled={wbs.applying}
                      onClick={() => wbs.choose(conflict, true)}
                    >
                      {text.keepLocal} ·{" "}
                      {conflict.local ||
                        (conflict.kind === "presence"
                          ? text.absent
                          : text.root)}
                    </button>
                    <button
                      type="button"
                      disabled={wbs.applying}
                      onClick={() => wbs.choose(conflict, false)}
                    >
                      {text.keepRemote} ·{" "}
                      {conflict.remote ||
                        (conflict.kind === "presence"
                          ? text.absent
                          : text.root)}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={wbs.applying || !wbs.editable}
            onClick={() => wbs.confirmDiscard(true)}
          >
            {text.discard}
          </button>
        </section>
      )}
    </>
  );
}
