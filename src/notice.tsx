import { type ReactNode, useEffect, useState } from "react";
import { Icon } from "./icon";

const visibleMs = 8000;

/**
 * A message over the bottom of the plan. A result disappears after a while; a
 * message that needs an answer stays until it is closed or resolved.
 */
export function Notice({
  kind,
  temporary = false,
  closeLabel,
  onClose,
  children,
}: {
  kind: "status" | "alert";
  temporary?: boolean;
  closeLabel: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = pointed || focused;
  // biome-ignore lint/correctness/useExhaustiveDependencies: The parent passes a new callback on every render, which must not restart the timer.
  useEffect(() => {
    if (!temporary || held) return;
    const timer = window.setTimeout(() => onClose?.(), visibleMs);
    return () => window.clearTimeout(timer);
  }, [temporary, held]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: These events only keep the message while someone is reading it.
    <div
      className={kind === "alert" ? "plan-notice error" : "plan-notice"}
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <div role={kind}>{children}</div>
      {onClose && (
        <button
          type="button"
          className="icon-button"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}
