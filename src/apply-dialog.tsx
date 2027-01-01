import { useLayoutEffect, useRef } from "react";
import type { Language } from "./messages";
import type { Task } from "./plan";
import { taskDependencies } from "./schedule";
import { scheduleMessages } from "./schedule-view";
import { trackingMessages } from "./tracking-view";
import type { useWbs } from "./use-wbs";
import {
  type ChangeGroup,
  changedSpan,
  type DiffField,
  groupChanges,
} from "./wbs-diff";
import { wbsMessages } from "./wbs-messages";
import { applyProblem } from "./wbs-panel";

type Wbs = ReturnType<typeof useWbs>;

const taskName = ({ title, number }: Task) =>
  number > 0 ? `${title} #${number}` : title;

function ChangeTable({
  groups,
  wbs,
  language,
}: {
  groups: ChangeGroup[];
  wbs: Wbs;
  language: Language;
}) {
  const text = wbsMessages[language];
  const schedule = scheduleMessages[language];
  const tracking = trackingMessages[language];
  const before = new Map(wbs.draft.base.map((task) => [task.id, task]));
  const titleOf = (id: string) =>
    (wbs.plan.tasks.get(id) ?? before.get(id))?.title ?? id;
  const labels: Record<DiffField, string> = {
    ...schedule.constraints,
    title: text.title,
    repository: text.repository,
    parent: text.conflict.parent,
    blockedBy: schedule.predecessor,
    start: schedule.start,
    finish: schedule.finish,
    mode: schedule.mode,
    duration: schedule.duration,
    fixedStart: schedule.fixedStart,
    fixedFinish: schedule.fixedFinish,
    deadline: schedule.deadline,
    progress: tracking.progress,
    actualFinish: tracking.actualFinish,
    status: text.status,
    assignees: tracking.assignees,
    resourceAssignments:
      language === "ja" ? "リソースの割り当て" : "Resource assignments",
    effortMinutes: language === "ja" ? "工数（分）" : "Effort (minutes)",
  };
  function value(field: DiffField, task?: Task) {
    if (!task) return "—";
    switch (field) {
      case "parent":
        return task.parent ? titleOf(task.parent) : text.root;
      case "blockedBy":
        return (
          taskDependencies(task)
            .map(
              ({ from, type, lag }) =>
                `${titleOf(from)} ${type}${lag > 0 ? "+" : ""}${lag || ""}`,
            )
            .join(", ") || "—"
        );
      case "mode":
        return task.mode ? schedule[task.mode] : "—";
      case "status":
        return tracking[task.status ?? "open"];
      case "progress":
        return task.progress === undefined ? "—" : `${task.progress}%`;
      case "assignees":
        return (
          task.assignees?.map(({ login }) => `@${login}`).join(", ") || "—"
        );
      default:
        return String(task[field] ?? "—");
    }
  }

  return (
    <table className="change-table">
      <thead>
        <tr>
          <th scope="col">{text.changedField}</th>
          <th scope="col">{text.before}</th>
          <th scope="col">{text.after}</th>
        </tr>
      </thead>
      {groups.map((group) => {
        if (group.kind === "order") {
          const [from, to] = changedSpan(group.before, group.after);
          return (
            <tbody key={`order:${group.parent?.id ?? ""}`}>
              <tr>
                <th scope="rowgroup" colSpan={3}>
                  {group.parent ? taskName(group.parent) : text.root}
                </th>
              </tr>
              <tr>
                <th scope="row">{text.childOrder}</th>
                <td>{from.join(" → ") || "—"}</td>
                <td>{to.join(" → ")}</td>
              </tr>
            </tbody>
          );
        }
        const { kind, task, previous, fields } = group;
        return (
          <tbody key={`${kind}:${task.id}`}>
            <tr>
              <th scope="rowgroup" colSpan={3}>
                {taskName(task)}
                {kind !== "change" && (
                  <span className="change-kind">{text.changeKind[kind]}</span>
                )}
              </th>
            </tr>
            {fields.map((field) => (
              <tr key={field}>
                <th scope="row">{labels[field]}</th>
                <td>{value(field, previous)}</td>
                <td>{value(field, task)}</td>
              </tr>
            ))}
          </tbody>
        );
      })}
    </table>
  );
}

export function ApplyDialog({
  wbs,
  language,
}: {
  wbs: Wbs;
  language: Language;
}) {
  const text = wbsMessages[language];
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { discard } = wbs;
  const discarding = discard !== undefined;

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Focus the heading again when the dialog changes steps.
  useLayoutEffect(() => {
    heading.current?.focus();
    if (dialog.current) dialog.current.scrollTop = 0;
  }, [discarding]);

  function dismiss() {
    if (wbs.applying) return;
    if (discarding) wbs.confirmDiscard(false);
    else wbs.closeReview();
  }

  const { title, number } = wbs.plan.project;
  const issueNames = (tasks: Task[]) =>
    tasks.map((task) => `${taskName(task)} (${task.repository})`).join(", ");

  return (
    <dialog
      ref={dialog}
      className="modal-dialog apply-dialog"
      aria-labelledby="apply-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClose={(event) => {
        // Browsers can force a dialog closed on a repeated Escape.
        if (!event.currentTarget.isConnected) return;
        if (wbs.applying) event.currentTarget.showModal();
        else dismiss();
      }}
    >
      <h3 id="apply-title" ref={heading} tabIndex={-1}>
        {discarding ? text.discardTitle : text.preview}
      </h3>
      {!discarding && <p>{text.target(title, number)}</p>}
      {wbs.draft.pendingLeveling && (
        <p>
          {language === "ja"
            ? "平準化の遅延を設定用リポジトリに保存します。"
            : "Save the leveling delays in the settings repository."}
        </p>
      )}
      {wbs.problem && (
        <p className="notice error" role="alert">
          {applyProblem({ wbs, language })}
        </p>
      )}
      {discard ? (
        <>
          {discard.changes.length > 0 ? (
            <p>
              <strong>{text.discardWarning}</strong>
            </p>
          ) : (
            <p>{text.nothingToDiscard}</p>
          )}
          <ul>
            <li>{text.appliedKept}</li>
            {discard.created.length > 0 && (
              <li>{text.createdKept(issueNames(discard.created))}</li>
            )}
            {discard.uncertain.length > 0 && (
              <li>{text.uncertainKept(issueNames(discard.uncertain))}</li>
            )}
            {discard.calculated > 0 && (
              <li>{text.calculatedKept(discard.calculated)}</li>
            )}
            {discard.dateConflicts > 0 && (
              <li>{text.dateConflictsKept(discard.dateConflicts)}</li>
            )}
          </ul>
          {discard.changes.length > 0 && (
            <ChangeTable
              groups={groupChanges(discard.changes, wbs.draft.base)}
              wbs={wbs}
              language={language}
            />
          )}
        </>
      ) : (
        <>
          {wbs.reviewChanged && (
            <p className="notice" role="alert">
              {text.reviewChanged}
            </p>
          )}
          <ChangeTable
            groups={groupChanges(wbs.changes, wbs.draft.base)}
            wbs={wbs}
            language={language}
          />
        </>
      )}
      <div className="wbs-actions apply-dialog-actions">
        {discard ? (
          <button
            type="button"
            className="danger"
            disabled={
              wbs.applying || (!discard.changes.length && !discard.leveling)
            }
            onClick={() => void wbs.discardChanges()}
          >
            {text.discardConfirm}
          </button>
        ) : (
          <>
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
              onClick={() => wbs.confirmDiscard(true)}
            >
              {text.discard}
            </button>
          </>
        )}
        <button type="button" disabled={wbs.applying} onClick={dismiss}>
          {text.cancel}
        </button>
      </div>
    </dialog>
  );
}
