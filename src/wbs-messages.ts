const ja = {
  edit: "WBS を編集",
  done: "編集を終える",
  add: "タスクを追加",
  addTitle: "新しいタスク名",
  rename: "名前を変更",
  title: "タスク名",
  save: "確定",
  cancel: "キャンセル",
  up: "上へ",
  down: "下へ",
  indent: "字下げ",
  outdent: "字上げ",
  remove: "計画から外す",
  removeFamily: (title: string, count: number) =>
    `「${title}」と子タスク ${count} 件を計画から外しますか？`,
  undo: "取り消す",
  redo: "やり直す",
  draft: "未反映",
  instruction:
    "タスクを選んで編集します。Enter で次のタスクを追加、F2 で改名、Tab と Shift+Tab で階層を変更、Alt+↑↓ で並べ替えます。",
  setupRequired: "タスクを追加するには、先に計画を初期設定してください。",
  pending: (count: number) => `未反映の変更 ${count} 件`,
  remaining: (count: number) => `反映中 · 残り ${count} 件`,
  noChanges: "未反映の変更はありません。",
  review: "反映内容を確認",
  retry: "反映を再試行",
  apply: "了承して GitHub に反映",
  preview: "GitHub に反映する変更",
  addChange: (title: string, repository: string, parent: string) =>
    `追加「${title}」 · ${repository} · ${parent}`,
  removeChange: (title: string) => `計画から外す「${title}」`,
  renameChange: (from: string, to: string) =>
    `名前を変更「${from}」 → 「${to}」`,
  parentChange: (title: string, parent: string) =>
    `親を変更「${title}」 → ${parent}`,
  orderChange: (parent: string, order: string) =>
    `${parent}の順序を変更 · ${order}`,
  conflicts: "GitHub と競合する変更",
  keepLocal: "この画面の値を残す",
  keepRemote: "GitHub の値を残す",
  conflict: {
    title: "名前",
    parent: "親",
    presence: "計画への追加・削除",
    order: "順序",
    schedule: "日程",
    automaticDates: "自動タスクの日付",
  },
  root: "最上位",
  absent: "計画に含まれない",
  storage:
    "下書きを保存できません。ブラウザのサイトデータ設定を確認してください。",
  locked:
    "別のタブでこの計画を開いています。編集するには、そのタブを閉じてから開き直してください。",
  cycle: "親子関係が循環しています。タスクの階層を修正してください。",
  sync: "GitHub の更新を読み込めませんでした。",
  writePermissions:
    "タスクを反映するには Projects と対象リポジトリの Issues に書き込み権限が必要です。classic トークンでは project と repo を使います。",
};

const en: typeof ja = {
  edit: "Edit WBS",
  done: "Finish editing",
  add: "Add task",
  addTitle: "New task name",
  rename: "Rename",
  title: "Task name",
  save: "Done",
  cancel: "Cancel",
  up: "Move up",
  down: "Move down",
  indent: "Indent",
  outdent: "Outdent",
  remove: "Remove from project",
  removeFamily: (title, count) =>
    `Remove “${title}” and ${count} child tasks from the project?`,
  undo: "Undo",
  redo: "Redo",
  draft: "Pending",
  instruction:
    "Select a task to edit. Enter adds a task, F2 renames, Tab and Shift+Tab change its level, and Alt+↑↓ reorders.",
  setupRequired: "Set up the plan before adding tasks.",
  pending: (count) => `${count} pending changes`,
  remaining: (count) => `Applying · ${count} remaining`,
  noChanges: "No pending changes.",
  review: "Review changes",
  retry: "Retry applying changes",
  apply: "Apply to GitHub",
  preview: "Changes to apply to GitHub",
  addChange: (title, repository, parent) =>
    `Add “${title}” · ${repository} · ${parent}`,
  removeChange: (title) => `Remove “${title}” from project`,
  renameChange: (from, to) => `Rename “${from}” to “${to}”`,
  parentChange: (title, parent) => `Move “${title}” under ${parent}`,
  orderChange: (parent, order) => `Reorder ${parent} · ${order}`,
  conflicts: "Changes that conflict with GitHub",
  keepLocal: "Keep this browser’s value",
  keepRemote: "Keep GitHub’s value",
  conflict: {
    title: "Name",
    parent: "Parent",
    presence: "Project membership",
    order: "Order",
    schedule: "Schedule",
    automaticDates: "Automatic task dates",
  },
  root: "Top level",
  absent: "Outside the project",
  storage: "Could not save the draft. Check the browser’s site data settings.",
  locked:
    "This plan is open in another tab. Close that tab and reopen the plan to edit here.",
  cycle:
    "The task hierarchy contains a cycle. Correct the affected task levels before applying.",
  sync: "Could not load updates from GitHub.",
  writePermissions:
    "Applying changes requires write access to Projects and Issues in the affected repositories. For classic tokens, use the project and repo scopes.",
};

export const wbsMessages = { ja, en };
