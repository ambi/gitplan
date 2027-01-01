import { useEffect, useMemo, useRef, useState } from "react";
import type { Baseline } from "./baseline";
import {
  loadDraft,
  planStorageKey,
  saveDraft,
  savePlanCache,
} from "./draft-storage";
import { GitHubError } from "./github";
import {
  committedPlanKey,
  type Delays,
  scheduleWithLeveling,
} from "./leveling";
import {
  hasScheduleFields,
  type Plan,
  type PlanSettings,
  type PlanStore,
  type ResourceSetup,
  type Task,
} from "./plan";
import { decodeAssignments, type ResourceSettings } from "./resources";
import { effortDuration, withEffortDurations } from "./resource-schedule";
import {
  calculateSchedule,
  hasStarted,
  keepsStoredDates,
  taskMode,
} from "./schedule";
import { sameValue, scheduleValues } from "./schedule-fields";
import type { Scale } from "./timeline";
import {
  type ApplyMode,
  changeDraft,
  discardDraft,
  type ColumnLayout,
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
  plan.viewerId ? planStorageKey(plan.viewerId, plan.project.id) : undefined;
function taskMap(tasks: Draft["tasks"]) {
  return new Map(tasks.map((task) => [task.id, task]));
}

function plannedTasks(draft: Draft, plan: Plan) {
  const config = plan.settings?.config;
  const fields = plan.scheduleFields;
  const tasks = taskMap(draft.tasks);
  const prepared = withEffortDurations(tasks, plan.resources);
  const delays = draft.pendingLeveling?.after ?? plan.leveling?.delays;
  const result =
    config?.anchor.date && hasScheduleFields(fields)
      ? scheduleWithLeveling(tasks, config, plan.resources, delays)
      : undefined;
  const parents = new Set(draft.tasks.map(({ parent }) => parent));
  return draft.tasks.map((source) => {
    const calculated = prepared.get(source.id) ?? source;
    if (source.effortMinutes !== undefined && calculated.mode === "manual")
      return source;
    const input =
      calculated === source
        ? source
        : { ...source, duration: calculated.duration };
    const task =
      !input.status && input.actualFinish && fields?.actualFinish
        ? { ...input, actualFinish: undefined }
        : input;
    const dates = result?.dates.get(task.id);
    if (!dates || (keepsStoredDates(task) && !parents.has(task.id)))
      return task;
    if (delays && hasStarted(task) && !parents.has(task.id)) return task;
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
  JSON.stringify([
    draft.pendingLeveling,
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
  ]);

// Hold changes to shared ordering, hierarchy, and dependencies until all
// conflicts are resolved. Independent field changes can still be written.
function independentTasks(draft: Draft): Draft["tasks"] {
  const held = new Set(draft.conflicts.map(({ id }) => id));
  const edited = taskMap(draft.tasks);
  return draft.base.map((task) => {
    const local = edited.get(task.id);
    if (!local || held.has(task.id)) return task;
    return {
      ...local,
      parent: task.parent,
      blockedBy: task.blockedBy,
      dependencyDetails: task.dependencyDetails,
      dependencyText: task.dependencyText,
    };
  });
}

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
const localDraftLocks = new Map<string, Promise<void>>();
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
  const [autoAt, setAutoAt] = useState<number>();
  const [review, setReview] = useState<string>();
  const [reviewChanged, setReviewChanged] = useState(false);
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [applyFailed, setApplyFailed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [rejectedCycle, setRejectedCycle] = useState<string[]>();
  const [effortSwitch, setEffortSwitch] = useState<{
    draft: Draft;
    tasks: Task[];
    ids: string[];
  }>();
  const [rateUntil, setRateUntil] = useState(0);
  const [clock, setClock] = useState(Date.now);
  // Temporary task IDs replaced by issue IDs while this view is open.
  const [issueIds, setIssueIds] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const latest = useRef(draft);
  const refresh = useRef<Promise<void> | undefined>(undefined);
  const lifetime = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const writeTail = useRef(Promise.resolve());
  const retryAt = useRef(0);

  function commitIssue(id: string, issue: Parameters<typeof identifyTask>[2]) {
    setIssueIds((known) => new Map(known).set(id, issue.id));
    return commit(identifyTask(latest.current, id, issue));
  }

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
          if (
            merged.applyMode === "automatic" &&
            changesBetween(merged.base, merged.tasks).length
          ) {
            setAutoAt(Date.now() + 2000);
          }
        }
        setReady(true);
      } catch {
        if (!signal.aborted) setProblem("storage");
      }
    }

    async function restoreWithLock(draftKey: string) {
      // A plan can reopen in this tab before its previous view finishes saving.
      const previous = localDraftLocks.get(draftKey);
      const restored = (async () => {
        await previous?.catch(() => {});
        if (signal.aborted) return;
        await navigator.locks.request(
          `gitplan:wbs:${draftKey}`,
          { ifAvailable: true },
          async (lock) => {
            if (signal.aborted) return;
            if (!lock) {
              setProblem("locked");
              return;
            }
            await restore(draftKey);
            if (!signal.aborted) {
              await new Promise<void>((resolve) =>
                signal.addEventListener("abort", () => resolve(), {
                  once: true,
                }),
              );
            }
            await writeTail.current.catch(() => {});
          },
        );
      })();
      localDraftLocks.set(draftKey, restored);
      try {
        await restored;
      } catch {
        if (!signal.aborted) setProblem("storage");
      } finally {
        if (localDraftLocks.get(draftKey) === restored) {
          localDraftLocks.delete(draftKey);
        }
      }
    }

    if (key) {
      if (navigator.locks) {
        void restoreWithLock(key);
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
        void savePlanCache(remote).catch(() => {});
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

  useEffect(() => {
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
  const changeCount = changes.length + Number(Boolean(draft.pendingLeveling));
  const applyMode = draft.applyMode ?? "manual";
  const reviewing =
    review !== undefined && changeCount > 0 && draft.conflicts.length === 0;
  const discard = useMemo(() => {
    if (!confirmingDiscard) return undefined;
    const discarded = discardDraft(draft);
    const known = new Set(draft.base.map(({ id }) => id));
    return {
      changes: changesBetween(draft.base, draft.tasks),
      leveling: Boolean(draft.pendingLeveling),
      // Issues that stay in GitHub without being added to the Project.
      created: draft.tasks.filter(
        ({ id, number }) => number > 0 && !known.has(id),
      ),
      uncertain: draft.tasks.filter(({ id }) =>
        Object.hasOwn(draft.creations, id),
      ),
      calculated: desiredChanges(discarded, plan).length,
      dateConflicts: discarded.conflicts.length,
    };
  }, [confirmingDiscard, draft, plan]);

  function scheduleApply() {
    if (latest.current.applyMode === "automatic") {
      setAutoAt(Date.now() + 2000);
    }
  }

  function changeApplyMode(mode: ApplyMode) {
    if (!editable || writing.current || mode === latest.current.applyMode)
      return;
    setReview(undefined);
    void commit({ ...latest.current, applyMode: mode });
    if (mode === "manual") setAutoAt(undefined);
    else scheduleApply();
  }

  /** The circular dependency that an edit would add, if any. */
  function newCycle(before: Task[], after: Task[]) {
    const config = plan.settings?.config;
    if (!config || after === before) return undefined;
    const cycles = (tasks: Task[]) =>
      calculateSchedule(taskMap(tasks), config.calendar).cycles;
    const previous = cycles(before);
    return cycles(after).find(
      (path) =>
        !previous.some(
          (known) =>
            known.length === path.length &&
            known.every((id) => path.includes(id)),
        ),
    );
  }

  function edit(action: Edit) {
    if (
      !editable ||
      writing.current ||
      latest.current.conflicts.length ||
      latest.current.pendingLeveling
    )
      return false;
    const current = latest.current;
    const tasks = editTasks(current.tasks, action);
    const cycle = newCycle(current.tasks, tasks);
    setRejectedCycle(cycle);
    if (cycle) return false;
    if (plan.resources) {
      const resources = plan.resources;
      const prev = taskMap(current.tasks);
      const parents = new Set(tasks.map(({ parent }) => parent));
      const priorParents = new Set(current.tasks.map(({ parent }) => parent));
      const ids: string[] = [];
      const next = tasks.map((task) => {
        const before = prev.get(task.id);
        if (
          !before ||
          before.effortMinutes === undefined ||
          task.effortMinutes === undefined
        )
          return task;
        const duration = effortDuration(before, resources);
        if (duration === undefined || priorParents.has(task.id)) return task;
        const durationChanged =
          task.duration !== duration &&
          ((action.kind === "schedule" &&
            action.id === task.id &&
            Object.hasOwn(action.patch, "duration")) ||
            (action.kind === "bulkDuration" &&
              task.duration !== before.duration));
        if (
          !parents.has(task.id) &&
          effortDuration(task, resources) !== undefined &&
          !durationChanged
        )
          return task;
        ids.push(task.id);
        return {
          ...task,
          effortMinutes: undefined,
          duration: durationChanged ? task.duration : duration,
        };
      });
      if (ids.length) {
        setEffortSwitch({ draft: current, tasks: next, ids });
        return true;
      }
    }
    return saveEdits(current, tasks);
  }

  function saveEdits(current: Draft, tasks: Task[]) {
    const next = changeDraft(current, tasks);
    if (next === current) return true;
    setReview(undefined);
    void commit(next);
    scheduleApply();
    return true;
  }

  function finishEffortSwitch(confirmed: boolean) {
    setEffortSwitch(undefined);
    if (
      confirmed &&
      effortSwitch?.draft === latest.current &&
      !writing.current &&
      editable
    )
      saveEdits(effortSwitch.draft, effortSwitch.tasks);
  }

  function undo(redo: boolean) {
    if (!editable || writing.current || latest.current.conflicts.length) return;
    setReview(undefined);
    if (latest.current.pendingLeveling) {
      if (!redo) void commit({ ...latest.current, pendingLeveling: undefined });
      return;
    }
    const next = undoDraft(latest.current, redo);
    if (next === latest.current) return;
    void commit(next);
    scheduleApply();
  }

  function choose(conflict: Conflict, keepLocal: boolean) {
    if (!editable || writing.current) return;
    setReview(undefined);
    void commit(resolveConflict(latest.current, conflict, keepLocal));
    scheduleApply();
  }

  function chooseAutomaticDates(
    conflict: Conflict,
    choice: "fixed" | "manual" | "recalculate",
  ) {
    if (!editable || writing.current) return;
    setReview(undefined);
    void commit(resolveAutomaticDates(latest.current, conflict, choice));
    scheduleApply();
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
    setSavingSettings(true);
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
      if (!signal.aborted) {
        setApplying(false);
        setSavingSettings(false);
      }
    }
  }

  async function saveResources(
    reviewed: Plan,
    change: { preview: ResourceSetup } | { resources: ResourceSettings },
  ) {
    const signal = lifetime.current?.signal;
    const account = opened.viewerId;
    if (!signal || !account || signal.aborted || !editable || writing.current)
      return false;
    writing.current = true;
    setApplying(true);
    setSavingSettings(true);
    setProblem(undefined);
    try {
      await refresh.current;
      await waitForWrite(account, signal);
      if ("preview" in change) {
        const remote = await store.enableResources(
          reviewed,
          change.preview,
          signal,
        );
        signal.throwIfAborted();
        if (remote.viewerId !== account) throw new GitHubError("permissions");
        setPlan(remote);
        await commit(mergeRemoteDraft(latest.current, snapshot(remote)));
      } else {
        const resources = await store.writeResources(
          reviewed,
          change.resources,
          signal,
        );
        signal.throwIfAborted();
        setPlan((current) => ({ ...current, resources }));
      }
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
      if (!signal.aborted) {
        setApplying(false);
        setSavingSettings(false);
      }
    }
  }

  function queueLeveling(after: Delays, key: string) {
    if (
      !editable ||
      writing.current ||
      latest.current.conflicts.length ||
      changesBetween(latest.current.base, latest.current.tasks).length
    )
      return false;
    const before = plan.leveling?.delays ?? {};
    setAutoAt(undefined);
    setReview(undefined);
    setProblem(undefined);
    void commit({
      ...latest.current,
      pendingLeveling: sameValue(before, after)
        ? undefined
        : { before, after, key },
    });
    return true;
  }

  async function saveBaseline(preview: Baseline, key: string) {
    const signal = lifetime.current?.signal;
    const account = opened.viewerId;
    if (
      !editable ||
      !signal ||
      !account ||
      signal.aborted ||
      writing.current ||
      latest.current.pendingLeveling ||
      latest.current.pendingWrite ||
      desiredChanges(latest.current, plan).length ||
      latest.current.conflicts.length
    )
      return undefined;
    writing.current = true;
    setApplying(true);
    setProblem(undefined);
    try {
      await refresh.current;
      await waitForWrite(account, signal);
      return await store.writeBaseline(plan, preview, key, signal);
    } catch (error) {
      if (!signal.aborted) {
        recordRate(error);
        setProblem(failure(error));
      }
      return undefined;
    } finally {
      writing.current = false;
      if (!signal.aborted) setApplying(false);
    }
  }

  async function discardChanges() {
    const signal = lifetime.current?.signal;
    if (!editable || !signal || signal.aborted || writing.current) return;
    writing.current = true;
    setApplying(true);
    try {
      await refresh.current;
      if (latest.current.pendingWrite) {
        // The last write may have succeeded without a response. Without this
        // check, its result would later look like someone else's change.
        const remote = await store.readPlan(opened.project, signal);
        signal.throwIfAborted();
        if (remote.viewerId !== opened.viewerId)
          throw new GitHubError("permissions");
        setPlan(remote);
        await commit(mergeRemoteDraft(latest.current, snapshot(remote)));
      }
      const previous = latest.current;
      try {
        await commit(discardDraft(previous));
      } catch (error) {
        latest.current = previous;
        setDraft(previous);
        throw error;
      }
      setAutoAt(undefined);
      setReview(undefined);
      setConfirmingDiscard(false);
      setApplyFailed(false);
      setRejectedCycle(undefined);
      if (Date.now() >= retryAt.current) setProblem(undefined);
    } catch (error) {
      if (!signal.aborted) {
        recordRate(error);
        setProblem(failure(error));
      }
    } finally {
      writing.current = false;
      if (!signal.aborted) setApplying(false);
    }
    update();
  }

  async function apply(automatic = false) {
    const signal = lifetime.current?.signal;
    const account = opened.viewerId;
    if (
      !editable ||
      !account ||
      !signal ||
      signal.aborted ||
      writing.current ||
      (automatic ? latest.current.applyMode !== "automatic" : !review) ||
      Date.now() < retryAt.current
    )
      return;
    writing.current = true;
    setApplying(true);
    setProblem(undefined);
    setApplyFailed(false);
    setReviewChanged(false);
    try {
      await refresh.current;
      await commit(latest.current);
      const remote = await store.readPlan(opened.project, signal);
      signal.throwIfAborted();
      if (remote.viewerId !== account || !remote.canInitialize)
        throw new GitHubError("projectWrite");
      setPlan(remote);
      setSyncProblem(undefined);
      await commit(mergeRemoteDraft(latest.current, snapshot(remote)));
      const pendingLeveling = latest.current.pendingLeveling;
      if (
        pendingLeveling &&
        (!remote.resources ||
          (!sameValue(remote.leveling?.delays ?? {}, pendingLeveling.before) &&
            !sameValue(remote.leveling?.delays ?? {}, pendingLeveling.after)) ||
          (await committedPlanKey(remote)) !== pendingLeveling.key)
      ) {
        setReview(undefined);
        throw new GitHubError("levelingChanged");
      }
      if (remote.resources) {
        const settings = remote.resources;
        const before = taskMap(latest.current.base);
        const parents = new Set(
          latest.current.tasks.map(({ parent }) => parent),
        );
        const invalid = latest.current.tasks.some((task) => {
          const previousTask = before.get(task.id);
          const previous = previousTask?.resourceAssignments;
          if (
            task.effortMinutes !== undefined &&
            task.effortMinutes !== previousTask?.effortMinutes &&
            (parents.has(task.id) ||
              effortDuration(task, settings) === undefined)
          )
            return true;
          if (
            task.resourceAssignments === previous ||
            !task.resourceAssignments
          )
            return false;
          const next = decodeAssignments(task.resourceAssignments, settings);
          const assigned = decodeAssignments(previous ?? "", settings) ?? [];
          return (
            !next ||
            parents.has(task.id) ||
            task.duration === 0 ||
            next.some(
              ({ resourceId }) =>
                settings.resources.some(
                  ({ id, disabled }) => id === resourceId && disabled,
                ) && !assigned.some(({ resourceId: id }) => id === resourceId),
            )
          );
        });
        if (invalid) throw new GitHubError("resourceSettings");
      }
      if (!automatic && latest.current.conflicts.length) {
        setReview(undefined);
        return;
      }
      if (!automatic && review !== approvalKey(latest.current, remote)) {
        setReview(
          pendingLeveling || desiredChanges(latest.current, remote).length
            ? approvalKey(latest.current, remote)
            : undefined,
        );
        setReviewChanged(true);
        return;
      }
      if (cyclicTasks(latest.current.tasks)) {
        setProblem("cycle");
        setApplyFailed(true);
        return;
      }

      setReview(undefined);
      let target = remote;
      if (pendingLeveling) {
        await waitForWrite(account, signal);
        const leveling = await store.writeLeveling(
          remote,
          pendingLeveling.after,
          signal,
        );
        signal.throwIfAborted();
        target = { ...remote, leveling };
        setPlan(target);
        await commit({ ...latest.current, pendingLeveling: undefined });
      }
      const approved = latest.current;
      const hasConflicts = approved.conflicts.length > 0;
      if (!hasConflicts) {
        await commit({ ...approved, tasks: plannedTasks(approved, target) });
      }
      for (const task of hasConflicts ? [] : latest.current.tasks) {
        if (task.number > 0) continue;
        const draft = latest.current;
        const pending = Object.hasOwn(draft.creations, task.id);
        if (pending) {
          const issue = await store.findCreatedIssue(task, signal);
          signal.throwIfAborted();
          if (!issue) throw new GitHubError("creationUncertain");
          await commitIssue(task.id, issue);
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
        await commitIssue(task.id, issue);
      }

      while (true) {
        signal.throwIfAborted();
        const current = latest.current;
        const step = nextTaskWrite(
          remote.project.id,
          current.base,
          hasConflicts ? independentTasks(current) : current.tasks,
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
        const field =
          step.write.kind === "scheduleField" ? step.write.key : undefined;
        const tasks =
          saved && (field === "dependencyText" || field === "constraintText")
            ? current.tasks.map((task) =>
                task.id === saved.id
                  ? { ...task, [field]: saved[field] }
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
      if (!hasConflicts) {
        await commit({
          ...complete,
          tasks: complete.base,
          past: complete.applyMode === "automatic" ? complete.past : [],
          future: complete.applyMode === "automatic" ? complete.future : [],
        });
      }
    } catch (error) {
      if (!signal.aborted) {
        recordRate(error);
        setProblem(failure(error));
        setApplyFailed(true);
      }
    } finally {
      writing.current = false;
      if (!signal.aborted) setApplying(false);
    }
  }

  useEffect(() => {
    if (
      autoAt === undefined ||
      applyMode !== "automatic" ||
      draft.pendingLeveling ||
      !editable ||
      applying ||
      reviewing ||
      confirmingDiscard ||
      effortSwitch ||
      clock < rateUntil
    )
      return;
    const timer = window.setTimeout(
      () => {
        setAutoAt(undefined);
        if (changes.length) void apply(true);
      },
      Math.max(0, autoAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  });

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
    issueIds,
    editable,
    applying,
    savingSettings,
    changes,
    changeCount,
    cleanTasks:
      !draft.pendingWrite &&
      !draft.conflicts.length &&
      !changesBetween(draft.base, draft.tasks).length,
    problem,
    syncProblem,
    reviewing,
    reviewChanged,
    applyFailed,
    waiting: applyMode === "automatic" && autoAt !== undefined,
    discard,
    confirmDiscard: setConfirmingDiscard,
    discardChanges,
    rateBlocked: clock < rateUntil,
    rateUntil,
    review: () => {
      setReviewChanged(false);
      setReview(approvalKey(latest.current, plan));
    },
    closeReview: () => setReview(undefined),
    apply: () => apply(),
    applyMode,
    changeApplyMode,
    canSaveLayout: ready && !applying,
    setColumnLayout: (columnLayout?: ColumnLayout) => {
      if (ready && !writing.current) {
        void commit({ ...latest.current, columnLayout });
      }
    },
    setScale: (scale: Scale) => {
      if (ready && !writing.current) void commit({ ...latest.current, scale });
    },
    edit,
    cycleAfter: (action: Edit) =>
      newCycle(draft.tasks, editTasks(draft.tasks, action)),
    undo,
    choose,
    chooseAutomaticDates,
    saveCalendar,
    saveResources,
    queueLeveling,
    saveBaseline,
    cancelLeveling: () => {
      if (!writing.current && latest.current.pendingLeveling) {
        setReview(undefined);
        void commit({ ...latest.current, pendingLeveling: undefined });
      }
    },
    effortSwitch: effortSwitch?.ids,
    finishEffortSwitch,
    rejectedCycle,
    dismissCycle: () => setRejectedCycle(undefined),
  };
}
