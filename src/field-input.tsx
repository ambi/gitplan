import { useEffect, useId, useRef, useState } from "react";

/**
 * One value in the task details. Enter or leaving the field saves it and Esc
 * restores it. A value that cannot be saved stays with the reason next to it.
 */
export function FieldInput({
  label,
  value,
  type = "text",
  name,
  placeholder,
  readOnly,
  min,
  max,
  invalid,
  onSave,
  onAbandon,
}: {
  label: string;
  value: string;
  type?: "text" | "number" | "date";
  name?: string;
  placeholder?: string;
  readOnly: boolean;
  min?: string;
  max?: string;
  /** Shown when the browser cannot read the text as this type. */
  invalid: string;
  /** Returns why the text was not saved, if it was not. */
  onSave: (text: string) => string | undefined | Promise<string | undefined>;
  /** Called when the field disappears before a refused value was corrected. */
  onAbandon: (label: string) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState({ saved: value, text: value });
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  // Undo, updates from GitHub, and other fields can change the saved value.
  if (draft.saved !== value) {
    setDraft({ saved: value, text: value });
    setError(undefined);
  }
  const refused = useRef(false);
  const mounted = useRef(true);
  const abandon = useRef(onAbandon);
  useEffect(() => {
    abandon.current = onAbandon;
    refused.current = error !== undefined;
  });
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (refused.current) abandon.current(label);
    };
  }, [label]);

  async function save(input: HTMLInputElement) {
    if (pending || readOnly) return;
    const { badInput } = input.validity;
    if (!badInput && draft.text === value) {
      setError(undefined);
      return;
    }
    let result = badInput ? invalid : onSave(draft.text.trim());
    if (result instanceof Promise) {
      setPending(true);
      result = await result;
      if (!mounted.current) {
        if (result) abandon.current(label);
        return;
      }
      setPending(false);
    }
    setError(result);
    if (!result) setDraft({ saved: value, text: value });
  }

  return (
    <div className="detail-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type={type}
        name={name}
        placeholder={placeholder}
        min={min}
        max={max}
        step={type === "number" ? "any" : undefined}
        value={draft.text}
        readOnly={readOnly || pending}
        aria-busy={pending || undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => {
          setDraft({ saved: value, text: event.currentTarget.value });
          setError(undefined);
        }}
        onBlur={(event) => void save(event.currentTarget)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            void save(event.currentTarget);
          }
          if (event.key === "Escape" && !pending) {
            event.stopPropagation();
            // A half-typed date is not part of the React value.
            event.currentTarget.value = value;
            setDraft({ saved: value, text: value });
            setError(undefined);
          }
        }}
      />
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
