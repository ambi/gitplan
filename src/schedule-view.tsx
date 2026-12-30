import { useEffect, useId, useRef, useState } from "react";
import { dayNumber, isDate } from "./dates";
import { settingsLocation } from "./github";
import { japaneseHolidays, japaneseHolidayYears } from "./japanese-holidays";
import type { Language } from "./messages";
import type { Dependency, Plan, PlanSettings, Task } from "./plan";
import { taskMode } from "./schedule";
import { constraintProperties, dependencyTypes } from "./schedule-fields";
import { workCalendar } from "./work-calendar";

export const scheduleMessages = {
  ja: {
    settings: "計画の設定",
    settingsScope:
      "計画全体の設定です。保存すると、この Project を GitPlan で開く全員に適用されます。",
    calendar: "稼働カレンダー",
    anchor: "計画の開始日",
    finishAnchor: "計画の終了日",
    direction: "計算の方向",
    fromStart: "開始日から計算",
    fromStartEffect:
      "計画の開始日を入力します。自動タスクを、開始日から順に配置します。",
    fromFinish: "終了日から逆算",
    fromFinishEffect:
      "計画の終了日を入力します。終了日に間に合う最も遅い開始日を求め、そこから自動タスクを配置します。",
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
      "自動タスクの日程を計算するには、「計画の設定」で計画の開始日か終了日を入力してください。",
    weekdays: "週の稼働曜日",
    days: ["月", "火", "水", "木", "金", "土", "日"],
    holidays: "祝日",
    company: "会社の休日",
    workdays: "休日の出勤日",
    datesHint:
      "日付を YYYY-MM-DD で入力してください。改行またはカンマで区切れます。",
    year: "年",
    import: "日本の祝日を追加",
    preview: "日程をプレビュー",
    saveSection: "プレビューと保存",
    saveTarget: "保存先",
    saveContents:
      "計算の方向と日付、稼働カレンダーを保存します。タスクの日付は保存しません。計算した日付が GitHub の値と異なるタスクは、未反映の変更として残ります。",
    previewHint:
      "保存する前に、下の表とガントチャートで日程をプレビューしてください。",
    previewing:
      "プレビュー中です。下の表とガントチャートで日程を確認してください。GitHub にはまだ保存していません。",
    saveCalendar: "設定を GitHub に保存",
    savingCalendar: "GitHub に保存中…",
    cancel: "キャンセル",
    invalidDates: "日付を確認してください。",
    predecessor: "先行",
    dependencyHint:
      "例: 3FS+2d は、WBS 3 が終わって 2 稼働日空けてから開始します。複数はカンマで区切ります。種類の一覧は「操作キー」にあります。",
    invalidDependency:
      "先行欄の WBS 番号、種類、ラグを確認してください。同じタスクを重複して指定できません。",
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
    modeEffects: [
      [
        "できるだけ早く・できるだけ遅く",
        "先行タスク、期間、稼働日から日程を自動で計算します。先行タスクが動くと、このタスクも動きます。",
      ],
      [
        "日付の固定",
        "自動計算のまま、開始日か終了日だけを指定した日に固定します。先行タスクが遅れても動きません。",
      ],
      [
        "手動",
        "入力した開始日と終了日をそのまま使います。先行タスクが動いても変わらず、依存に合わなければ警告します。",
      ],
    ],
    start: "開始予定日",
    finish: "終了予定日",
    save: "日程を更新",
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
    settingsScope:
      "These settings cover the whole plan. Once saved, they apply to everyone who opens this project in GitPlan.",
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
    datesHint: "Enter dates as YYYY-MM-DD, separated by commas or new lines.",
    year: "Year",
    import: "Add Japanese holidays",
    preview: "Preview schedule",
    saveSection: "Preview and save",
    saveTarget: "Saves to",
    saveContents:
      "This saves the scheduling direction, its date, and the work calendar. It does not save task dates. Tasks whose calculated dates differ from GitHub stay as pending changes.",
    previewHint:
      "Before saving, preview the schedule in the table and Gantt chart below.",
    previewing:
      "Previewing. Check the schedule in the table and Gantt chart below. Nothing has been saved to GitHub yet.",
    saveCalendar: "Save settings to GitHub",
    savingCalendar: "Saving to GitHub…",
    cancel: "Cancel",
    invalidDates: "Check the dates you entered.",
    predecessor: "Predecessors",
    dependencyHint:
      "Example: 3FS+2d starts 2 workdays after WBS 3 finishes. Separate entries with commas. Keyboard shortcuts lists the types.",
    invalidDependency:
      "Check each WBS number, type, and lag. Enter each predecessor only once.",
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
    modeEffects: [
      [
        "As early / as late as possible",
        "Dates are calculated from predecessors, duration, and working days. The task moves when a predecessor moves.",
      ],
      [
        "Fixed date",
        "Still automatic, but the start or finish stays on the date you choose, even if a predecessor is late.",
      ],
      [
        "Manual",
        "Uses the start and finish you enter. They never move, and a warning appears if they conflict with a dependency.",
      ],
    ],
    start: "Planned start",
    finish: "Planned finish",
    save: "Update schedule",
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

function dateList(text: string) {
  return [...new Set(text.split(/[\s,、]+/).filter(Boolean))].sort();
}

export function CalendarEditor({
  plan,
  language,
  id,
  disabled,
  saving,
  onPreview,
  onSave,
  onClose,
}: {
  plan: Plan;
  language: Language;
  id: string;
  disabled: boolean;
  saving: boolean;
  onPreview: (value?: CalendarPreview) => void;
  onSave: (value: CalendarPreview, original: Plan) => Promise<boolean>;
  onClose: () => void;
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
  const [holidays, setHolidays] = useState(
    initial?.calendar.holidays.join("\n") ?? "",
  );
  const [company, setCompany] = useState(
    initial?.calendar.companyHolidays?.join("\n") ?? "",
  );
  const [workdays, setWorkdays] = useState(
    initial?.calendar.workingDays.join("\n") ?? "",
  );
  const [year, setYear] = useState(new Date().getFullYear());
  const [invalid, setInvalid] = useState(false);
  const [preview, setPreview] = useState<CalendarPreview>();
  const calendarDates = [
    {
      id: "holiday",
      label: labels.holidays,
      value: holidays,
      update: setHolidays,
    },
    {
      id: "company-holiday",
      label: labels.company,
      value: company,
      update: setCompany,
    },
    {
      id: "working-day",
      label: labels.workdays,
      value: workdays,
      update: setWorkdays,
    },
  ];

  function resetPreview() {
    setPreview(undefined);
    onPreview(undefined);
    setInvalid(false);
  }

  return (
    <form
      id={id}
      className="wbs-panel schedule-editor"
      aria-label={labels.settings}
      onSubmit={(event) => {
        event.preventDefault();
        const calendar = {
          weekdays: [...weekdays].sort(),
          holidays: dateList(holidays),
          companyHolidays: dateList(company),
          workingDays: dateList(workdays),
        };
        if (
          (anchor && !isDate(anchor)) ||
          [
            ...calendar.holidays,
            ...calendar.companyHolidays,
            ...calendar.workingDays,
          ].some((date) => !isDate(date))
        ) {
          setInvalid(true);
          return;
        }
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
      <p className="settings-note">{labels.settingsScope}</p>
      <fieldset disabled={disabled}>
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
      <fieldset disabled={disabled}>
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
        <div className="wbs-actions">
          <label>
            {labels.year}
            <select
              name="holidayYear"
              value={year}
              onChange={(event) => setYear(Number(event.currentTarget.value))}
            >
              {!japaneseHolidayYears.includes(year) && <option>{year}</option>}
              {japaneseHolidayYears.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!japaneseHolidayYears.includes(year)}
            onClick={() => {
              setHolidays(
                dateList([holidays, ...japaneseHolidays(year)].join("\n")).join(
                  "\n",
                ),
              );
              resetPreview();
            }}
          >
            {labels.import}
          </button>
        </div>
        <p className="secondary settings-note">{labels.datesHint}</p>
        <div className="calendar-exceptions">
          {calendarDates.map(({ id, label, value, update }) => (
            <label key={id}>
              {label}
              <textarea
                name={id}
                rows={4}
                value={value}
                onChange={(event) => {
                  update(event.currentTarget.value);
                  resetPreview();
                }}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{labels.saveSection}</legend>
        {file && (
          <p className="settings-note">
            {labels.saveTarget}{" "}
            <a href={file.url} target="_blank" rel="noreferrer">
              {file.repository}/{file.path}
            </a>
          </p>
        )}
        <p className="secondary settings-note">{labels.saveContents}</p>
        {invalid && (
          <p className="settings-note" role="alert">
            {labels.invalidDates}
          </p>
        )}
        <p className="settings-note" role="status">
          {!saving && (preview ? labels.previewing : labels.previewHint)}
        </p>
        <div className="wbs-actions">
          <button type="submit" disabled={disabled}>
            {labels.preview}
          </button>
          <button
            type="button"
            disabled={disabled || !preview}
            onClick={() => {
              if (preview)
                void onSave(preview, original).then((saved) => {
                  if (saved) onClose();
                });
            }}
          >
            {saving ? labels.savingCalendar : labels.saveCalendar}
          </button>
          <button type="button" disabled={disabled} onClick={onClose}>
            {labels.cancel}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function TaskScheduleEditor({
  task,
  start,
  finish,
  calendar,
  language,
  disabled,
  deadlineEditable,
  alapEditable,
  onEdit,
}: {
  task: Task;
  start?: string;
  finish?: string;
  calendar: Calendar;
  language: Language;
  disabled: boolean;
  deadlineEditable: boolean;
  alapEditable: boolean;
  onEdit: (patch: Partial<Task>) => void;
}) {
  const labels = scheduleMessages[language];
  const [mode, setMode] = useState(taskMode(task));
  const [manualStart, setStart] = useState(start ?? "");
  const [manualFinish, setFinish] = useState(finish ?? "");
  const [duration, setDuration] = useState(String(task.duration ?? 1));
  const [fixed, setFixed] = useState(
    task.fixedStart ? "fixedStart" : task.fixedFinish ? "fixedFinish" : "",
  );
  const [fixedDate, setFixedDate] = useState(
    task.fixedStart ?? task.fixedFinish ?? "",
  );
  const [constraints, setConstraints] = useState(task);
  const effects = useId();
  const bounds = [
    constraintProperties["start>="],
    constraintProperties["start<="],
    constraintProperties["finish>="],
    constraintProperties["finish<="],
  ] as const;
  return (
    <form
      className="wbs-actions task-schedule-editor"
      onSubmit={(event) => {
        event.preventDefault();
        const days = Number(duration);
        const milestoneDate =
          days === 0 ? manualStart || manualFinish : undefined;
        const length =
          mode === "manual" && manualStart && manualFinish && days !== 0
            ? Math.max(
                1,
                workCalendar(calendar).count(
                  dayNumber(manualStart),
                  dayNumber(manualFinish),
                ),
              )
            : days;
        onEdit({
          mode,
          duration: length,
          fixedStart:
            mode !== "manual" && fixed === "fixedStart" ? fixedDate : undefined,
          fixedFinish:
            mode !== "manual" && fixed === "fixedFinish"
              ? fixedDate
              : undefined,
          ...Object.fromEntries(
            bounds.map((key) => [
              key,
              mode === "manual" ? undefined : constraints[key],
            ]),
          ),
          ...(deadlineEditable ? { deadline: constraints.deadline } : {}),
          ...(mode === "manual"
            ? {
                start: milestoneDate || manualStart || undefined,
                finish: milestoneDate || manualFinish || undefined,
              }
            : {}),
        });
      }}
    >
      <label>
        {labels.mode}
        <select
          name="schedulingMode"
          aria-describedby={effects}
          disabled={disabled}
          value={mode}
          onChange={(event) =>
            setMode(event.currentTarget.value as Task["mode"] & string)
          }
        >
          <option value="asap">{labels.asap}</option>
          {(alapEditable || mode === "alap") && (
            <option value="alap">{labels.alap}</option>
          )}
          <option value="manual">{labels.manual}</option>
        </select>
      </label>
      <label>
        {labels.duration}
        <input
          type="number"
          min="0"
          step="1"
          max="3652424"
          required
          value={duration}
          disabled={disabled}
          onChange={(event) => setDuration(event.currentTarget.value)}
        />
      </label>
      {mode === "manual" && (
        <>
          <label>
            {labels.start}
            <input
              type="date"
              value={manualStart}
              max={manualFinish || undefined}
              disabled={disabled}
              onChange={(event) => setStart(event.currentTarget.value)}
            />
          </label>
          <label>
            {labels.finish}
            <input
              type="date"
              value={manualFinish}
              min={manualStart || undefined}
              disabled={disabled}
              onChange={(event) => setFinish(event.currentTarget.value)}
            />
          </label>
        </>
      )}
      {mode !== "manual" && (
        <>
          <label>
            {labels.fixedDate}
            <select
              name="fixedDate"
              value={fixed}
              disabled={disabled}
              onChange={(event) => setFixed(event.currentTarget.value)}
            >
              <option value="">{labels.noFixed}</option>
              <option value="fixedStart">{labels.fixedStart}</option>
              <option value="fixedFinish">{labels.fixedFinish}</option>
            </select>
          </label>
          {fixed && (
            <label>
              {fixed === "fixedStart" ? labels.fixedStart : labels.fixedFinish}
              <input
                type="date"
                value={fixedDate}
                required
                disabled={disabled}
                onChange={(event) => setFixedDate(event.currentTarget.value)}
              />
            </label>
          )}
          {bounds.map((key) => (
            <label key={key}>
              {labels.constraints[key]}
              <input
                type="date"
                disabled={disabled}
                value={constraints[key] ?? ""}
                onChange={(event) =>
                  setConstraints({
                    ...constraints,
                    [key]: event.currentTarget.value || undefined,
                  })
                }
              />
            </label>
          ))}
        </>
      )}
      {deadlineEditable && (
        <label>
          {labels.deadline}
          <input
            type="date"
            disabled={disabled}
            value={constraints.deadline ?? ""}
            onChange={(event) =>
              setConstraints({
                ...constraints,
                deadline: event.currentTarget.value || undefined,
              })
            }
          />
        </label>
      )}
      <button type="submit" disabled={disabled}>
        {labels.save}
      </button>
      <dl id={effects} className="mode-effects secondary">
        {labels.modeEffects.map(([name, effect]) => (
          <div key={name} className="mode-effect">
            <dt>{name}</dt>
            <dd>{effect}</dd>
          </div>
        ))}
      </dl>
    </form>
  );
}

export function parsePredecessors(
  value: string,
  wbs: ReadonlyMap<string, string>,
) {
  const dependencies: Dependency[] = [];
  const seen = new Set<string>();
  for (const entry of value
    .trim()
    .split(/[,;、]+/)
    .filter(Boolean)) {
    const match = /^([0-9]+(?:\.[0-9]+)*)(FS|SS|FF|SF)?(?:([+-]\d+)d?)?$/i.exec(
      entry.trim(),
    );
    if (!match) return undefined;
    const from = wbs.get(match[1]);
    const type = dependencyTypes.find(
      (type) => type === (match[2] ?? "FS").toUpperCase(),
    );
    const lag = Number(match[3] ?? 0);
    if (!from || !type || !Number.isSafeInteger(lag) || seen.has(from))
      return undefined;
    seen.add(from);
    dependencies.push({ from, type, lag });
  }
  return dependencies;
}

export function PredecessorInput({
  initial,
  label,
  disabled,
  tabStop,
  hint,
  onActive,
  onEdit,
}: {
  initial: string;
  label: string;
  disabled: boolean;
  tabStop: boolean;
  hint: string;
  onActive: (active: boolean) => void;
  onEdit: (value: string) => boolean;
}) {
  const [value, setValue] = useState(initial);
  const active = useRef(false);
  const changeActive = (next: boolean) => {
    active.current = next;
    onActive(next);
  };
  useEffect(
    () => () => {
      // Scrolling can remove a focused row without a blur event.
      if (active.current) onActive(false);
    },
    [onActive],
  );
  return (
    <input
      className="predecessor-input"
      tabIndex={tabStop ? 0 : -1}
      aria-label={label}
      aria-describedby="table-hint"
      title={hint}
      disabled={disabled}
      value={value}
      onFocus={() => changeActive(true)}
      onChange={(event) => setValue(event.currentTarget.value)}
      onBlur={() => {
        changeActive(false);
        if (value !== initial && !onEdit(value)) setValue(initial);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
