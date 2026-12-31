import {
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/** Edits one value in place of a table cell. */
export function CellInput({
  text,
  type,
  name,
  label,
  invalid,
  onSave,
  onClose,
}: {
  // The parent keeps the text because scrolling can unmount this row.
  text: RefObject<string>;
  type: "date" | "number";
  name: string;
  label: string;
  /** Shown when the browser cannot read the text as this type. */
  invalid: string;
  /** Returns why the text was not saved, if it was not. */
  onSave: (text: string) => string | undefined;
  onClose: (by: "key" | "blur", refused: boolean) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [shown, setShown] = useState(text.current);
  const [error, setError] = useState<string>();
  const closed = useRef(false);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);

  const close = (by: "key" | "blur", refused: boolean) => {
    // Removing the input can fire blur again.
    if (closed.current) return;
    closed.current = true;
    onClose(by, refused);
  };
  const save = (element: HTMLInputElement) =>
    element.validity.badInput ? invalid : onSave(shown.trim());

  return (
    <span className="cell-editor">
      <input
        ref={input}
        type={type}
        name={name}
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        step={type === "number" ? "any" : undefined}
        value={shown}
        onChange={(event) => {
          text.current = event.currentTarget.value;
          setShown(event.currentTarget.value);
          setError(undefined);
        }}
        onBlur={(event) => {
          // Switching windows also fires blur, but keeps this element active.
          if (closed.current || document.activeElement === event.currentTarget)
            return;
          close("blur", save(event.currentTarget) !== undefined);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter") {
            event.preventDefault();
            const reason = save(event.currentTarget);
            if (reason) setError(reason);
            else close("key", false);
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close("key", false);
          }
        }}
      />
      {error && (
        <span id={`${id}-error`} className="field-error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
