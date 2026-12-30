const ja = {
  language: "言語",
  connectTitle: "GitHub に接続",
  connectIntro: "GitHub Project を開き、タスクと日程を確認できます。",
  github: "GitHub",
  token: "アクセストークン (PAT)",
  tokenPlaceholder: "GitHub のトークンを貼り付け",
  remember: "タブを閉じても接続情報を保存する",
  session:
    "保存すると、次回はトークンや組織名の入力と Project の選択を省けます。チェックしない場合、接続情報はタブを閉じると消えます。",
  organization: "組織のログイン名",
  organizationHint:
    "組織の Project を開く場合は、github.com/ に続く組織のログイン名を入力します。個人の Project を開く場合は空欄にします。",
  permissionsTitle: "トークンを作成する",
  classic:
    "個人の Project には classic を使い、repo と read:project を選びます。",
  fineGrained:
    "組織の Project には fine-grained を使い、組織の Projects と対象リポジトリの Issues に読み取り権限を付けます。組織の承認が必要な場合があります。共有設定を開く場合は、設定用リポジトリの Contents にも読み取り権限を付けます。",
  expiration: "トークンには有効期限を設定してください。",
  openGitHub: "GitHub で作成手順を開く",
  connect: "接続",
  connecting: "接続中…",
  useSaved: "保存済みの接続で再開",
  resumeHint:
    "保存済みのトークンで接続します。前回の Project が開ける場合は、そのまま計画に進みます。",
  connectionMenu: "接続",
  clear: "GitHub との接続を終了",
  clearHint:
    "GitPlan がこのタブとブラウザに保存したトークンと再開情報を消し、接続画面に戻ります。GitHub 側では同じトークンを使い続けられます。",
  cleared:
    "GitHub との接続を終了し、GitPlan のトークンと再開情報を削除しました。",
  storage:
    "接続情報の保存先にアクセスできませんでした。ブラウザのサイトデータの設定を確認してください。",
  projectsTitle: "Project を選択",
  emptyProjects:
    "開ける Project がありません。GitHub で Project があることと、トークンの権限を確認してください。",
  personal: "個人の Project",
  open: "Project を開く",
  opening: "Project を読み込み中…",
  cachedPlan: "前回の計画を表示しています。最新の計画を読み込んでいます。",
  back: "Project 一覧",
  commandPalette: "コマンドパレット",
  closePalette: "閉じる",
  calendar: "ガントチャート",
  view: "表示単位",
  day: "日",
  week: "週",
  month: "月",
  today: "今日",
  table: "タスク",
  start: "開始予定日",
  finish: "終了予定日",
  emptyPlan: "この Project に表示できる issue はありません。",
  taskCount: (count: number) => `${count.toLocaleString("ja")} 件のタスク`,
  setup: "計画を初期設定",
  setupIntro: "設定を共有するリポジトリを指定してください。",
  setupRepository: "設定用リポジトリ（owner/repo）",
  setupPermissions:
    "Project の編集権限と、設定用リポジトリの Contents への書き込み権限が必要です。classic トークンでは project と repo を使います。",
  setupPreview: "変更内容を確認",
  setupSave: "了承して GitHub に保存",
  setupRetry: "保存を再試行",
  setupSaving: "GitHub に保存中…",
  setupBack: "計画に戻る",
  setupEdit: "設定を変更",
  setupNewFields: "追加するフィールド",
  setupCreateDate: (name: string) => `${name} を作成`,
  setupFile: "作成する設定ファイル",
  setupExistingFile: "使う設定ファイル",
  setupUpdateFile: "更新する設定ファイル",
  setupReadme: "Project README への追記",
  setupShared: (repository: string) => `共有設定 · ${repository}`,
  setupSharedScope:
    "この Project を GitPlan で開くと、全員に同じ設定が適用されます。計画全体の計算の方向と基準日、稼働カレンダー、予定日に使うフィールド、タスクを作るリポジトリが含まれます。表示列と反映方式は含まれず、利用者ごとに保存されます。",
  setupSharedFile: "GitHub で設定ファイルを開く",
  setupSuccess: "計画の初期設定を保存しました。",
  draftHelp:
    "Project に下書きがあります。GitHub の項目メニューで「Convert to issue」を選び、リポジトリを指定すると計画に表示できます。",
  draftGuide: "下書きを issue に変換する手順",
  projectOnGitHub: "GitHub で Project を開く",
  errorStep: {
    issue: "タスクの反映でエラーが発生しました。",
    file: "設定ファイルを保存できませんでした。",
    field: "Project のフィールドを追加できませんでした。",
    readme: "Project README に追記できませんでした。",
  },
  errors: {
    token:
      "トークンが無効か期限切れです。GitHub で確認し、使えるトークンで接続し直してください。",
    permissions:
      "GitHub のデータにアクセスできません。Project、issue、設定用リポジトリへの権限と、組織の承認を確認してください。",
    repository: "設定用リポジトリは owner/repo の形式で入力してください。",
    projectWrite:
      "Project を編集できません。Project の編集権限とトークンの Projects 権限を確認してください。",
    repositoryWrite: "設定用リポジトリへの書き込み権限が必要です。",
    emptyRepository:
      "設定用リポジトリのデフォルトブランチが見つかりません。先に GitHub で最初のコミットを作ってください。",
    sameDateField:
      "開始予定日と終了予定日には、期限や実績終了日とは別のフィールドを一つずつ選んでください。",
    fieldConflict:
      "同じ名前のフィールドが複数あるか、型や選択肢が一致しません。GitHub で確認してください。",
    fieldLimit:
      "必要なフィールドを追加すると Project のフィールド数の上限を超えます。",
    config:
      "Project README の設定先か、共有設定ファイルの内容を確認してください。",
    setupChanged:
      "確認後に Project または設定ファイルが変わりました。開き直して変更内容を確認してください。",
    creationUncertain:
      "issue の作成結果を確認できません。再試行すると作成済みの issue を探します。",
    writeRejected:
      "GitHub が更新を拒否しました。権限、ブランチの保護ルール、ほかの人の更新を確認して再試行してください。",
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
  token: "Access token (PAT)",
  tokenPlaceholder: "Paste your GitHub token",
  remember: "Keep connection details after closing this tab",
  session:
    "Save to reopen your last project without re-entering the token or organization. If unchecked, connection details are forgotten when you close this tab.",
  organization: "Organization login",
  organizationHint:
    "For an organization project, enter the organization’s login after github.com/. Leave this blank for personal projects.",
  permissionsTitle: "Create a token",
  classic:
    "For personal projects, use a classic token with the repo and read:project scopes.",
  fineGrained:
    "For organization projects, use a fine-grained token with read access to the organization's Projects and the selected repositories' Issues. Your organization may require approval. To open shared settings, also grant read access to Contents in the settings repository.",
  expiration: "Set an expiration date for your token.",
  openGitHub: "Open token setup instructions on GitHub",
  connect: "Connect",
  connecting: "Connecting…",
  useSaved: "Resume saved connection",
  resumeHint:
    "Connect with the saved token and go straight to your last project if it’s still available.",
  connectionMenu: "Connection",
  clear: "Disconnect from GitHub",
  clearHint:
    "GitPlan clears the token and connection details it saved in this tab and browser, then returns to the connection screen. The token still works on GitHub.",
  cleared:
    "Disconnected from GitHub and removed the token and connection details saved by GitPlan.",
  storage:
    "GitPlan couldn’t access the saved connection. Check your browser’s site data settings.",
  projectsTitle: "Select a project",
  emptyProjects:
    "No projects available. Check that the project exists on GitHub and that your token has access.",
  personal: "Personal projects",
  open: "Open project",
  opening: "Loading project…",
  cachedPlan: "Showing the previous plan while loading the latest version.",
  back: "Projects",
  commandPalette: "Command palette",
  closePalette: "Close",
  calendar: "Gantt chart",
  view: "Time scale",
  day: "Day",
  week: "Week",
  month: "Month",
  today: "Today",
  table: "Tasks",
  start: "Planned Start",
  finish: "Planned Finish",
  emptyPlan: "There are no issues to display in this project.",
  taskCount: (count) =>
    `${count.toLocaleString("en")} ${count === 1 ? "task" : "tasks"}`,
  setup: "Set up plan",
  setupIntro: "Choose the repository that will hold the shared plan settings.",
  setupRepository: "Settings repository (owner/repo)",
  setupPermissions:
    "You need permission to edit the project and write access to Contents in the settings repository. For a classic token, use the project and repo scopes.",
  setupPreview: "Preview changes",
  setupSave: "Approve and save to GitHub",
  setupRetry: "Retry saving",
  setupSaving: "Saving to GitHub…",
  setupBack: "Back to plan",
  setupEdit: "Edit setup",
  setupNewFields: "Fields to add",
  setupCreateDate: (name: string) => `Create ${name}`,
  setupFile: "Settings file to create",
  setupExistingFile: "Settings file to use",
  setupUpdateFile: "Settings file to update",
  setupReadme: "Line to add to the project README",
  setupShared: (repository: string) => `Shared settings · ${repository}`,
  setupSharedScope:
    "These settings apply to everyone who opens this project in GitPlan. They cover the plan’s scheduling direction and start or finish date, the work calendar, the fields used for planned dates, and the repository for new tasks. Table columns and how changes are applied are saved separately for each person.",
  setupSharedFile: "Open the settings file on GitHub",
  setupSuccess: "Plan setup was saved.",
  draftHelp:
    "This project has draft items. On GitHub, choose Convert to issue from the item menu and select a repository to include the item in the plan.",
  draftGuide: "How to convert draft items to issues",
  projectOnGitHub: "Open project on GitHub",
  errorStep: {
    issue: "Could not apply the task change.",
    file: "Could not save the settings file.",
    field: "Could not add the project field.",
    readme: "Could not update the project README.",
  },
  errors: {
    token:
      "Your token is invalid or expired. Check it on GitHub and reconnect with a valid token.",
    permissions:
      "Your token cannot access GitHub data. Check its permissions for the project, its issues, and the settings repository, including any required approval.",
    repository: "Enter the settings repository as owner/repo.",
    projectWrite:
      "Check that you can edit this project and that your token has write access to Projects.",
    repositoryWrite: "You need write access to the settings repository.",
    emptyRepository:
      "The settings repository has no default branch. Create its first commit on GitHub.",
    sameDateField:
      "Choose two distinct fields for the planned dates, separate from the deadline and actual finish.",
    fieldConflict:
      "A field name is duplicated or its type or options do not match. Check the field on GitHub.",
    fieldLimit:
      "Adding the required fields would exceed the project’s field limit.",
    config:
      "Check the settings location in the project README and the contents of the shared settings file.",
    setupChanged:
      "The project or settings file changed after preview. Open the project again and review the changes.",
    creationUncertain:
      "Issue creation could not be confirmed. Retry to check for an existing issue.",
    writeRejected:
      "GitHub rejected the update. Check permissions, branch protection, and recent changes before retrying.",
    rate: "You’ve reached a GitHub API limit. Wait before trying again.",
    network:
      "GitHub could not be reached. Check your internet connection or GitHub’s status and try again.",
  },
  retryAfter: (time) => `Try again after ${time}.`,
};

export const messages = { ja, en };
export type Language = keyof typeof messages;
export type Messages = typeof ja;
