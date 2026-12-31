import type { Column } from "@tanstack/react-table";
import { type PointerEvent, useLayoutEffect, useRef, useState } from "react";
import { narrowest, widest } from "./columns";
import { type DateStyle, dateStyles, formatDate } from "./dates";
import type { Language } from "./messages";
import type { TaskRow } from "./plan";
import type { ColumnLayout } from "./wbs";
import { wbsMessages } from "./wbs-messages";

export function ColumnSettings({
  columns,
  layout,
  language,
  disabled,
  taskWidth,
  onChange,
  onResize,
}: {
  columns: Column<TaskRow, unknown>[];
  layout?: ColumnLayout;
  language: Language;
  disabled: boolean;
  taskWidth: number;
  onChange: (layout?: ColumnLayout) => void;
  onResize: (width: number) => void;
}) {
  const text = wbsMessages[language];
  const order = columns.map(({ id }) => id);
  const [dropTarget, setDropTarget] =
    useState<ReturnType<typeof columnDropTarget>>();
  const source = useRef<{ id: string; pointerId: number } | null>(null);
  const moveButton = useRef<HTMLButtonElement | null>(null);

  useLayoutEffect(() => {
    moveButton.current?.focus();
    moveButton.current = null;
  });

  function moveColumn(index: number, next: number) {
    if (index === next || next < 0 || next >= order.length) return;
    const reordered = [...order];
    const [id] = reordered.splice(index, 1);
    reordered.splice(next, 0, id);
    onChange({ ...layout, order: reordered, hidden: layout?.hidden ?? [] });
  }

  function endDrag() {
    source.current = null;
    setDropTarget(undefined);
  }

  return (
    <fieldset
      className="column-settings"
      disabled={disabled}
      onPointerMove={(event) => {
        if (source.current?.pointerId !== event.pointerId) return;
        setDropTarget(
          disabled ? undefined : columnDropTarget(event, source.current.id),
        );
      }}
      onPointerUp={(event) => {
        if (source.current?.pointerId !== event.pointerId) return;
        const { id } = source.current;
        endDrag();
        const target = columnDropTarget(event, id);
        if (disabled || !target) return;
        const index = order.indexOf(id);
        if (index < 0) return;
        const insertion =
          order.indexOf(target.id) + Number(target.side === "after");
        moveColumn(index, insertion - Number(index < insertion));
      }}
      onLostPointerCapture={endDrag}
      onPointerCancel={endDrag}
    >
      <legend>{text.columns}</legend>
      <label className="date-style">
        {text.dateStyle}
        <select
          name="dateStyle"
          value={layout?.dateStyle ?? "iso"}
          onChange={(event) => {
            const { value } = event.currentTarget;
            const dateStyle = dateStyles.find((style) => style === value);
            onChange({
              ...layout,
              order: layout?.order ?? [],
              hidden: layout?.hidden ?? [],
              dateStyle,
            });
          }}
        >
          {dateStyles.map((style: DateStyle) => (
            <option key={style} value={style}>
              {formatDate("2027-01-08", style, language)}
            </option>
          ))}
        </select>
      </label>
      <p className="secondary">{text.columnOrder}</p>
      <ol>
        {columns.map((entry, index) => {
          const { id } = entry;
          const name = String(entry.columnDef.header);
          return (
            <li
              key={id}
              data-column={id}
              data-drop-side={
                dropTarget?.id === id ? dropTarget.side : undefined
              }
            >
              <span
                className="column-drag-handle"
                aria-hidden="true"
                onPointerDown={(event) => {
                  if (disabled || !event.isPrimary || event.button !== 0)
                    return;
                  const panel = event.currentTarget.closest("fieldset");
                  if (!panel) return;
                  source.current = { id, pointerId: event.pointerId };
                  panel.setPointerCapture(event.pointerId);
                  event.preventDefault();
                }}
              >
                ⠿
              </span>
              <label>
                <input
                  type="checkbox"
                  checked={entry.getIsVisible()}
                  disabled={id === "task"}
                  onChange={(event) => {
                    const hidden = new Set(layout?.hidden);
                    if (event.currentTarget.checked) hidden.delete(id);
                    else hidden.add(id);
                    onChange({ ...layout, order, hidden: [...hidden] });
                  }}
                />
                {name}
              </label>
              {id === "task" ? (
                <WidthInput
                  key={taskWidth}
                  label={text.columnWidth(name)}
                  width={taskWidth}
                  onSave={onResize}
                />
              ) : (
                <span />
              )}
              {([-1, 1] as const).map((offset) => {
                const next = index + offset;
                const atEdge = next < 0 || next >= order.length;
                return (
                  <button
                    key={offset}
                    type="button"
                    aria-label={
                      offset < 0 ? text.columnUp(name) : text.columnDown(name)
                    }
                    aria-disabled={atEdge}
                    disabled={disabled}
                    onClick={(event) => {
                      if (atEdge) return;
                      moveButton.current = event.currentTarget;
                      moveColumn(index, next);
                    }}
                  >
                    {offset < 0 ? "↑" : "↓"}
                  </button>
                );
              })}
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={() => onChange()}>
        {text.resetColumns}
      </button>
    </fieldset>
  );
}

function WidthInput({
  label,
  width,
  onSave,
}: {
  label: string;
  width: number;
  onSave: (width: number) => void;
}) {
  const [text, setText] = useState(String(width));
  const save = () => {
    const next = Math.round(Number(text));
    if (next >= narrowest && next <= widest) {
      if (next !== width) onSave(next);
    } else setText(String(width));
  };
  return (
    <input
      type="number"
      className="column-width"
      aria-label={label}
      title={label}
      min={narrowest}
      max={widest}
      value={text}
      onChange={(event) => setText(event.currentTarget.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") save();
      }}
    />
  );
}

function columnDropTarget(
  event: PointerEvent<HTMLFieldSetElement>,
  sourceId: string,
) {
  const { currentTarget, clientX, clientY } = event;
  const row = currentTarget.ownerDocument
    .elementFromPoint(clientX, clientY)
    ?.closest<HTMLLIElement>("li[data-column]");
  if (!row || !currentTarget.contains(row)) return;
  const id = row.dataset.column;
  if (!id || id === sourceId) return;
  const { top, height } = row.getBoundingClientRect();
  return { id, side: clientY < top + height / 2 ? "before" : "after" };
}
