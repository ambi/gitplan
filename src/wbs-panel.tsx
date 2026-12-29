import { GitHubError } from "./github";
import { type Language, messages } from "./messages";
import type { useWbs } from "./use-wbs";
import { wbsMessages } from "./wbs-messages";

export function WbsPanel({
  wbs,
  language,
}: {
  wbs: ReturnType<typeof useWbs>;
  language: Language;
}) {
  const text = wbsMessages[language];
  const general = messages[language];
  const problem = (error: NonNullable<typeof wbs.problem>) =>
    error instanceof GitHubError ? general.errors[error.kind] : text[error];
  const taskTitle = (id?: string) =>
    id ? (wbs.plan.tasks.get(id)?.title ?? id) : text.root;

  return (
    <>
      {wbs.problem && (
        <p className="notice error" role="alert">
          {problem(wbs.problem)}{" "}
          {wbs.rateBlocked &&
            general.retryAfter(
              new Intl.DateTimeFormat(language, {
                dateStyle: "medium",
                timeStyle: "medium",
              }).format(wbs.rateUntil),
            )}
        </p>
      )}
      {wbs.syncProblem && (
        <p className="notice" role="status">
          {text.sync} {problem(wbs.syncProblem)}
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
                <div className="wbs-actions">
                  <button
                    type="button"
                    onClick={() => wbs.choose(conflict, true)}
                  >
                    {text.keepLocal} ·{" "}
                    {conflict.local ||
                      (conflict.kind === "presence" ? text.absent : text.root)}
                  </button>
                  <button
                    type="button"
                    onClick={() => wbs.choose(conflict, false)}
                  >
                    {text.keepRemote} ·{" "}
                    {conflict.remote ||
                      (conflict.kind === "presence" ? text.absent : text.root)}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {wbs.reviewing &&
        wbs.changes.length > 0 &&
        wbs.draft.conflicts.length === 0 && (
          <section className="wbs-panel" aria-labelledby="wbs-preview">
            <h3 id="wbs-preview">{text.preview}</h3>
            <ul>
              {wbs.changes.map((change) => {
                if (change.kind === "order") {
                  return (
                    <li key={`order:${change.parent?.id ?? ""}`}>
                      {text.orderChange(
                        change.parent?.title ?? text.root,
                        change.tasks.map(({ title }) => title).join(" → "),
                      )}
                    </li>
                  );
                }
                const { task, previous, kind } = change;
                const message = {
                  add: () =>
                    text.addChange(
                      task.title,
                      task.repository,
                      taskTitle(task.parent),
                    ),
                  remove: () => text.removeChange(task.title),
                  title: () =>
                    text.renameChange(previous?.title ?? "", task.title),
                  parent: () =>
                    text.parentChange(task.title, taskTitle(task.parent)),
                };
                return <li key={`${kind}:${task.id}`}>{message[kind]()}</li>;
              })}
            </ul>
            <div className="wbs-actions">
              <button
                type="button"
                className="primary"
                disabled={wbs.applying || wbs.rateBlocked}
                onClick={() => void wbs.apply()}
              >
                {text.apply}
              </button>
              <button
                type="button"
                disabled={wbs.applying}
                onClick={wbs.closeReview}
              >
                {text.cancel}
              </button>
            </div>
          </section>
        )}
    </>
  );
}
