import {
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { TaskRow } from "./plan";
import { type RowDrop, rowDrop } from "./row-drag";

type Drag = {
  id: string;
  pointer: number;
  fromX: number;
  fromY: number;
  x: number;
  y: number;
  /** The pointer's distance from the top of the first row. */
  offset: number;
  moving: boolean;
};

const levelWidth = 20;
const startDistance = 4;
const scrollEdge = 32;

/** Drags table rows from anywhere in them. Every handler belongs on the table body. */
export function useRowDrag({
  rows,
  rowHeight,
  headerHeight,
  scroll,
  body,
  enabled,
  onDrop,
  onCancel,
}: {
  rows: readonly TaskRow[];
  rowHeight: number;
  headerHeight: number;
  scroll: RefObject<HTMLElement | null>;
  body: RefObject<HTMLElement | null>;
  enabled: boolean;
  onDrop: (id: string, drop: RowDrop) => void;
  onCancel: (id: string) => void;
}) {
  // The ref serves pointer events that arrive before the next render.
  const current = useRef<Drag | undefined>(undefined);
  const [state, setState] = useState<Drag>();
  const change = useCallback((drag?: Drag) => {
    current.current = drag;
    setState(drag?.moving ? drag : undefined);
  }, []);
  const swallowClick = useRef(false);
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  });
  const offsetOf = useCallback(
    (y: number) => y - (body.current?.getBoundingClientRect().top ?? 0),
    [body],
  );
  const place = ({ id, fromX, x, offset }: Drag) => ({
    id,
    boundary: Math.max(
      0,
      Math.min(rows.length, Math.round(offset / rowHeight)),
    ),
    shift: Math.trunc((x - fromX) / levelWidth),
  });

  const active = state !== undefined;
  useEffect(() => {
    if (!active) return;
    const cancelOnEscape = (event: KeyboardEvent) => {
      const drag = current.current;
      if (event.key !== "Escape" || !drag) return;
      event.preventDefault();
      event.stopPropagation();
      change(undefined);
      cancel.current(drag.id);
    };
    let frame = requestAnimationFrame(function step() {
      const drag = current.current;
      const pane = scroll.current;
      if (drag && pane) {
        const { top, bottom } = pane.getBoundingClientRect();
        const above = top + headerHeight + scrollEdge - drag.y;
        const under = drag.y - (bottom - scrollEdge);
        const past = above > 0 ? -above : Math.max(0, under);
        if (past) {
          const before = pane.scrollTop;
          pane.scrollTop +=
            Math.sign(past) * Math.min(14, 2 + Math.abs(past) / 4);
          if (pane.scrollTop !== before)
            change({ ...drag, offset: offsetOf(drag.y) });
        }
      }
      frame = requestAnimationFrame(step);
    });
    window.addEventListener("keydown", cancelOnEscape, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", cancelOnEscape, true);
    };
  }, [active, change, offsetOf, scroll, headerHeight]);

  const drag = enabled ? state : undefined;
  const { id, boundary, shift } = drag
    ? place(drag)
    : { id: undefined, boundary: 0, shift: 0 };
  const drop = useMemo(
    () => (id === undefined ? undefined : rowDrop(rows, id, boundary, shift)),
    [rows, id, boundary, shift],
  );

  return {
    drag,
    drop,
    handlers: {
      onPointerDown(event: PointerEvent<HTMLElement>) {
        swallowClick.current = false;
        if (
          !enabled ||
          !event.isPrimary ||
          event.button !== 0 ||
          !(event.target instanceof Element) ||
          event.target.closest("input, .row-menu")
        )
          return;
        const row = event.target.closest<HTMLElement>("[data-row]");
        if (!row?.dataset.row) return;
        const { clientX: x, clientY: y } = event;
        change({
          id: row.dataset.row,
          pointer: event.pointerId,
          fromX: x,
          fromY: y,
          x,
          y,
          offset: offsetOf(y),
          moving: false,
        });
      },
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const drag = current.current;
        if (drag?.pointer !== event.pointerId) return;
        const { clientX: x, clientY: y } = event;
        const moving =
          drag.moving ||
          Math.hypot(x - drag.fromX, y - drag.fromY) >= startDistance;
        if (!moving) return;
        if (!drag.moving)
          event.currentTarget.setPointerCapture(event.pointerId);
        change({ ...drag, x, y, offset: offsetOf(y), moving });
      },
      onPointerUp(event: PointerEvent<HTMLElement>) {
        const drag = current.current;
        if (drag?.pointer !== event.pointerId) return;
        change(undefined);
        if (!drag.moving) return;
        swallowClick.current = true;
        if (!enabled) return;
        const { clientX: x, clientY: y } = event;
        const at = place({ ...drag, x, y, offset: offsetOf(y) });
        onDrop(drag.id, rowDrop(rows, at.id, at.boundary, at.shift));
      },
      onPointerCancel() {
        change(undefined);
      },
      onClickCapture(event: MouseEvent<HTMLElement>) {
        // Releasing the pointer after a drag must not also select the row.
        if (!swallowClick.current) return;
        swallowClick.current = false;
        event.stopPropagation();
      },
    },
  };
}
