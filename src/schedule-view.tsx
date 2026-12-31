import { useEffect, useId, useState } from "react";
import { isDate } from "./dates";
import { FieldInput } from "./field-input";
import { settingsLocation } from "./github";
import { DateList } from "./date-list";
import { japaneseHolidaysFrom, lastHolidayYear } from "./japanese-holidays";
import { HelpButton, type HelpTopic } from "./help-button";
import type { Language } from "./messages";
import { manualDates } from "./manual-dates";
import type { Plan, PlanSettings, Task } from "./plan";
import { taskMode } from "./schedule";
import { constraintProperties } from "./schedule-fields";

export const scheduleMessages = {
  ja: {
    settings: "プランの設定",
    calendar: "稼働カレンダー",
    anchor: "プランの開始日",
    finishAnchor: "プランの終了日",
    direction: "計算の方向",
    fromStart: "開始日から計算",
    fromStartEffect:
      "プランの開始日を入力します。自動タスクを、開始日から順に配置します。",
    fromFinish: "終了日から逆算",
    fromFinishEffect:
      "プランの終了日を入力します。終了日に間に合う最も遅い開始日を求め、そこから自動タスクを配置します。",
    emptyAnchor: "日付が空の場合、自動タスクの日程は計算しません。",
    asap: "できるだけ早く",
    alap: "できるだけ遅く",
    fixedDate: "日付の固定",
    noFixed: "固定しない",
    fixedStart: "開始日を固定",
    fixedFinish: "終了日を固定",
    constraints: {
      startNoEarlierThan: "開始日の下限",
      startNoLaterThan: "開始日の上限",
      finishNoEarlierThan: "終了日の下限",
      finishNoLaterThan: "終了日の上限",
    },
    deadline: "期限",
    anchorRequired:
      "自動タスクの日程を計算するには、「プランの設定」でプランの開始日か終了日を入力してください。",
    weekdays: "週の稼働曜日",
    days: ["月", "火", "水", "木", "金", "土", "日"],
    holidays: "祝日",
    company: "会社の休日",
    workdays: "休日の出勤日",
    import: (year: number) => `日本の祝日を追加（${year} 年まで）`,
    preview: "プレビュー",
    settingsFile: "設定ファイル",
    previewFirst: "先にプレビューしてください",
    previewing: "プレビュー中です。GitHub にはまだ保存していません。",
    saveCalendar: "設定を GitHub に保存",
    savingCalendar: "GitHub に保存中…",
    cancel: "キャンセル",
    invalidDates: "日付を確認してください。",
    notAdded: "入力中の日付を追加するか、消してください。",
    predecessor: "先行タスク",
    dependencyLimit:
      "一つのタスクに設定できる先行タスクは 50 件、種類とラグの記述は 1,024 バイトまでです。",
    invalidRemote:
      "GitHub に保存された依存の種類またはラグを読み取れません。GitHub で値を確認してください。",
    cycle: (path: string) => `依存関係が循環しています。 ${path}`,
    manualConflict: (task: string, source: string) =>
      `${task} の日付が ${source} との依存関係に合いません。`,
    duration: "期間（稼働日）",
    mode: "日程の計算",
    manual: "手動",
    start: "開始予定日",
    finish: "終了予定日",
    schedule: "日程",
    dates: (start: string, finish: string) => `${start} 〜 ${finish}`,
    dateConstraints: "日付の制約",
    invalidDate: "日付を確認してください。",
    invalidDuration: "期間は 0 以上の整数で入力してください。",
    invalidRange: "開始日は終了日以前にしてください。",
    externalDates: "GitHub で自動タスクの日付が変更されました。",
    fixed: "GitHub の日付に固定",
    keepManual: "手動に切り替える",
    recalculate: "再計算",
    lowerBound: (date: string) =>
      `${date} より前に開始しない制約を設定しました。`,
    removeBound: "開始日の下限を解除",
    milestone: "マイルストーン",
    missingFields: "日程の編集に必要な Project フィールドがありません。",
  },
  en: {
    settings: "Plan settings",
    calendar: "Work calendar",
    anchor: "Plan start date",
    finishAnchor: "Plan finish date",
    direction: "Scheduling direction",
    fromStart: "Forward from the start date",
    fromStartEffect:
      "Enter the plan start date. Automatic tasks are placed in order from that date.",
    fromFinish: "Backward from the finish date",
    fromFinishEffect:
      "Enter the plan finish date. GitPlan finds the latest start that still meets it and places automatic tasks from there.",
    emptyAnchor: "Without a date, automatic tasks are not scheduled.",
    asap: "As early as possible",
    alap: "As late as possible",
    fixedDate: "Fixed date",
    noFixed: "No fixed date",
    fixedStart: "Fixed start",
    fixedFinish: "Fixed finish",
    constraints: {
      startNoEarlierThan: "Earliest start",
      startNoLaterThan: "Latest start",
      finishNoEarlierThan: "Earliest finish",
      finishNoLaterThan: "Latest finish",
    },
    deadline: "Deadline",
    anchorRequired:
      "Enter a plan start or finish date in Plan settings to schedule automatic tasks.",
    weekdays: "Working weekdays",
    days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    holidays: "Public holidays",
    company: "Company holidays",
    workdays: "Working day exceptions",
    import: (year: number) => `Add Japanese holidays (through ${year})`,
    preview: "Preview",
    settingsFile: "Settings file",
    previewFirst: "Preview first",
    previewing: "Previewing. Nothing has been saved to GitHub yet.",
    saveCalendar: "Save settings to GitHub",
    savingCalendar: "Saving to GitHub…",
    cancel: "Cancel",
    invalidDates: "Check the dates you entered.",
    notAdded: "Add or clear the dates you entered.",
    predecessor: "Predecessors",
    dependencyLimit:
      "A task can have up to 50 predecessors and 1,024 bytes of dependency types and lags.",
    invalidRemote:
      "GitPlan could not read the saved dependency types or lags. Check the value in GitHub.",
    cycle: (path: string) => `Circular dependency. ${path}`,
    manualConflict: (task: string, source: string) =>
      `The dates for ${task} conflict with its dependency on ${source}.`,
    duration: "Duration (workdays)",
    mode: "Scheduling",
    manual: "Manual",
    start: "Planned start",
    finish: "Planned finish",
    schedule: "Schedule",
    dates: (start: string, finish: string) => `${start} – ${finish}`,
    dateConstraints: "Date constraints",
    invalidDate: "Check the date.",
    invalidDuration: "Enter a whole number of 0 or more.",
    invalidRange: "The start must not be after the finish.",
    externalDates: "The dates of this automatic task changed in GitHub.",
    fixed: "Fix to GitHub dates",
    keepManual: "Switch to manual",
    recalculate: "Recalculate",
    lowerBound: (date: string) => `This task cannot start before ${date}.`,
    removeBound: "Clear earliest start",
    milestone: "Milestone",
    missingFields:
      "The Project is missing fields required for schedule editing.",
  },
};

type Calendar = PlanSettings["calendar"];
type Anchor = PlanSettings["anchor"];
type CalendarPreview = { calendar: Calendar; anchor: Anchor };

export function CalendarEditor({
  plan,
  language,
  id,
  readOnly,
  disabled,
  saving,
  onPreview,
  onSave,
  onDirty,
  onClose,
}: {
  plan: Plan;
  language: Language;
  id: string;
  /** Shows the settings to people who cannot change them. */
  readOnly: boolean;
  disabled: boolean;
  saving: boolean;
  onPreview: (value?: CalendarPreview) => void;
  onSave: (value: CalendarPreview, original: Plan) => Promise<boolean>;
  /** Tells whether the form differs from the saved settings. */
  onDirty: (dirty: boolean) => void;
  /** Receives whether the settings were saved. */
  onClose: (saved: boolean) => void;
}) {
  const labels = scheduleMessages[language];
  const [original] = useState(plan);
  const initial = original.settings?.config;
  const [direction, setDirection] = useState<Anchor["direction"]>(
    initial?.anchor.direction ?? "from-start",
  );
  // A saved start date must not become the finish date when switching direction.
  const [anchors, setAnchors] = useState({
    "from-start": "",
    "from-finish": "",
    ...(initial && { [initial.anchor.direction]: initial.anchor.date ?? "" }),
  });
  const anchor = anchors[direction];
  const file = settingsLocation(original);
  const [weekdays, setWeekdays] = useState(initial?.calendar.weekdays ?? []);
  const [exceptions, setExceptions] = useState({
    holidays: initial?.calendar.holidays ?? [],
    companyHolidays: initial?.calendar.companyHolidays ?? [],
    workingDays: initial?.calendar.workingDays ?? [],
  });
  const [problem, setProblem] = useState<string>();
  const [preview, setPreview] = useState<CalendarPreview>();
  const input = JSON.stringify([
    direction,
    anchor,
    [...weekdays].sort(),
    exceptions,
  ]);
  const [saved] = useState(input);
  const dirty = input !== saved;
  useEffect(() => onDirty(dirty), [onDirty, dirty]);
  function changeDates(kind: keyof typeof exceptions, dates: string[]) {
    setExceptions({ ...exceptions, [kind]: dates });
    resetPreview();
  }
  // Holidays before the plan starts change nothing.
  const firstYear = Math.min(
    new Date().getFullYear(),
    ...[...original.tasks.values()].flatMap(({ start }) =>
      start ? [Number(start.slice(0, 4))] : [],
    ),
  );
  const missingHolidays = japaneseHolidaysFrom(firstYear).filter(
    (date) => !exceptions.holidays.includes(date),
  );

  function resetPreview() {
    setPreview(undefined);
    onPreview(undefined);
    setProblem(undefined);
  }

  return (
    <form
      id={id}
      className="schedule-editor"
      aria-label={labels.settings}
      onSubmit={(event) => {
        event.preventDefault();
        const pending = [
          ...event.currentTarget.querySelectorAll<HTMLTextAreaElement>(
            ".date-add textarea",
          ),
        ].some(({ value }) => value.trim());
        if (pending || (anchor && !isDate(anchor))) {
          setProblem(pending ? labels.notAdded : labels.invalidDates);
          return;
        }
        const calendar = { weekdays: [...weekdays].sort(), ...exceptions };
        const value: CalendarPreview = {
          calendar,
          anchor: {
            direction,
            date: anchor || null,
          },
        };
        setPreview(value);
        onPreview(value);
      }}
    >
      <fieldset disabled={disabled || readOnly}>
        <legend>{labels.direction}</legend>
        <div className="schedule-directions">
          {(
            [
              ["from-start", labels.fromStart, labels.fromStartEffect],
              ["from-finish", labels.fromFinish, labels.fromFinishEffect],
            ] as const
          ).map(([value, name, effect]) => (
            <label key={value}>
              <input
                type="radio"
                name="scheduleDirection"
                value={value}
                checked={direction === value}
                onChange={() => {
                  setDirection(value);
                  resetPreview();
                }}
              />
              <span>
                {name}
                <small>{effect}</small>
              </span>
            </label>
          ))}
        </div>
        <label>
          {direction === "from-start" ? labels.anchor : labels.finishAnchor}
          <input
            type="date"
            value={anchor}
            onChange={(event) => {
              setAnchors({
                ...anchors,
                [direction]: event.currentTarget.value,
              });
              resetPreview();
            }}
          />
        </label>
        {!anchor && (
          <p className="secondary settings-note">{labels.emptyAnchor}</p>
        )}
      </fieldset>
      <fieldset disabled={disabled || readOnly}>
        <legend>{labels.calendar}</legend>
        <fieldset className="weekdays">
          <legend>{labels.weekdays}</legend>
          {labels.days.map((day, index) => (
            <label key={day}>
              <input
                type="checkbox"
                checked={weekdays.includes(index + 1)}
                onChange={(event) => {
                  setWeekdays(
                    event.currentTarget.checked
                      ? [...weekdays, index + 1]
                      : weekdays.filter((value) => value !== index + 1),
                  );
                  resetPreview();
                }}
              />
              {day}
            </label>
          ))}
        </fieldset>
        <DateList
          id="holidays"
          label={labels.holidays}
          dates={exceptions.holidays}
          language={language}
          onChange={(dates) => changeDates("holidays", dates)}
        >
          <button
            type="button"
            disabled={!missingHolidays.length}
            onClick={() =>
              changeDates(
                "holidays",
                [...exceptions.holidays, ...missingHolidays].sort(),
              )
            }
          >
            {labels.import(lastHolidayYear)}
          </button>
        </DateList>
        <DateList
          id="companyHolidays"
          label={labels.company}
          dates={exceptions.companyHolidays}
          language={language}
          onChange={(dates) => changeDates("companyHolidays", dates)}
        />
        <DateList
          id="workingDays"
          label={labels.workdays}
          dates={exceptions.workingDays}
          language={language}
          onChange={(dates) => changeDates("workingDays", dates)}
        />
      </fieldset>
      <fieldset className="settings-save">
        {file && (
          <p className="settings-note settings-file">
            {labels.settingsFile}{" "}
            <a href={file.url} target="_blank" rel="noreferrer">
              {file.repository}/{file.path}
            </a>
          </p>
        )}
        {problem && (
          <p className="settings-note" role="alert">
            {problem}
          </p>
        )}
        <p className="settings-note" role="status">
          {!saving && preview && labels.previewing}
        </p>
        {!readOnly && (
          <div className="wbs-actions">
            <button type="submit" disabled={disabled}>
              {labels.preview}
            </button>
            <button
              type="button"
              disabled={disabled || !preview}
              title={preview ? undefined : labels.previewFirst}
              onClick={() => {
                if (preview)
                  void onSave(preview, original).then((saved) => {
                    if (saved) onClose(true);
                  });
              }}
            >
              {saving ? labels.savingCalendar : labels.saveCalendar}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onClose(false)}
            >
              {labels.cancel}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

const bounds = [
  constraintProperties["start>="],
  constraintProperties["start<="],
  constraintProperties["finish>="],
  constraintProperties["finish<="],
] as const;
const longestDuration = 3_652_424;

/** Each field is saved on its own, so undo restores one value at a time. */
export function TaskScheduleEditor({
  task,
  start,
  finish,
  calendar,
  language,
  disabled,
  blocked,
  deadlineEditable,
  alapEditable,
  onEdit,
  onAbandon,
  onHelp,
}: {
  task: Task;
  start?: string;
  finish?: string;
  calendar: Calendar;
  language: Language;
  disabled: boolean;
  blocked: string;
  deadlineEditable: boolean;
  alapEditable: boolean;
  onEdit: (patch: Partial<Task>) => boolean;
  onAbandon: (label: string) => void;
  onHelp: (topic: HelpTopic) => void;
}) {
  const labels = scheduleMessages[language];
  const mode = taskMode(task);
  const manual = mode === "manual";
  const savedFixed: "" | "fixedStart" | "fixedFinish" = task.fixedStart
    ? "fixedStart"
    : task.fixedFinish
      ? "fixedFinish"
      : "";
  // A newly chosen kind takes effect together with its date.
  const [chosen, setChosen] = useState({ saved: savedFixed, kind: savedFixed });
  if (chosen.saved !== savedFixed)
    setChosen({ saved: savedFixed, kind: savedFixed });
  const fixed = chosen.kind;
  const modeId = useId();
  const duration = task.duration ?? 1;
  const edit = (patch: Partial<Task>) => (onEdit(patch) ? undefined : blocked);
  const field = { readOnly: disabled, onAbandon, invalid: labels.invalidDate };

  function changeMode(next: string) {
    if (next !== "manual") {
      onEdit({ mode: next === "alap" ? "alap" : "asap" });
      return;
    }
    onEdit({
      mode: "manual",
      start,
      finish,
      ...(finish
        ? manualDates({ start, duration }, { finish }, calendar)
        : undefined),
      fixedStart: undefined,
      fixedFinish: undefined,
      ...Object.fromEntries(bounds.map((key) => [key, undefined])),
    });
  }

  function saveDuration(value: string) {
    const days = Number(value);
    if (
      value === "" ||
      !Number.isSafeInteger(days) ||
      days < 0 ||
      days > longestDuration
    )
      return labels.invalidDuration;
    if (!manual) return edit({ duration: days });
    const patch = manualDates(task, { duration: days }, calendar);
    return patch ? edit(patch) : labels.invalidDuration;
  }

  function saveDate(
    change: { start: string | undefined } | { finish: string | undefined },
  ) {
    const patch = manualDates(task, change, calendar);
    return patch ? edit(patch) : labels.invalidRange;
  }

  const optional = (key: (typeof bounds)[number] | "deadline") => (
    <FieldInput
      key={key}
      {...field}
      type="date"
      name={key}
      label={key === "deadline" ? labels.deadline : labels.constraints[key]}
      value={task[key] ?? ""}
      onSave={(value) => edit({ [key]: value || undefined })}
    />
  );

  return (
    <div className="task-schedule-editor">
      {!manual && start && finish && (
        <p className="schedule-dates">{labels.dates(start, finish)}</p>
      )}
      <FieldInput
        {...field}
        type="number"
        name="duration"
        min="0"
        max={String(longestDuration)}
        label={labels.duration}
        value={String(duration)}
        invalid={labels.invalidDuration}
        onSave={saveDuration}
      />
      <div className="detail-field">
        <span className="field-name">
          <label htmlFor={modeId}>{labels.mode}</label>
          <HelpButton topic="schedule" language={language} onOpen={onHelp} />
        </span>
        <select
          id={modeId}
          name="schedulingMode"
          disabled={disabled}
          value={mode}
          onChange={(event) => changeMode(event.currentTarget.value)}
        >
          <option value="asap">{labels.asap}</option>
          {(alapEditable || mode === "alap") && (
            <option value="alap">{labels.alap}</option>
          )}
          <option value="manual">{labels.manual}</option>
        </select>
      </div>
      {manual ? (
        <>
          <FieldInput
            {...field}
            type="date"
            name="start"
            label={labels.start}
            value={task.start ?? ""}
            onSave={(value) => saveDate({ start: value || undefined })}
          />
          <FieldInput
            {...field}
            type="date"
            name="finish"
            label={labels.finish}
            value={task.finish ?? ""}
            onSave={(value) => saveDate({ finish: value || undefined })}
          />
        </>
      ) : (
        <>
          <label className="detail-field">
            {labels.fixedDate}
            <select
              name="fixedDate"
              value={fixed}
              disabled={disabled}
              onChange={(event) => {
                const { value } = event.currentTarget;
                const kind =
                  value === "fixedStart" || value === "fixedFinish"
                    ? value
                    : "";
                if (
                  kind ||
                  !savedFixed ||
                  onEdit({ fixedStart: undefined, fixedFinish: undefined })
                )
                  setChosen({ saved: savedFixed, kind });
              }}
            >
              <option value="">{labels.noFixed}</option>
              <option value="fixedStart">{labels.fixedStart}</option>
              <option value="fixedFinish">{labels.fixedFinish}</option>
            </select>
          </label>
          {fixed && (
            <FieldInput
              key={fixed}
              {...field}
              type="date"
              name="fixedDateValue"
              label={labels[fixed]}
              value={(fixed === savedFixed && task[fixed]) || ""}
              onSave={(value) =>
                edit({
                  fixedStart: undefined,
                  fixedFinish: undefined,
                  [fixed]: value || undefined,
                })
              }
            />
          )}
        </>
      )}
      {deadlineEditable && optional("deadline")}
      {!manual && (
        <details open={bounds.some((key) => task[key])}>
          <summary>{labels.dateConstraints}</summary>
          {bounds.map(optional)}
        </details>
      )}
    </div>
  );
}
