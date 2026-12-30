import {
  type CSSProperties,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Command } from "./command-palette";
import { dependencyMessages } from "./dependency-editor";
import type { Language } from "./messages";
import { dependencyTypes } from "./schedule-fields";
import { scheduleMessages } from "./schedule-view";
import { wbsMessages } from "./wbs-messages";

export type TaskCommand = Command & { keys?: string; href?: string };

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
export const shortcuts = {
  add: "Enter",
  rename: mac ? "⌘Enter" : "Ctrl+Enter",
  indent: "Tab",
  outdent: "Shift+Tab",
  up: mac ? "⌥↑" : "Alt+↑",
  down: mac ? "⌥↓" : "Alt+↓",
  remove: mac ? "⌫" : "Delete",
  copy: mac ? "⌘C" : "Ctrl+C",
  paste: mac ? "⌘V" : "Ctrl+V",
  undo: mac ? "⌘Z" : "Ctrl+Z",
  redo: mac ? "⇧⌘Z" : "Ctrl+Shift+Z",
};

export function TaskNameInput({
  value,
  label,
  style,
  onSave,
  onCancel,
}: {
  // The parent keeps the text because scrolling can unmount this row.
  value: RefObject<string>;
  label: string;
  style: CSSProperties;
  onSave: (by: "enter" | "blur") => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value.current);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);
  return (
    <input
      ref={input}
      className="task-name-input"
      aria-label={label}
      placeholder={label}
      style={style}
      value={text}
      onChange={(event) => {
        value.current = event.currentTarget.value;
        setText(event.currentTarget.value);
      }}
      onBlur={(event) => {
        // Switching windows also fires blur, but keeps this element active.
        if (document.activeElement !== event.currentTarget) onSave("blur");
      }}
      onKeyDown={(event) => {
        // Safari reports the Enter that ends a composition only by keyCode.
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter") {
          event.preventDefault();
          onSave("enter");
        }
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    />
  );
}

export function TaskMenu({
  commands,
  label,
  at,
  onRun,
  onClose,
}: {
  commands: TaskCommand[];
  label: string;
  at: { x: number; y: number };
  onRun: (command: TaskCommand) => void;
  onClose: (restoreFocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menu.current;
    if (!element) return;
    const { width, height } = element.getBoundingClientRect();
    element.style.left = `${Math.max(8, Math.min(at.x, window.innerWidth - width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(at.y, window.innerHeight - height - 8))}px`;
    element.querySelector<HTMLElement>(items)?.focus();
  }, [at]);
  return (
    <div
      ref={menu}
      role="menu"
      tabIndex={-1}
      className="task-menu"
      aria-label={label}
      onContextMenu={(event) => event.preventDefault()}
      onBlur={(event) => {
        if (
          document.hasFocus() &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          onClose(false);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          onClose(true);
          return;
        }
        const entries = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(items),
        ];
        const current = entries.indexOf(document.activeElement as HTMLElement);
        const next = {
          ArrowDown: (current + 1) % entries.length,
          ArrowUp: (Math.max(current, 0) - 1 + entries.length) % entries.length,
          Home: 0,
          End: entries.length - 1,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        entries[next]?.focus();
      }}
    >
      {commands.map((command) =>
        command.href ? (
          <a
            key={command.name}
            role="menuitem"
            tabIndex={-1}
            href={command.href}
            target="_blank"
            rel="noreferrer"
            onClick={() => onClose(true)}
          >
            {command.name}
          </a>
        ) : (
          <button
            key={command.name}
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={command.disabled}
            onClick={() => onRun(command)}
          >
            {command.name}
            {command.keys && <kbd>{command.keys}</kbd>}
          </button>
        ),
      )}
    </div>
  );
}
const items = '[role="menuitem"]:not(:disabled)';

export function TableHelp({
  language,
  dependencies,
}: {
  language: Language;
  dependencies: boolean;
}) {
  const text = wbsMessages[language];
  const rows = [
    ["↑ ↓", text.keySelect],
    ["Shift+↑ ↓", text.keyExtend],
    [shortcuts.add, text.add],
    [`${shortcuts.rename} / F2`, text.rename],
    [shortcuts.indent, text.indent],
    [shortcuts.outdent, text.outdent],
    [`${shortcuts.up} ${shortcuts.down}`, text.keyReorder],
    ["Delete / Backspace", text.remove],
    [`${shortcuts.copy} ${shortcuts.paste}`, text.keyCopy],
    ["Shift+F10", text.keyMenu],
    ["Esc → Tab", text.keyLeave],
  ];
  return (
    <details
      className="plan-export-menu table-help"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          event.currentTarget.open = false;
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.stopPropagation();
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary>{text.keys}</summary>
      <div className="plan-export-options">
        <dl>
          {rows.map(([keys, action]) => (
            <div key={keys}>
              <dt>
                <kbd>{keys}</kbd>
              </dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
        {dependencies && (
          <>
            <p>{scheduleMessages[language].predecessor}</p>
            <dl>
              {dependencyTypes.map((type) => (
                <div key={type}>
                  <dt>3{type}</dt>
                  <dd>{dependencyMessages[language].types[type]}</dd>
                </div>
              ))}
              {[2, -1].map((lag) => (
                <div key={lag}>
                  <dt>{`3FS${lag > 0 ? "+" : ""}${lag}d`}</dt>
                  <dd>{dependencyMessages[language].lagDays(lag)}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
    </details>
  );
}

export function RemoveDialog({
  message,
  language,
  automatic,
  disabled,
  onRemove,
  onClose,
}: {
  message: string;
  language: Language;
  automatic: boolean;
  disabled: boolean;
  onRemove: () => void;
  onClose: () => void;
}) {
  const text = wbsMessages[language];
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="command-palette remove-dialog"
      aria-label={text.remove}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <p>{message}</p>
      <p>
        {text.issueKept}{" "}
        {automatic ? text.appliesAutomatically : text.notApplied}
      </p>
      <div className="wbs-actions">
        <button type="button" disabled={disabled} onClick={onRemove}>
          {text.remove}
        </button>
        <button type="button" onClick={onClose}>
          {text.cancel}
        </button>
      </div>
    </dialog>
  );
}
