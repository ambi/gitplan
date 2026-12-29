const ja = {
  language: "言語",
  connectTitle: "GitHub に接続",
  connectIntro: "GitHub Project を開き、タスクと日程を確認できます。",
  github: "GitHub",
  readOnly: "読み取り専用",
  token: "個人アクセストークン",
  tokenPlaceholder: "GitHub のトークンを貼り付け",
  remember: "このブラウザにトークンを保存する",
  session: "保存を選ばない場合、タブを閉じると消えます。",
  organization: "組織名（任意）",
  organizationHint: "組織の Project を開くときに入力します。",
  permissionsTitle: "トークンを作成する",
  classic:
    "個人の Project には classic を使い、repo と read:project を選びます。",
  fineGrained:
    "組織の Project には fine-grained を使い、組織の Projects と対象リポジトリの Issues に読み取り権限を付けます。組織の承認が必要な場合があります。",
  expiration: "トークンには有効期限を設定してください。",
  openGitHub: "GitHub で作成手順を開く",
  connect: "接続",
  connecting: "接続中…",
  useSaved: "保存済みのトークンで接続",
  clear: "トークンを削除して切断",
  cleared: "このブラウザに保存したトークンを削除しました。",
  storage:
    "トークンを保存できませんでした。ブラウザのサイトデータの設定を確認してください。",
  projectsTitle: "Project を選択",
  projectsIntro: "表示する GitHub Project を選んでください。",
  emptyProjects:
    "開ける Project がありません。GitHub で Project があることと、トークンの権限を確認してください。",
  personal: "個人の Project",
  open: "Project を開く",
  opening: "Project を読み込み中…",
  back: "Project 一覧",
  calendar: "ガントチャート",
  view: "表示単位",
  day: "日",
  week: "週",
  month: "月",
  today: "今日",
  table: "タスク",
  start: "開始日",
  finish: "終了日",
  emptyPlan:
    "この Project に表示できる issue はありません。下書きは GitHub で issue に変換できます。",
  taskCount: (count: number) => `${count.toLocaleString("ja")} 件のタスク`,
  errors: {
    token:
      "トークンが無効か期限切れです。GitHub で確認し、使えるトークンで接続し直してください。",
    permissions:
      "Project または issue を読む権限がありません。トークンの権限、組織名、組織の承認を確認してください。",
    rate: "GitHub API の利用上限に達しました。時間をおいてから再試行してください。",
    network:
      "GitHub との通信に失敗しました。インターネット接続や GitHub の稼働状況を確認し、再試行してください。",
  },
  retryAfter: (time: string) => `${time} 以降に再試行してください。`,
};

const en: typeof ja = {
  language: "Language",
  connectTitle: "Connect to GitHub",
  connectIntro: "Open a GitHub Project to see your tasks and schedule.",
  github: "GitHub",
  readOnly: "Read only",
  token: "Personal access token",
  tokenPlaceholder: "Paste your GitHub token",
  remember: "Remember this token in this browser",
  session: "By default, the token is removed when you close this tab.",
  organization: "Organization name (optional)",
  organizationHint: "Enter the organization name to open one of its projects.",
  permissionsTitle: "Create a token",
  classic:
    "For personal projects, use a classic token with the repo and read:project scopes.",
  fineGrained:
    "For organization projects, use a fine-grained token with read access to the organization's Projects and the selected repositories' Issues. Your organization may require approval.",
  expiration: "Set an expiration date for your token.",
  openGitHub: "Open token setup instructions on GitHub",
  connect: "Connect",
  connecting: "Connecting…",
  useSaved: "Connect with saved token",
  clear: "Remove token and disconnect",
  cleared: "The token stored in this browser was removed.",
  storage:
    "The token could not be saved. Check your browser’s site data settings.",
  projectsTitle: "Select a project",
  projectsIntro: "Choose the GitHub Project you want to view.",
  emptyProjects:
    "No projects available. Check that the project exists on GitHub and that your token has access.",
  personal: "Personal projects",
  open: "Open project",
  opening: "Loading project…",
  back: "Projects",
  calendar: "Gantt chart",
  view: "Time scale",
  day: "Day",
  week: "Week",
  month: "Month",
  today: "Today",
  table: "Tasks",
  start: "Start",
  finish: "Finish",
  emptyPlan:
    "There are no issues to display in this project. You can convert draft items to issues on GitHub.",
  taskCount: (count) =>
    `${count.toLocaleString("en")} ${count === 1 ? "task" : "tasks"}`,
  errors: {
    token:
      "Your token is invalid or expired. Check it on GitHub and reconnect with a valid token.",
    permissions:
      "Your token cannot read this project or its issues. Check its permissions, the organization name, and any required approval.",
    rate: "You’ve reached a GitHub API limit. Wait before trying again.",
    network:
      "GitHub could not be reached. Check your internet connection or GitHub’s status and try again.",
  },
  retryAfter: (time) => `Try again after ${time}.`,
};

export const messages = { ja, en };
export type Language = keyof typeof messages;
export type Messages = typeof ja;
