import type { Language } from "./messages";

export type HelpTopic =
  "schedule" | "predecessors" | "colors" | "shared" | "connection";

export const helpTopics = {
  ja: {
    topics: {
      schedule: "日程の計算方法",
      predecessors: "先行タスクの書き方",
      colors: "色の意味",
      shared: "共有設定",
      connection: "GitHub との接続",
    },
    about: (topic: string) => `${topic}のヘルプ`,
  },
  en: {
    topics: {
      schedule: "How dates are calculated",
      predecessors: "How to enter predecessors",
      colors: "What the colors mean",
      shared: "Shared settings",
      connection: "Connection to GitHub",
    },
    about: (topic: string) => `Help: ${topic}`,
  },
};

/** Opens one section of the help from the place it explains. */
export function HelpButton({
  topic,
  language,
  onOpen,
}: {
  topic: HelpTopic;
  language: Language;
  onOpen: (topic: HelpTopic) => void;
}) {
  const text = helpTopics[language];
  const label = text.about(text.topics[topic]);
  return (
    <button
      type="button"
      className="help-button"
      aria-label={label}
      title={label}
      onClick={() => onOpen(topic)}
    >
      ?
    </button>
  );
}
