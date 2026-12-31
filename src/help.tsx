import { type ReactNode, useLayoutEffect, useRef } from "react";
import { dependencyMessages } from "./dependency-editor";
import { type HelpTopic, helpTopics } from "./help-button";
import { Icon } from "./icon";
import type { Language } from "./messages";
import { dependencyTypes } from "./schedule-fields";

export const helpMessages = {
  ja: {
    title: "ヘルプ",
    close: "ヘルプを閉じる",
    modes: [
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
    dates:
      "自動のタスクの開始予定日を表で変えると、「この日より前に開始しない」制約になります。終了予定日を変えると、期間が変わります。",
    predecessors:
      "先行タスクは、名前で探すか、WBS 番号に種類とラグを付けて入力します。複数あるときはカンマで区切ります。",
    colors: [
      ["緑の行", "進行中"],
      ["赤の行", "遅れ。終了予定日を過ぎています"],
      ["黄の行", "確認が必要。内容は、画面右上の警告のボタンで分かります"],
      ["灰色の行", "完了または中止"],
      ["赤いバー", "クリティカル。遅れるとプランの終了が遅れます"],
      ["灰色の日", "休みの曜日"],
      ["薄い赤の日", "祝日と会社の休日"],
    ],
    shared: [
      "プランの計算の方向と基準日、稼働カレンダー、予定日に使うフィールド、タスクを作るリポジトリは、この Project を GitPlan で開く全員に共通の設定です。",
      "プランの設定を保存しても、タスクの日付は GitHub に書き込みません。計算した日付が GitHub の値と違うタスクは、未反映の変更として残ります。",
      "表示列と GitHub への反映方式は、利用者ごとに保存します。",
    ],
    connection:
      "接続を終了すると、GitPlan がこのタブとブラウザに保存したトークンと再開情報を消し、接続画面に戻ります。トークンそのものは無効になりません。使わなくなったら、GitHub の設定で削除してください。",
  },
  en: {
    title: "Help",
    close: "Close help",
    modes: [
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
    dates:
      "Changing the planned start of an automatic task in the table keeps it from starting before that date. Changing the planned finish changes its duration.",
    predecessors:
      "Find a predecessor by name, or enter its WBS number with a type and lag. Separate several with commas.",
    colors: [
      ["Green row", "In progress"],
      ["Red row", "Late: the planned finish has passed"],
      ["Yellow row", "Needs a check. The warning button in the bar shows why"],
      ["Gray row", "Done or cancelled"],
      ["Red bar", "Critical: a delay here delays the whole plan"],
      ["Gray day", "Weekly day off"],
      ["Light red day", "Public or company holiday"],
    ],
    shared: [
      "The scheduling direction and base date, the work calendar, the fields used for planned dates, and the repository for new tasks are shared by everyone who opens this project in GitPlan.",
      "Saving plan settings does not write task dates to GitHub. Tasks whose calculated dates differ stay as pending changes.",
      "Table columns and how changes are applied to GitHub are saved for each person.",
    ],
    connection:
      "Disconnecting removes the token and connection details that GitPlan saved in this tab and browser, then returns to the connection screen. The token itself stays valid. Delete it in your GitHub settings when you no longer need it.",
  },
} as const;

const terms = (entries: readonly (readonly [string, string])[]) => (
  <dl>
    {entries.map(([term, meaning]) => (
      <div key={term}>
        <dt>{term}</dt>
        <dd>{meaning}</dd>
      </div>
    ))}
  </dl>
);

export function HelpDialog({
  topic,
  language,
  onClose,
}: {
  /** The section to start from. */
  topic?: HelpTopic;
  language: Language;
  onClose: () => void;
}) {
  const text = helpMessages[language];
  const dependency = dependencyMessages[language];
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // Closing a modal dialog returns the focus to where it was opened.
    return () => element?.close();
  }, []);
  useLayoutEffect(() => {
    const heading = dialog.current?.querySelector<HTMLElement>(
      topic ? `[data-topic="${topic}"]` : "h2",
    );
    heading?.focus();
    heading?.scrollIntoView({ block: "start" });
  }, [topic]);

  const sections: Record<HelpTopic, ReactNode> = {
    schedule: (
      <>
        {terms(text.modes)}
        <p>{text.dates}</p>
      </>
    ),
    predecessors: (
      <>
        <p>{text.predecessors}</p>
        {terms([
          ["3", dependency.types.FS],
          ...dependencyTypes
            .filter((type) => type !== "FS")
            .map((type) => [`3${type}`, dependency.types[type]] as const),
          ["3FS+2d", dependency.lagDays(2)],
          ["3FS-1d", dependency.lagDays(-1)],
        ])}
      </>
    ),
    colors: terms(text.colors),
    shared: text.shared.map((paragraph) => <p key={paragraph}>{paragraph}</p>),
    connection: <p>{text.connection}</p>,
  };
  return (
    <dialog
      ref={dialog}
      className="modal-dialog help-dialog"
      aria-labelledby="help-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="panel-header">
        <h2 id="help-title" tabIndex={-1}>
          {text.title}
        </h2>
        <button
          type="button"
          className="icon-button"
          aria-label={text.close}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </header>
      {(Object.keys(sections) as HelpTopic[]).map((name) => (
        <section key={name}>
          <h3 data-topic={name} tabIndex={-1}>
            {helpTopics[language].topics[name]}
          </h3>
          {sections[name]}
        </section>
      ))}
    </dialog>
  );
}
