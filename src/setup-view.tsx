import { type ReactNode, type RefObject, useState } from "react";
import type { Messages } from "./messages";
import {
  legacyDateNames,
  type PlanDates,
  plannedDateNames,
  type SetupPreview,
} from "./plan";

type Props = {
  text: Messages;
  headingRef: RefObject<HTMLHeadingElement | null>;
  preview: SetupPreview | null;
  availableDateFields: string[];
  feedback: ReactNode;
  pending: boolean;
  onPreview: (repository: string, dates: PlanDates) => void;
  onSave: () => void;
  onEdit: () => void;
  onBack: () => void;
};

export function SetupView({
  text,
  headingRef,
  preview,
  availableDateFields,
  feedback,
  pending,
  onPreview,
  onSave,
  onEdit,
  onBack,
}: Props) {
  const [repository, setRepository] = useState("");
  const roles = ["start", "finish"] as const;
  const [dateSelection, setDateSelection] = useState<PlanDates>(() => {
    const initial = (role: keyof PlanDates) =>
      [plannedDateNames[role], legacyDateNames[role]].find((name) =>
        availableDateFields.includes(name),
      ) ?? "";
    return { start: initial("start"), finish: initial("finish") };
  });

  return (
    <section className="setup-card">
      <button
        type="button"
        className="back quiet"
        disabled={pending}
        onClick={onBack}
      >
        ← {text.setupBack}
      </button>
      <h2 ref={headingRef} tabIndex={-1}>
        {text.setup}
      </h2>
      {feedback}
      {preview ? (
        <div className="form setup-preview">
          <p>
            <strong>{preview.project.title}</strong>
          </p>
          <ul>
            {roles.map((role) => (
              <li key={role}>
                {text[role]} · <code>{preview.dateFields[role]}</code>
              </li>
            ))}
          </ul>
          {preview.fields.length > 0 && (
            <div>
              <h3>{text.setupNewFields}</h3>
              <ul>
                {preview.fields.map(({ name, dataType, options }) => (
                  <li key={name}>
                    <code>{name}</code> · {dataType}
                    {options && ` (${options.join(", ")})`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h3>
              {preview.file.previous === null
                ? text.setupFile
                : preview.file.previous === preview.file.contents
                  ? text.setupExistingFile
                  : text.setupUpdateFile}
            </h3>
            <p>
              <code>
                {preview.repository}/{preview.path}
              </code>{" "}
              · <code>{preview.branch}</code>
            </p>
            <pre>{preview.file.contents}</pre>
          </div>
          {preview.readmeLine && (
            <div>
              <h3>{text.setupReadme}</h3>
              <pre>{preview.readmeLine}</pre>
            </div>
          )}
          <button
            type="button"
            className="primary"
            disabled={pending}
            onClick={onSave}
          >
            {pending
              ? text.setupSaving
              : feedback
                ? text.setupRetry
                : text.setupSave}
          </button>
          <button type="button" disabled={pending} onClick={onEdit}>
            {text.setupEdit}
          </button>
        </div>
      ) : (
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            onPreview(repository.trim(), dateSelection);
          }}
        >
          <p className="secondary">{text.setupIntro}</p>
          <div className="field">
            <label htmlFor="setup-repository">{text.setupRepository}</label>
            <input
              id="setup-repository"
              type="text"
              value={repository}
              required
              disabled={pending}
              spellCheck={false}
              autoCapitalize="off"
              aria-describedby="setup-permissions"
              onChange={(event) => setRepository(event.currentTarget.value)}
            />
            <small id="setup-permissions">{text.setupPermissions}</small>
          </div>
          {roles.map((role) => (
            <div className="field" key={role}>
              <label htmlFor={`setup-${role}`}>{text[role]}</label>
              <select
                id={`setup-${role}`}
                value={dateSelection[role]}
                disabled={pending}
                onChange={(event) =>
                  setDateSelection({
                    ...dateSelection,
                    [role]: event.currentTarget.value,
                  })
                }
              >
                {!availableDateFields.includes(plannedDateNames[role]) && (
                  <option value="">
                    {text.setupCreateDate(plannedDateNames[role])}
                  </option>
                )}
                {availableDateFields.map((name) => (
                  <option value={name} key={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <button type="submit" className="primary" disabled={pending}>
            {text.setupPreview}
          </button>
        </form>
      )}
    </section>
  );
}
