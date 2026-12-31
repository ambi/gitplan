import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { moveFocus, type Point, usePlacement } from "./popup";
import type { Language } from "./messages";
import { wbsMessages } from "./wbs-messages";

export type TaskCommand = {
  name: string;
  keys?: string;
  href?: string;
  disabled?: boolean;
  run: () => void;
};

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
export const shortcuts = {
  add: "Enter",
  rename: "R",
  details: "Space",
  indent: "Tab",
  outdent: "Shift+Tab",
  up: mac ? "⌥↑" : "Alt+↑",
  down: mac ? "⌥↓" : "Alt+↓",
  remove: mac ? "⌫" : "Delete",
  copy: "C",
  paste: "V",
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
  notes,
  at,
  onRun,
  onClose,
}: {
  commands: TaskCommand[];
  label: string;
  notes: string[];
  at: Point;
  onRun: (command: TaskCommand) => void;
  onClose: (restoreFocus: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  usePlacement(menu, at);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Opening the menu at another row focuses its first entry again.
  useLayoutEffect(() => {
    menu.current?.querySelector<HTMLElement>(items)?.focus();
  }, [at]);
  return (
    <div
      ref={menu}
      role="menu"
      tabIndex={-1}
      className="popup task-menu"
      aria-label={[label, ...notes].join(" · ")}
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
        moveFocus(event, items);
      }}
    >
      {notes.map((note) => (
        <p key={note} role="presentation" className="menu-note">
          {note}
        </p>
      ))}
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

export function TableHelp({ language }: { language: Language }) {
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
    [`${shortcuts.copy} / ${shortcuts.paste}`, text.keyCopy],
    [mac ? "⌘C" : "Ctrl+C", text.keyCopyText],
    ["Shift+F10", text.keyMenu],
    [`${shortcuts.undo} ${shortcuts.redo}`, `${text.undo} / ${text.redo}`],
    [shortcuts.details, text.keyDetails],
    ["Esc → Tab", text.keyLeave],
  ];
  return (
    <div className="table-help">
      <h2>{text.keys}</h2>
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
    </div>
  );
}

export function ConfirmDialog({
  label,
  confirm,
  cancel,
  disabled,
  onConfirm,
  onClose,
  children,
}: {
  label: string;
  confirm: string;
  cancel: string;
  disabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="modal-dialog confirm-dialog"
      aria-label={label}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {children}
      <div className="wbs-actions">
        <button type="button" disabled={disabled} onClick={onConfirm}>
          {confirm}
        </button>
        <button type="button" onClick={onClose}>
          {cancel}
        </button>
      </div>
    </dialog>
  );
}
