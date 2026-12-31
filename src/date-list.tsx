import { type ReactNode, useRef, useState } from "react";
import { type DateProblem, type DateRange, readDates } from "./date-input";
import { formatDate, isoDate } from "./dates";
import { Icon } from "./icon";
import type { Language } from "./messages";

const dateListMessages = {
  ja: {
    example: "例: 1/11, 12/29-1/3",
    pick: "カレンダーから選ぶ",
    add: "追加",
    none: "なし",
    year: (year: string, count: number) => `${year} 年（${count} 日）`,
    remove: (date: string) => `${date} を削除`,
    range: (first: string, last: string) => `${first} 〜 ${last}`,
    reading: (dates: string[], count: number) =>
      `${dates.join(", ")}（${count} 日）`,
    more: (count: number) => `ほか ${count} 件`,
    problems: {
      unreadable: (text: string) =>
        `「${text}」を読み取れません。1/11 や 12/29-1/3 のように入力してください。`,
      wrongOrder: (text: string) =>
        `「${text}」は、最初の日が最後の日より後です。`,
      tooLong: (text: string) =>
        `「${text}」は長すぎます。一つの期間は 366 日までです。`,
    },
  },
  en: {
    example: "e.g. 1/11, 12/29-1/3",
    pick: "Pick from a calendar",
    add: "Add",
    none: "None",
    year: (year: string, count: number) =>
      `${year} (${count} ${count === 1 ? "day" : "days"})`,
    remove: (date: string) => `Remove ${date}`,
    range: (first: string, last: string) => `${first} – ${last}`,
    reading: (dates: string[], count: number) =>
      `${dates.join(", ")} · ${count} ${count === 1 ? "day" : "days"}`,
    more: (count: number) => `${count} more`,
    problems: {
      unreadable: (text: string) =>
        `Cannot read “${text}”. Enter dates like 1/11 or 12/29-1/3.`,
      wrongOrder: (text: string) => `“${text}” ends before it starts.`,
      tooLong: (text: string) =>
        `“${text}” is too long. A range can have up to 366 days.`,
    },
  },
};
const shownRanges = 4;

/** Sorted dates, grouped by year. One field adds days, ranges, and lists. */
export function DateList({
  id,
  label,
  dates,
  language,
  onChange,
  children,
}: {
  id: string;
  label: string;
  dates: readonly string[];
  language: Language;
  onChange: (dates: string[]) => void;
  children?: ReactNode;
}) {
  const text = dateListMessages[language];
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // Some browsers report every day that the keyboard passes in the calendar.
  const beforePicking = useRef("");
  const [entered, setEntered] = useState("");
  const [problem, setProblem] = useState<DateProblem>();
  const now = new Date();
  const today =
    isoDate(
      Math.floor(
        Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000,
      ),
    ) ?? "";
  const reading = readDates(entered, today);
  const years = Map.groupBy(dates, (date) => date.slice(0, 4));
  const show = (date: string) => formatDate(date, "weekday", language);
  const showRange = ({ first, last }: DateRange) =>
    first === last ? show(first) : text.range(show(first), show(last));
  const hidden = reading.ranges.length - shownRanges;

  function change(value: string) {
    setEntered(value);
    setProblem(undefined);
  }

  function add() {
    if (reading.problem) setProblem(reading.problem);
    else if (reading.dates.length) {
      onChange([...new Set([...dates, ...reading.dates])].sort());
      change("");
    }
    field.current?.focus();
  }

  return (
    <fieldset className="date-list" data-dates={id}>
      <legend>{label}</legend>
      {dates.length === 0 && <p className="secondary">{text.none}</p>}
      {[...years].map(([year, days]) => (
        <details key={year} open={year >= today.slice(0, 4)}>
          <summary>{text.year(year, days.length)}</summary>
          <ul>
            {days.map((date) => (
              <li key={date}>
                {formatDate(date, "short", language)}
                <button
                  type="button"
                  aria-label={text.remove(date)}
                  title={text.remove(date)}
                  onClick={() => {
                    onChange(dates.filter((other) => other !== date));
                    field.current?.focus({ preventScroll: true });
                  }}
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      ))}
      <div className="date-add">
        {/* Several lines keep the line breaks of a pasted list. */}
        <textarea
          ref={field}
          rows={1}
          aria-label={label}
          aria-describedby={`${id}-reading`}
          placeholder={text.example}
          value={entered}
          onChange={(event) => change(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add();
          }}
        />
        <button
          type="button"
          className="icon-button date-pick"
          aria-label={text.pick}
          title={text.pick}
          onClick={() => {
            if (!picker.current) return;
            beforePicking.current = entered.trim();
            picker.current.value = "";
            picker.current.showPicker();
          }}
        >
          <Icon name="calendar" />
        </button>
        <input
          ref={picker}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const { value } = event.currentTarget;
            change([beforePicking.current, value].filter(Boolean).join(", "));
          }}
        />
        <button type="button" className="date-add-button" onClick={add}>
          {text.add}
        </button>
      </div>
      <p
        id={`${id}-reading`}
        className={`date-reading ${problem ? "field-error" : "secondary"}`}
        role="status"
      >
        {problem
          ? text.problems[problem.kind](problem.text)
          : reading.ranges.length > 0 &&
            text.reading(
              [
                ...reading.ranges.slice(0, shownRanges).map(showRange),
                ...(hidden > 0 ? [text.more(hidden)] : []),
              ],
              reading.dates.length,
            )}
      </p>
      {children}
    </fieldset>
  );
}
