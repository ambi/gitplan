import { useEffect, useMemo, useRef, useState } from "react";
import { loadDraft, saveDraft } from "./draft-storage";
import { GitHubError } from "./github";
import {
  hasScheduleFields,
  type Plan,
  type PlanSettings,
  type PlanStore,
} from "./plan";
import { calculateSchedule, keepsStoredDates, taskMode } from "./schedule";
import { scheduleValues } from "./schedule-fields";
import {
  changeDraft,
  type Conflict,
  type Draft,
  type Edit,
  editTasks,
  newDraft,
  refreshDraft,
  resolveAutomaticDates,
  resolveConflict,
  undoDraft,
} from "./wbs";
import {
  changesBetween,
  cyclicTasks,
  identifyTask,
  nextTaskWrite,
  reconcileWrittenDraft,
  writtenTasks,
} from "./wbs-apply";

type Problem = "storage" | "locked" | "cycle" | GitHubError;

class DraftStorageFailure extends Error {}

function failure(error: unknown): Problem {
  if (error instanceof DraftStorageFailure) return "storage";
  return error instanceof GitHubError ? error : new GitHubError("network");
}

const snapshot = (plan: Plan) => [...plan.tasks.values()];
const mergeRemoteDraft = (draft: Draft, tasks: ReturnType<typeof snapshot>) =>
  refreshDraft(reconcileWrittenDraft(draft, tasks), tasks);
const makeKey = (plan: Plan) =>
  plan.viewerId ? JSON.stringify([plan.viewerId, plan.project.id]) : undefined;
function taskMap(tasks: Draft["tasks"]) {
  return new Map(tasks.map((task) => [task.id, task]));
}

function plannedTasks(draft: Draft, plan: Plan) {
  const config = plan.settings?.config;
  const fields = plan.scheduleFields;
  const result =
    config?.anchor.date && hasScheduleFields(fields)
      ? calculateSchedule(taskMap(draft.tasks), config.calendar, config.anchor)
      : undefined;
  const parents = new Set(draft.tasks.map(({ parent }) => parent));
  return draft.tasks.map((source) => {
    const task =
      !source.status && source.actualFinish && fields?.actualFinish
        ? { ...source, actualFinish: undefined }
        : source;
    const dates = result?.dates.get(task.id);
    if (!dates || (keepsStoredDates(task) && !parents.has(task.id)))
      return task;
    return {
      ...task,
      mode:
        task.mode ??
        (config?.anchor.direction === "from-finish" && !task.number
          ? "alap"
          : taskMode(task)),
      start: dates.start,
      finish: task.status === "completed" ? task.finish : dates.finish,
      duration: parents.has(task.id) ? task.duration : (task.duration ?? 1),
    };
  });
}

const desiredChanges = (draft: Draft, plan: Plan) =>
  changesBetween(draft.base, plannedTasks(draft, plan));
const approvalKey = (draft: Draft, plan: Plan) =>
  JSON.stringify(
    desiredChanges(draft, plan).map((change) =>
      change.kind === "order"
        ? [change.kind, change.parent?.id, change.tasks.map(({ id }) => id)]
        : [
            change.kind,
            change.task.id,
            change.task.title,
            change.task.parent,
            change.previous?.title,
            change.previous?.parent,
            change.kind === "schedule" || change.kind === "add"
              ? scheduleValues(change.task)
              : undefined,
          ],
    ),
  );

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const handle = window.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    function abort() {
      window.clearTimeout(handle);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
}

// GitHub may count writes from other clients as well. The API response takes
// precedence over this account-wide limit for writes from the open app.
const writeTimes = new Map<string, number[]>();
async function waitForWrite(account: string, signal: AbortSignal) {
  let writes = writeTimes.get(account);
  if (!writes) {
    writes = [];
    writeTimes.set(account, writes);
  }
  while (true) {
    const now = Date.now();
    while (writes[0] !== undefined && writes[0] <= now - 3_600_000)
      writes.shift();
    if (writes.length >= 500) {
      throw new GitHubError("rate", writes[0] + 3_600_000);
    }
    const earliest = (writes.at(-1) ?? 0) + 1000;
    if (earliest <= now) {
      writes.push(now);
      return;
    }
    await delay(earliest - now, signal);
  }
}

export function useWbs(opened: Plan, store: PlanStore) {
  const key = makeKey(opened);
  const [plan, setPlan] = useState(opened);
  const [draft, setDraft] = useState(() => newDraft(snapshot(opened)));
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<Problem>();
  const [syncProblem, setSyncProblem] = useState<Problem>();
  const [review, setReview] = useState<string>();
  const [applying, setApplying] = useState(false);
  const [rejectedCycle, setRejectedCycle] = useState<string[]>();
  const [rateUntil, setRateUntil] = useState(0);
  const [clock, setClock] = useState(Date.now);
  const latest = useRef(draft);
  const refresh = useRef<Promise<void> | undefined>(undefined);
  const lifetime = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const writeTail = useRef(Promise.resolve());
  const retryAt = useRef(0);

  function commit(next: Draft) {
    latest.current = next;
    setDraft(next);
    if (!key) return Promise.resolve();
    const saved = writeTail.current
      .catch(() => {})
      .then(() => saveDraft(key, next))
      .catch((error: unknown) => {
        if (!lifetime.current?.signal.aborted) setProblem("storage");
        throw new DraftStorageFailure("Could not write the WBS draft", {
          cause: error,
        });
      });
    writeTail.current = saved;
    void saved.catch(() => {});
    return saved;
  }

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const { signal } = controller;
    async function restore(draftKey: string) {
      try {
        const saved = await loadDraft(draftKey);
        if (signal.aborted) return;
        if (saved) {
          const current = snapshot(opened);
          const merged = refreshDraft(
            reconcileWrittenDraft(saved, current),
            current,
          );
          latest.current = merged;
          setDraft(merged);
        }
        setReady(true);
      } catch {
        if (!signal.aborted) setProblem("storage");
      }
    }

    if (key) {
      if (navigator.locks) {
        void navigator.locks
          .request(
            `gitplan:wbs:${key}`,
            { ifAvailable: true },
            async (lock) => {
              if (signal.aborted) return;
              if (!lock) {
                setProblem("locked");
                return;
              }
              await restore(key);
              if (!signal.aborted) {
                await new Promise<void>((resolve) =>
                  signal.addEventListener("abort", () => resolve(), {
                    once: true,
                  }),
                );
              }
              await writeTail.current.catch(() => {});
            },
          )
          .catch(() => {
            if (!signal.aborted) setProblem("storage");
          });
      } else {
        void restore(key);
      }
    }
    return () => controller.abort();
  }, [key, opened]);

  useEffect(() => {
    if (!rateUntil) return;
    const updateClock = () => setClock(Date.now());
    updateClock();
    const timer = window.setTimeout(
      updateClock,
      Math.max(0, rateUntil - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [rateUntil]);

  function recordRate(error: unknown) {
    if (error instanceof GitHubError && error.kind === "rate") {
      const retry = error.retryAt ?? Date.now() + 60_000;
      retryAt.current = retry;
      setRateUntil(retry);
    }
  }

  useEffect(() => {
    function update() {
      const signal = lifetime.current?.signal;
      if (
        !signal ||
        signal.aborted ||
        !ready ||
        writing.current ||
        refresh.current ||
        document.hidden ||
        Date.now() < retryAt.current
      )
        return;
      refresh.current = (async () => {
        try {
          const remote = await store.readPlan(opened.project, signal);
          if (signal.aborted) return;
          if (remote.viewerId !== opened.viewerId)
            throw new GitHubError("permissions");
          setPlan(remote);
          await commit(mergeRemoteDraft(latest.current, snapshot(remote)));
          setSyncProblem(undefined);
        } catch (error) {
          if (!signal.aborted) {
            recordRate(error);
            setSyncProblem(failure(error));
          }
        } finally {
          refresh.current = undefined;
        }
      })();
    }
    const timer = window.setInterval(update, 60_000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  });

  const editable = ready && plan.canInitialize;
  const changes = useMemo(() => desiredChanges(draft, plan), [draft, plan]);

  function edit(action: Edit) {
    if (!editable || writing.current || latest.current.conflicts.length)
      return false;
    const current = latest.current;
    const tasks = editTasks(current.tasks, action);
    const config = plan.settings?.config;
    if (config && tasks !== current.tasks) {
      const previous = calculateSchedule(
        taskMap(current.tasks),
        config.calendar,
      ).cycles;
      const cycle = calculateSchedule(
        taskMap(tasks),
        config.calendar,
      ).cycles.find(
        (path) =>
          !previous.some(
            (known) =>
              known.length === path.length &&
              known.every((id) => path.includes(id)),
          ),
      );
      if (cycle) {
        setRejectedCycle(cycle);
        return false;
      }
    }
    setRejectedCycle(undefined);
    const next = changeDraft(current, tasks);
    if (next === current) return true;
    setReview(undefined);
    void commit(next);
    return true;
  }

  function undo(redo: boolean) {
    if (!editable || writing.current || latest.current.conflicts.length) return;
    setReview(undefined);
    void commit(undoDraft(latest.current, redo));
  }

  function choose(conflict: Conflict, keepLocal: boolean) {
    if (!editable || writing.current) return;
    setReview(undefined);
    void commit(resolveConflict(latest.current, conflict, keepLocal));
  }

  function chooseAutomaticDates(
    conflict: Conflict,
    choice: "fixed" | "manual" | "recalculate",
  ) {
    if (!editable || writing.current) return;
    setReview(undefined);
    void commit(resolveAutomaticDates(latest.current, conflict, choice));
  }

  async function saveCalendar(
    calendar: PlanSettings["calendar"],
    anchor: PlanSettings["anchor"],
    reviewed: Plan,
  ) {
    const signal = lifetime.current?.signal;
    const account = opened.viewerId;
    if (!signal || !account || signal.aborted || !editable || writing.current)
      return false;
    writing.current = true;
    setApplying(true);
    setProblem(undefined);
    try {
      await refresh.current;
      await waitForWrite(account, signal);
      const settings = await store.writeCalendar(
        reviewed,
        calendar,
        anchor,
        signal,
      );
      signal.throwIfAborted();
      setPlan((current) => ({ ...current, settings }));
      setReview(undefined);
      return true;
    } catch (error) {
      if (!signal.aborted) {
        recordRate(error);
        setProblem(failure(error));
      }
      return false;
    } finally {
      writing.current = false;
      if (!signal.aborted) setApplying(false);
    }
  }

  async function apply() {
    const signal = lifetime.current?.signal;
    const account = opened.viewerId;
    if (
      !editable ||
      !account ||
      !signal ||
      signal.aborted ||
      writing.current ||
      !review ||
      Date.now() < retryAt.current
    )
      return;
    writing.current = true;
    setApplying(true);
    setProblem(undefined);
    try {
      await refresh.current;
      const remote = await store.readPlan(opened.project, signal);
      signal.throwIfAborted();
      if (remote.viewerId !== account || !remote.canInitialize)
        throw new GitHubError("projectWrite");
      setPlan(remote);
      setSyncProblem(undefined);
      await commit(mergeRemoteDraft(latest.current, snapshot(remote)));
      if (latest.current.conflicts.length) {
        setReview(undefined);
        return;
      }
      const refreshedApproval = approvalKey(latest.current, remote);
      if (review !== refreshedApproval) {
        setReview(
          desiredChanges(latest.current, remote).length
            ? refreshedApproval
            : undefined,
        );
        return;
      }
      if (cyclicTasks(latest.current.tasks)) {
        setProblem("cycle");
        return;
      }

      setReview(undefined);
      const approved = latest.current;
      await commit({ ...approved, tasks: plannedTasks(approved, remote) });
      for (const task of latest.current.tasks) {
        if (task.number > 0) continue;
        const draft = latest.current;
        const pending = Object.hasOwn(draft.creations, task.id);
        if (pending) {
          const issue = await store.findCreatedIssue(task, signal);
          signal.throwIfAborted();
          if (!issue) throw new GitHubError("creationUncertain");
          await commit(identifyTask(latest.current, task.id, issue));
          continue;
        }
        await waitForWrite(account, signal);
        await commit({
          ...draft,
          creations: {
            ...draft.creations,
            [task.id]: { repository: task.repository },
          },
        });
        signal.throwIfAborted();
        let issue: Awaited<ReturnType<PlanStore["createIssue"]>>;
        try {
          issue = await store.createIssue(task, signal);
        } catch (error) {
          if (
            !(
              error instanceof GitHubError && error.kind === "creationUncertain"
            ) &&
            !signal.aborted
          ) {
            const creations = { ...latest.current.creations };
            delete creations[task.id];
            await commit({ ...latest.current, creations });
          }
          throw error;
        }
        signal.throwIfAborted();
        await commit(identifyTask(latest.current, task.id, issue));
      }

      while (true) {
        signal.throwIfAborted();
        const current = latest.current;
        const step = nextTaskWrite(
          remote.project.id,
          current.base,
          current.tasks,
          remote.settings ? remote.scheduleFields : undefined,
        );
        if (!step) break;
        await waitForWrite(account, signal);
        await commit({ ...current, pendingWrite: step });
        signal.throwIfAborted();
        const added = await store.writeTask(step.write, signal);
        signal.throwIfAborted();
        const base = writtenTasks(current.base, step, added);
        const saved = base.find(({ id }) => id === step.task.id);
        const tasks =
          step.write.kind === "scheduleField" && saved
            ? current.tasks.map((task) =>
                task.id === saved.id
                  ? {
                      ...task,
                      dependencyText: saved.dependencyText,
                      constraintText: saved.constraintText,
                    }
                  : task,
              )
            : current.tasks;
        await commit({
          ...current,
          tasks,
          pendingWrite: undefined,
          base,
        });
      }

      const complete = latest.current;
      await commit({ ...complete, tasks: complete.base, past: [], future: [] });
    } catch (error) {
      if (!signal.aborted) {
        recordRate(error);
        setProblem(failure(error));
      }
    } finally {
      writing.current = false;
      if (!signal.aborted) setApplying(false);
    }
  }

  const visiblePlan = useMemo(
    () => ({
      ...plan,
      tasks: new Map(draft.tasks.map((task) => [task.id, task])),
    }),
    [plan, draft.tasks],
  );
  return {
    plan: visiblePlan,
    draft,
    editable,
    applying,
    changes,
    problem,
    syncProblem,
    reviewing: review !== undefined,
    rateBlocked: clock < rateUntil,
    rateUntil,
    review: () => setReview(approvalKey(latest.current, plan)),
    closeReview: () => setReview(undefined),
    apply,
    edit,
    undo,
    choose,
    chooseAutomaticDates,
    saveCalendar,
    rejectedCycle,
  };
}
