const paths = {
  add: "M8 3v10M3 8h10",
  undo: "M6 3L3 6l3 3M3 6h6.5a3.5 3.5 0 0 1 0 7H6",
  redo: "M10 3l3 3-3 3M13 6H6.5a3.5 3.5 0 0 0 0 7H10",
  today: "M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2v3M10.5 2v3M8 9.2v2.2",
  warning: "M8 2.5L14 13.5H2zM8 6.5v3.2M8 11.6v.2",
  apply: "M8 10.5V2.5M5 5.5l3-3 3 3M2.5 10v3.5h11V10",
  done: "M3 8.5l3.2 3.2L13 5",
  waiting: "M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2M8 4.8V8l2.2 1.6",
  busy: "M14 8a6 6 0 1 1-3-5.2",
  panel: "M2 3h12v10H2zM9.5 3v10",
  columns: "M2 3h12v10H2zM6 3v10M10 3v10",
  calendar: "M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2v3M10.5 2v3",
  more: "M3.2 8h.01M8 8h.01M12.8 8h.01",
  next: "M6 3.5l4.5 4.5L6 12.5",
  close: "M4 4l8 8M12 4l-8 8",
};

export type IconName = keyof typeof paths;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 16 16" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
