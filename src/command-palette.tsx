import { useLayoutEffect, useRef, useState } from "react";
import { type Language, messages } from "./messages";

export type Command = {
  name: string;
  run: () => void;
  disabled?: boolean;
};

export function CommandPalette({
  commands,
  language,
  onClose,
}: {
  commands: Command[];
  language: Language;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const backdropPressed = useRef(false);
  const [query, setQuery] = useState("");
  const available = commands.filter(
    ({ name, disabled }) =>
      !disabled &&
      name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const text = messages[language];
  const label = language === "ja" ? "コマンドを検索" : "Find a command";
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    search.current?.focus();
    return () => element?.close();
  }, []);

  function dismiss() {
    dialog.current?.close();
    onClose();
  }

  function run(command: Command) {
    dismiss();
    command.run();
  }

  return (
    <dialog
      ref={dialog}
      className="command-palette"
      aria-label={text.commandPalette}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onPointerDown={(event) => {
        const { left, right, top, bottom } =
          event.currentTarget.getBoundingClientRect();
        backdropPressed.current =
          event.button === 0 &&
          event.target === event.currentTarget &&
          (event.clientX < left ||
            event.clientX >= right ||
            event.clientY < top ||
            event.clientY >= bottom);
      }}
      onPointerUp={(event) => {
        if (backdropPressed.current && event.target === event.currentTarget) {
          dismiss();
        }
        backdropPressed.current = false;
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (available[0]) run(available[0]);
        }}
      >
        <input
          ref={search}
          type="search"
          aria-label={label}
          placeholder={label}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <button type="button" className="quiet" onClick={dismiss}>
          {text.closePalette}
        </button>
      </form>
      <ul>
        {available.map((command) => (
          <li key={command.name}>
            <button type="button" onClick={() => run(command)}>
              {command.name}
            </button>
          </li>
        ))}
      </ul>
      {available.length === 0 && (
        <p role="status">
          {language === "ja"
            ? "該当する操作がありません。"
            : "No matching commands."}
        </p>
      )}
    </dialog>
  );
}
