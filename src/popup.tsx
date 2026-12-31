import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon, type IconName } from "./icon";

export type Point = { x: number; y: number };

export const below = (element: Element): Point => {
  const { left, bottom } = element.getBoundingClientRect();
  return { x: left, y: bottom + 4 };
};

/** Keeps a floating element inside the window, also while its size changes. */
export function usePlacement(
  ref: RefObject<HTMLElement | null>,
  { x, y }: Point,
) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const place = () => {
      const { width, height } = element.getBoundingClientRect();
      element.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
      element.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, x, y]);
}

/** Moves the focus between menu entries with the arrow, Home, and End keys. */
/** A narrow window shows some controls that a wide one hides. */
const visibleIn = (element: HTMLElement | null, selector: string) =>
  [...(element?.querySelectorAll<HTMLElement>(selector) ?? [])].filter(
    (entry) => entry.checkVisibility(),
  );

export function moveFocus(
  event: KeyboardEvent<HTMLElement>,
  selector: string,
): void {
  const entries = visibleIn(event.currentTarget, selector);
  if (!entries.length) return;
  const current = entries.indexOf(document.activeElement as HTMLElement);
  const next = {
    ArrowDown: (current + 1) % entries.length,
    ArrowUp: (Math.max(current, 0) - 1 + entries.length) % entries.length,
    Home: 0,
    End: entries.length - 1,
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  entries[next].focus();
}

const controls =
  "button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled)";

/** A small window over the plan. It closes on Esc or when the focus leaves. */
export function Popup({
  at,
  label,
  className = "",
  onClose,
  children,
}: {
  at: Point;
  label: string;
  className?: string;
  onClose: (restoreFocus: boolean) => void;
  children: ReactNode;
}) {
  const popup = useRef<HTMLDivElement>(null);
  usePlacement(popup, at);
  useLayoutEffect(() => {
    const element = popup.current;
    (
      element?.querySelector<HTMLElement>("[data-first-focus]") ??
      visibleIn(element, controls)[0] ??
      element
    )?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={popup}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className={`popup ${className}`}
      onBlur={(event) => {
        if (
          document.hasFocus() &&
          !event.currentTarget.contains(event.relatedTarget) &&
          // The help opens over the popup it explains.
          !event.relatedTarget?.closest("dialog")
        )
          onClose(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
          return;
        }
        // Arrow keys belong to the field while one is being edited.
        if (
          event.target instanceof Element &&
          !event.target.closest("input, select, textarea")
        )
          moveFocus(event, controls);
      }}
    >
      {children}
    </div>
  );
}

/** A button in the plan bar whose name appears as a tooltip. */
export function IconButton({
  icon,
  label,
  keys,
  className = "",
  ...button
}: {
  icon: IconName;
  label: string;
  keys?: string;
  className?: string;
  disabled?: boolean;
  onClick: () => void;
  "aria-expanded"?: boolean;
}) {
  return (
    <button
      type="button"
      className={`icon-button ${className}`}
      aria-label={label}
      data-tip={keys ? `${label} (${keys})` : label}
      {...button}
    >
      <Icon name={icon} />
    </button>
  );
}

/** A button that opens a popup below it and takes the focus back on Esc. */
export function MenuButton({
  label,
  content,
  className = "",
  tip,
  buttonRef,
  children,
}: {
  label: string;
  content: ReactNode;
  className?: string;
  tip?: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  children: (close: () => void) => ReactNode;
}) {
  const own = useRef<HTMLButtonElement>(null);
  const button = buttonRef ?? own;
  const [at, setAt] = useState<Point>();
  // Pressing the button first closes the popup by taking its focus.
  const pressedOpen = useRef(false);
  const close = (restoreFocus = true) => {
    setAt(undefined);
    if (restoreFocus) button.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={at !== undefined}
        data-tip={at ? undefined : tip}
        onPointerDown={() => {
          pressedOpen.current = at !== undefined;
        }}
        onClick={(event) => {
          setAt(
            at || pressedOpen.current ? undefined : below(event.currentTarget),
          );
          pressedOpen.current = false;
        }}
      >
        {content}
      </button>
      {at && (
        <Popup at={at} label={label} className="menu-popup" onClose={close}>
          {children(close)}
        </Popup>
      )}
    </>
  );
}
