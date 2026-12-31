import type { ReactNode } from "react";
import type { DragBlock, DragReason, LinkBlock } from "./gantt-drag";
import type { Language } from "./messages";

type Messages = {
  moveHandle: string;
  resizeHandle: string;
  linkHandle: string;
  dates: (start: string, finish: string) => string;
  duration: (days: number) => string;
  others: (count: number) => string;
  outOfRange: string;
  chooseTarget: string;
  link: (from: string, to: string) => string;
  escape: string;
  weeklyOff: string;
  holiday: string;
  reason: Record<DragReason, string>;
  block: Record<DragBlock, string>;
  linkBlock: Record<LinkBlock, string>;
};

export const ganttMessages: Record<Language, Messages> = {
  ja: {
    moveHandle: "ドラッグで移動",
    resizeHandle: "ドラッグで期間を変更",
    linkHandle:
      "ドラッグで後続タスクにつなぐ（このタスクが終わったら、つないだタスクを開始）",
    dates: (start, finish) => `開始 ${start}、終了 ${finish}`,
    duration: (days) => `期間 ${days} 稼働日`,
    others: (count) => `ほかに ${count} 件の日程も動きます。`,
    outOfRange: "日付の範囲を超えるため、ここには置けません。",
    chooseTarget: "後続にするタスクのバーにドロップします。",
    link: (from, to) => `「${from}」が終わったら「${to}」を開始`,
    escape: "Esc でキャンセル",
    weeklyOff: "休みの曜日",
    holiday: "休日",
    reason: {
      holiday: "休日を避けて、稼働日に合わせます。",
      minimum: "期間は 1 稼働日より短くできません。",
      dependency: "先行タスクとの依存を守るため、希望の日より後になります。",
      planStart: "プランの開始日より前には置けません。",
      constraint: "タスクの日付の制約があるため、希望の日に置けません。",
      latest:
        "「できるだけ遅く」配置するタスクのため、希望の日より後になります。",
      finishDriven:
        "終了日側の条件（依存、日付の制約、終了日からの逆算）に合わせて、開始日も動きます。",
      manualHoliday: "休日を含みますが、手動のタスクは指定した日に置きます。",
      conflict:
        "先行タスクとの依存に合いません。手動のタスクは指定した日に置きます。",
      noAnchor:
        "プランの開始日か終了日が未設定のため、自動タスクの日程は動きません。",
    },
    block: {
      summary:
        "子タスクから日程を集計しているため動かせません。子タスクを動かしてください。",
      closed: "完了または中止したタスクは動かせません。",
      started: "進捗が 1% 以上のタスクは動かせません。",
      fixed:
        "日付を固定しているため動かせません。タスクの詳細で固定を外してください。",
      unreadable:
        "GitHub に保存された依存を読み取れないため動かせません。GitHub で値を確認してください。",
    },
    linkBlock: {
      self: "同じタスクにはつなげません。",
      linked: "すでに先行タスクに設定しています。",
      unreadable:
        "GitHub に保存された依存を読み取れないため、このタスクにはつなげません。",
      cycle: "依存が循環するため、つなげません。",
      limit: "先行タスクの上限に達しているため、つなげません。",
    },
  },
  en: {
    moveHandle: "Drag to move",
    resizeHandle: "Drag to change the duration",
    linkHandle: "Drag to a successor (it starts after this task finishes)",
    dates: (start, finish) => `Start ${start}, finish ${finish}`,
    duration: (days) => `Duration: ${days} workdays`,
    others: (count) => `Other tasks that also move: ${count}`,
    outOfRange: "This is outside the supported date range.",
    chooseTarget: "Drop on the bar of the task that should follow.",
    link: (from, to) => `Start “${to}” after “${from}” finishes`,
    escape: "Esc to cancel",
    weeklyOff: "Weekly day off",
    holiday: "Holiday",
    reason: {
      holiday: "Adjusted to a working day.",
      minimum: "A task lasts at least one workday.",
      dependency: "Placed later to respect its predecessors.",
      planStart: "A task cannot start before the plan does.",
      constraint: "A date constraint on this task prevents that date.",
      latest: "Placed later because it is scheduled as late as possible.",
      finishDriven:
        "The start also moves because a dependency, a constraint, or the plan finish sets when this task ends.",
      manualHoliday:
        "This includes a day off. Manual tasks stay on the dates you choose.",
      conflict:
        "This conflicts with a predecessor. Manual tasks stay on the dates you choose.",
      noAnchor:
        "Automatic tasks do not move until the plan has a start or finish date.",
    },
    block: {
      summary: "These dates come from its subtasks. Move the subtasks instead.",
      closed: "Completed and cancelled tasks cannot be moved.",
      started: "Tasks with progress of 1% or more cannot be moved.",
      fixed:
        "This task has a fixed date. Remove it in the task details to move the bar.",
      unreadable:
        "The dependencies saved in GitHub cannot be read. Check the value in GitHub.",
    },
    linkBlock: {
      self: "A task cannot follow itself.",
      linked: "This dependency already exists.",
      unreadable:
        "The dependencies saved in GitHub for this task cannot be read.",
      cycle: "This would create a circular dependency.",
      limit: "This task has reached the predecessor limit.",
    },
  },
};

export function GanttTip({
  at,
  title,
  blocked,
  children,
}: {
  at: { x: number; y: number };
  title: string;
  blocked: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={blocked ? "gantt-tip blocked-tip" : "gantt-tip"}
      style={{
        left: `max(8px, min(${at.x + 16}px, 100vw - 21rem))`,
        // Successors are usually below, so cover them only near the top edge.
        ...(at.y > 220
          ? { bottom: window.innerHeight - at.y + 16 }
          : { top: at.y + 20 }),
      }}
    >
      <strong>{title}</strong>
      {children}
    </div>
  );
}
