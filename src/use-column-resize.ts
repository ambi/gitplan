import { type PointerEvent, useRef, useState } from "react";
import { savedTaskWidth } from "./columns";

/** Changes the width of the task names by dragging a border. */
export function useColumnResize(
  width: number,
  /** Without a width, the column returns to its standard one. */
  onResize: (width?: number) => void,
) {
  const from = useRef<{ width: number; pointer: number; x: number }>(undefined);
  const [resized, setResized] = useState<number>();
  const at = (event: PointerEvent<HTMLElement>) => {
    const start = from.current;
    if (start?.pointer !== event.pointerId) return undefined;
    return savedTaskWidth(start.width + event.clientX - start.x, width);
  };
  const end = () => {
    from.current = undefined;
    setResized(undefined);
  };
  const handlers = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      from.current = { width, pointer: event.pointerId, x: event.clientX };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const next = at(event);
      if (next !== undefined) setResized(next);
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const next = at(event);
      end();
      if (next !== undefined && next !== width) onResize(next);
    },
    onPointerCancel: end,
    onDoubleClick: () => onResize(),
  };
  return { width: resized ?? width, handlers };
}
