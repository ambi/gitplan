import { dayNumber, isoDate } from "./dates";
import type { Dependency, PlanSettings, Task } from "./plan";
import { workCalendar } from "./work-calendar";

const maxDay = (days: number[]) =>
  days.reduce((a, b) => Math.max(a, b), -Infinity);
const minDay = (days: number[]) =>
  days.reduce((a, b) => Math.min(a, b), Infinity);
const date = (day?: string) => (day === undefined ? undefined : dayNumber(day));
const present = (day: number | undefined): day is number =>
  day !== undefined && Number.isFinite(day);

export function taskMode(task: Task) {
  return task.mode ?? (task.start || task.finish ? "manual" : "asap");
}

export const hasStarted = (task: Task) => (task.progress ?? 0) >= 1;

export function keepsStoredDates(task: Task) {
  return (
    taskMode(task) === "manual" ||
    Boolean(task.dependencyText && !task.dependencyDetails)
  );
}

export function taskDependencies(task: Task): Dependency[] {
  const details = new Map(
    task.dependencyDetails?.map((dependency) => [dependency.from, dependency]),
  );
  return task.blockedBy.map(
    (from) => details.get(from) ?? { from, type: "FS", lag: 0 },
  );
}

type Vertex = {
  id: string;
  edges: {
    to: Vertex;
    offset: number;
    collect: boolean;
    next: boolean;
    reverseOffset: number | null;
  }[];
  count: number;
  bounds: number[];
  children: number[];
  blocked: boolean;
  value?: number;
  latest?: number;
  compute: (vertex: Vertex) => number | undefined;
};

function vertex(id: string, compute: Vertex["compute"]): Vertex {
  return {
    id,
    edges: [],
    count: 0,
    bounds: [],
    children: [],
    blocked: false,
    compute,
  };
}

function connect(
  from: Vertex,
  to: Vertex,
  offset = 0,
  collect = false,
  next = false,
  reverseOffset: number | null = offset,
) {
  from.edges.push({ to, offset, collect, next, reverseOffset });
  to.count++;
}

function findCycles(vertices: Vertex[]) {
  const paths: string[][] = [];
  const known = new Set<string>();
  const finished = new Set<Vertex>();
  const active = new Map<Vertex, number>();
  for (const root of vertices) {
    if (finished.has(root)) continue;
    const stack = [{ node: root, edge: 0 }];
    active.set(root, 0);
    while (stack.length) {
      const current = stack[stack.length - 1];
      const next = current.node.edges[current.edge++]?.to;
      if (!next) {
        finished.add(current.node);
        active.delete(current.node);
        stack.pop();
        continue;
      }
      if (finished.has(next)) continue;
      const at = active.get(next);
      if (at === undefined) {
        active.set(next, stack.length);
        stack.push({ node: next, edge: 0 });
        continue;
      }
      const ids = stack
        .slice(at)
        .map(({ node }) => node.id)
        .filter((id, index, all) => index === 0 || id !== all[index - 1]);
      if (ids.length > 1 && ids.at(-1) === ids[0]) ids.pop();
      const key = JSON.stringify([...new Set(ids)].sort());
      if (!known.has(key)) {
        known.add(key);
        paths.push([...ids, ids[0]]);
      }
    }
  }
  return paths;
}

type Dates = { start?: string; finish?: string; milestone: boolean };

export type ScheduleProblem =
  | { kind: "dependency"; id: string; from: string; days: number }
  | {
      kind: "deadline" | "constraint" | "planFinish" | "actualBeforeStart";
      id: string;
      days: number;
    }
  | { kind: "provisional"; id: string; date: string }
  | { kind: "cycle"; id: string; path: string[] };

export function provisionalFinish(task: Task) {
  if (task.status !== "completed" || task.actualFinish || !task.closedDate)
    return undefined;
  return task.start && task.closedDate < task.start
    ? task.start
    : task.closedDate;
}

function actualFinish(task: Task) {
  if (task.status !== "completed") return undefined;
  if (!task.actualFinish) return provisionalFinish(task);
  return task.start && task.actualFinish < task.start
    ? task.start
    : task.actualFinish;
}

function pinnedStart(task: Task) {
  return task.status === "completed" || hasStarted(task)
    ? (task.start ?? task.fixedStart)
    : task.fixedStart;
}

function scheduledTasks(allTasks: ReadonlyMap<string, Task>) {
  const tasks = new Map(
    [...allTasks].filter(([, task]) => task.status !== "cancelled"),
  );
  const children = new Map<string, string[]>();
  for (const task of allTasks.values()) {
    if (!task.parent || !tasks.has(task.parent)) continue;
    const group = children.get(task.parent) ?? [];
    if (tasks.has(task.id)) group.push(task.id);
    children.set(task.parent, group);
  }
  return { tasks, children };
}

/** Tasks that would close a cycle at the other end of a new FS dependency. */
export function cyclicLinks(
  allTasks: ReadonlyMap<string, Task>,
  calendar: PlanSettings["calendar"],
  end: { from: string } | { to: string },
): Set<string> {
  const { tasks, children } = scheduledTasks(allTasks);
  const { nodes } = calculatePass(
    tasks,
    children,
    workCalendar(calendar),
    undefined,
    new Map(),
  );
  const cyclic = new Set<string>();
  const forward = "to" in end;
  const node = nodes.get(forward ? end.to : end.from);
  if (!node) return cyclic;
  const connected = new Map<Vertex, Vertex[]>();
  const all = new Set(
    [...nodes.values()].flatMap(({ gate, start, finish }) => [
      gate,
      start,
      finish,
    ]),
  );
  for (const point of all) {
    for (const { to } of point.edges) {
      all.add(to);
      const [key, next] = forward ? [point, to] : [to, point];
      connected.set(key, [...(connected.get(key) ?? []), next]);
    }
  }
  const seen = new Set([forward ? node.gate : node.finish]);
  for (const point of seen) {
    for (const next of connected.get(point) ?? []) seen.add(next);
  }
  for (const [id, { gate, finish }] of nodes) {
    if (seen.has(forward ? finish : gate)) cyclic.add(id);
  }
  return cyclic;
}

/** The dates shown for a task: calculated ones once the plan has a base date. */
export function shownDates(
  task: Task,
  schedule: Pick<ReturnType<typeof calculateSchedule>, "dates"> | undefined,
  anchor: string | null | undefined,
): Pick<Task, "start" | "finish"> {
  const dates = schedule?.dates.get(task.id);
  if (
    !anchor ||
    task.status === "cancelled" ||
    (!dates && keepsStoredDates(task))
  )
    return { start: task.start, finish: task.finish };
  return { start: dates?.start, finish: dates?.finish };
}

export function calculateSchedule(
  allTasks: ReadonlyMap<string, Task>,
  calendar: PlanSettings["calendar"],
  anchor?: PlanSettings["anchor"] | string | null,
  positioning?: {
    lower: ReadonlyMap<string, number>;
    fixed: ReadonlyMap<string, Dates>;
  },
) {
  const work = workCalendar(calendar);
  const { tasks, children } = scheduledTasks(allTasks);
  const selectedDate = typeof anchor === "string" ? anchor : anchor?.date;
  const backwards =
    typeof anchor === "object" && anchor?.direction === "from-finish";
  const anchorDay =
    selectedDate && !backwards
      ? work.onOrAfter(dayNumber(selectedDate))
      : undefined;
  const planFinish =
    selectedDate && backwards
      ? work.onOrBefore(dayNumber(selectedDate))
      : undefined;

  function pass(
    start: number | undefined,
    placements?: ReadonlyMap<string, number>,
  ) {
    const finishTargets = new Map<string, string>();
    while (true) {
      const result = calculatePass(
        tasks,
        children,
        work,
        start,
        finishTargets,
        positioning
          ? new Map([...(placements ?? []), ...positioning.lower])
          : placements,
        positioning?.fixed,
      );
      if (!result.finishMoves.length) return result;
      for (const { key, target } of result.finishMoves)
        finishTargets.set(key, target);
    }
  }

  let earliest = pass(anchorDay);
  const horizon =
    planFinish ??
    maxDay(
      [...earliest.nodes.values()].flatMap(({ finish }) =>
        present(finish.value) ? [finish.value] : [],
      ),
    );
  let latest = latestStarts(earliest, tasks, children, work, horizon);
  let planStart = anchorDay;
  if (present(planFinish) && latest.size) {
    planStart = minDay([...latest.values()]);
    earliest = pass(planStart);
    latest = latestStarts(earliest, tasks, children, work, horizon);
  }
  const preferred = new Map(
    [...latest].filter(([id]) => {
      const task = tasks.get(id);
      return task && taskMode(task) === "alap";
    }),
  );
  const placed = preferred.size ? pass(planStart, preferred) : earliest;
  const slack = new Map<string, number>();
  if (selectedDate) {
    for (const [id, end] of latest) {
      const start = earliest.nodes.get(id)?.start.value;
      if (present(start)) slack.set(id, work.difference(start, end));
    }
  }
  const problems = [...placed.problems];
  for (const path of placed.cycles)
    problems.push({ kind: "cycle", id: path[0], path });
  for (const task of tasks.values()) {
    const provisional = provisionalFinish(task);
    if (provisional)
      problems.push({ kind: "provisional", id: task.id, date: provisional });
    const { start, finish } = placed.dates.get(task.id) ?? {};
    if (
      task.status === "completed" &&
      task.actualFinish &&
      start &&
      task.actualFinish < start
    )
      problems.push({
        kind: "actualBeforeStart",
        id: task.id,
        days: delay(work, dayNumber(task.actualFinish), dayNumber(start)),
      });
    if (finish && task.deadline && finish > task.deadline)
      problems.push({
        kind: "deadline",
        id: task.id,
        days: delay(work, dayNumber(task.deadline), dayNumber(finish)),
      });
    if (finish && present(planFinish) && dayNumber(finish) > planFinish)
      problems.push({
        kind: "planFinish",
        id: task.id,
        days: delay(work, planFinish, dayNumber(finish)),
      });
    const bounds = [
      [task.startNoEarlierThan, start],
      [start, task.startNoLaterThan],
      [task.finishNoEarlierThan, finish],
      [finish, task.finishNoLaterThan],
    ];
    const days = Math.max(
      0,
      ...bounds.map(([from, to]) =>
        from && to && from > to
          ? delay(work, dayNumber(to), dayNumber(from))
          : 0,
      ),
    );
    if (days) problems.push({ kind: "constraint", id: task.id, days });
  }

  return {
    dates: placed.dates,
    warnings: placed.warnings,
    cycles: placed.cycles,
    problems,
    slack,
    progress: summarizeProgress(tasks, children, placed.dates, work),
  };
}

type WorkCalendar = ReturnType<typeof workCalendar>;
const lengthOf = (task: Task) => Math.max(0, (task.duration ?? 1) - 1);
const delay = (work: WorkCalendar, from: number, to: number) =>
  Math.max(1, work.difference(from, to));

function summarizeProgress(
  tasks: ReadonlyMap<string, Task>,
  children: ReadonlyMap<string, string[]>,
  dates: ReadonlyMap<string, Dates>,
  work: WorkCalendar,
) {
  const progress = new Map<string, number>();
  const remaining = new Map(
    [...children].map(([id, group]) => [id, group.length]),
  );
  const totals = new Map<string, { weight: number; value: number }>();
  const queue = [...tasks.values()].filter(({ id }) => !remaining.get(id));
  for (let index = 0; index < queue.length; index++) {
    const task = queue[index];
    const range = dates.get(task.id);
    const workdays =
      range?.start && range.finish
        ? Math.max(
            1,
            work.count(dayNumber(range.start), dayNumber(range.finish)),
          )
        : 1;
    const percent = task.status === "completed" ? 100 : (task.progress ?? 0);
    const weight = task.duration ?? workdays;
    const sum = totals.get(task.id) ?? { weight: 0, value: 0 };
    const total = children.has(task.id)
      ? sum
      : { weight, value: weight * percent };
    progress.set(
      task.id,
      children.has(task.id)
        ? total.weight
          ? Math.round(total.value / total.weight)
          : 0
        : percent,
    );
    const parent = task.parent ? tasks.get(task.parent) : undefined;
    if (!parent) continue;
    const parentTotal = totals.get(parent.id) ?? { weight: 0, value: 0 };
    parentTotal.weight += total.weight;
    parentTotal.value += total.value;
    totals.set(parent.id, parentTotal);
    const count = (remaining.get(parent.id) ?? 0) - 1;
    remaining.set(parent.id, count);
    if (!count) queue.push(parent);
  }
  return progress;
}

function latestStarts(
  { nodes, queue }: ReturnType<typeof calculatePass>,
  tasks: ReadonlyMap<string, Task>,
  children: ReadonlyMap<string, string[]>,
  work: WorkCalendar,
  horizon: number,
) {
  const result = new Map<string, number>();
  if (!present(horizon)) return result;
  const cap = (point: Vertex, bound?: number) => {
    if (present(bound))
      point.latest = Math.min(point.latest ?? Infinity, bound);
  };
  const visited = new Set(queue);
  const starts = new Map<Vertex, string>();
  const firstChild = new Map<Vertex, Vertex>();
  for (const [id, node] of nodes) {
    const task = tasks.get(id);
    if (!task || !visited.has(node.start)) continue;
    if (visited.has(node.finish)) cap(node.finish, horizon);
    starts.set(node.start, id);
    const group = children.get(id);
    if (group) {
      const first = group
        .map((id) => nodes.get(id)?.start)
        .filter((point): point is Vertex =>
          Boolean(point && visited.has(point)),
        )
        .reduce<Vertex | undefined>(
          (best, child) =>
            !best || (child.value ?? Infinity) < (best.value ?? Infinity)
              ? child
              : best,
          undefined,
        );
      if (first) firstChild.set(node.start, first);
      continue;
    }
    const manual = keepsStoredDates(task);
    const finish = date(
      actualFinish(task) ?? (manual ? task.finish : task.fixedFinish),
    );
    const start = date(manual ? task.start : pinnedStart(task));
    cap(node.start, start);
    if (task.startNoLaterThan)
      cap(node.start, work.onOrBefore(dayNumber(task.startNoLaterThan)));
    cap(node.finish, finish);
    if (task.finishNoLaterThan)
      cap(node.finish, work.onOrBefore(dayNumber(task.finishNoLaterThan)));
  }
  for (const point of [...queue].reverse()) {
    for (const { to, collect, next, reverseOffset } of point.edges) {
      if (!present(to.latest) || reverseOffset === null) continue;
      if (collect && firstChild.has(to) && firstChild.get(to) !== point)
        continue;
      const aligned = work.onOrBefore(to.latest);
      const offset = reverseOffset + Number(next);
      cap(
        point,
        offset === 0 || aligned === undefined
          ? to.latest
          : work.shift(aligned, -offset),
      );
    }
    const id = starts.get(point);
    if (id && present(point.latest)) result.set(id, point.latest);
  }
  for (const point of queue) {
    const id = starts.get(point);
    const group = id && children.get(id);
    if (!id || !group || result.has(id)) continue;
    const earliestChild = minDay(
      group.map((child) => result.get(child)).filter(present),
    );
    if (present(earliestChild)) result.set(id, earliestChild);
  }
  return result;
}

function calculatePass(
  tasks: ReadonlyMap<string, Task>,
  children: ReadonlyMap<string, string[]>,
  work: WorkCalendar,
  anchorDay: number | undefined,
  finishTargets: ReadonlyMap<string, string>,
  preferred?: ReadonlyMap<string, number>,
  fixed?: ReadonlyMap<string, Dates>,
) {
  const nodes = new Map<
    string,
    { gate: Vertex; start: Vertex; finish: Vertex }
  >();
  const vertices: Vertex[] = [];
  for (const task of tasks.values()) {
    const group = children.has(task.id);
    const manual = keepsStoredDates(task);
    const length = lengthOf(task);
    const lockedFinish = date(actualFinish(task));
    const fixedFinish = date(task.fixedFinish);
    const lowerFinish = date(task.finishNoEarlierThan);
    const upperFinish = date(task.finishNoLaterThan);
    const upper = minDay(
      [
        date(task.startNoLaterThan),
        present(upperFinish)
          ? work.shift(work.onOrBefore(upperFinish) ?? upperFinish, -length)
          : undefined,
      ].filter(present),
    );
    const gate = vertex(task.id, ({ bounds }) => maxDay(bounds));
    const start = vertex(task.id, ({ bounds, children }) => {
      if (group) return minDay(children);
      if (fixed?.has(task.id)) return date(fixed.get(task.id)?.start);
      if (manual) return date(task.start);
      const fixedStart = date(pinnedStart(task));
      if (fixedStart !== undefined) return fixedStart;
      if (fixedFinish !== undefined) return work.shift(fixedFinish, -length);
      const lower = maxDay(
        [
          ...bounds,
          anchorDay,
          preferred?.get(task.id),
          date(task.startNoEarlierThan),
          present(lowerFinish)
            ? work.shift(work.onOrAfter(lowerFinish) ?? lowerFinish, -length)
            : undefined,
        ].filter(present),
      );
      const aligned = present(lower) ? work.onOrAfter(lower) : undefined;
      return present(aligned) && aligned > upper
        ? work.onOrBefore(upper)
        : aligned;
    });
    const finish = vertex(task.id, ({ children }) => {
      if (group) return maxDay(children);
      if (fixed?.has(task.id)) return date(fixed.get(task.id)?.finish);
      if (lockedFinish !== undefined) return lockedFinish;
      if (manual) return date(task.finish);
      if (task.fixedFinish) return dayNumber(task.fixedFinish);
      return start.value === undefined
        ? undefined
        : work.shift(start.value, length);
    });
    if (!group)
      connect(
        start,
        finish,
        0,
        false,
        false,
        manual || present(lockedFinish) ? null : length,
      );
    nodes.set(task.id, { gate: group ? gate : start, start, finish });
    vertices.push(start, finish);
    if (group) vertices.push(gate);
  }

  function dependencyBound(value: number, offset: number, next: boolean) {
    const origin = next ? work.shift(value, 1) : value;
    return origin === undefined ? undefined : work.shift(origin, offset);
  }

  function projectFinish(
    from: Vertex,
    start: Vertex,
    target: Task,
    offset: number,
  ) {
    // Apply the lag at the predecessor before projecting the needed finish to a start.
    const projection = vertex(target.id, ({ bounds }) => {
      const required = maxDay(bounds);
      if (!present(required)) return undefined;
      const aligned = work.onOrAfter(required);
      return aligned === undefined
        ? undefined
        : work.shift(aligned, -Math.max(0, (target.duration ?? 1) - 1));
    });
    connect(from, projection, offset);
    connect(projection, start, 0, false, false, -lengthOf(target));
    vertices.push(projection);
  }

  const checks: {
    id: string;
    key: string;
    from: Vertex;
    to: Vertex;
    offset: number;
    next: boolean;
    groupFinish: boolean;
  }[] = [];
  for (const task of tasks.values()) {
    const node = nodes.get(task.id);
    if (!node) continue;
    const parent = task.parent ? nodes.get(task.parent) : undefined;
    if (parent) {
      connect(parent.gate, node.gate);
      connect(node.start, parent.start, 0, true);
      connect(node.finish, parent.finish, 0, true);
    }
    for (const dependency of taskDependencies(task)) {
      const predecessor = nodes.get(dependency.from);
      if (!predecessor) continue;
      const from =
        dependency.type[0] === "F" ? predecessor.finish : predecessor.start;
      const to = dependency.type[1] === "F" ? node.finish : node.start;
      const offset = dependency.lag;
      const next = dependency.type === "FS";
      const groupFinish = to === node.finish && children.has(task.id);
      const fitFinish =
        to === node.finish &&
        !groupFinish &&
        !keepsStoredDates(task) &&
        !pinnedStart(task) &&
        !task.fixedFinish &&
        !actualFinish(task);
      const key = JSON.stringify([task.id, dependency.from, dependency.type]);
      if (fitFinish) {
        projectFinish(from, node.start, task, offset);
      } else {
        connect(
          from,
          to === node.start ? node.gate : node.finish,
          offset,
          false,
          next,
        );
      }
      const targetId = finishTargets.get(key);
      const target = targetId ? tasks.get(targetId) : undefined;
      const targetNode = targetId ? nodes.get(targetId) : undefined;
      if (target && targetNode)
        projectFinish(from, targetNode.start, target, offset);
      checks.push({ id: task.id, key, from, to, offset, next, groupFinish });
    }
  }

  const queue = vertices.filter((point) => point.count === 0);
  for (let index = 0; index < queue.length; index++) {
    const point = queue[index];
    const value = point.blocked ? undefined : point.compute(point);
    point.value = present(value) ? value : undefined;
    for (const { to, offset, collect, next } of point.edges) {
      if (point.value !== undefined) {
        const bound = dependencyBound(point.value, offset, next);
        if (bound === undefined) to.blocked = true;
        else (collect ? to.children : to.bounds).push(bound);
      }
      if (--to.count === 0) queue.push(to);
    }
  }

  const dates = new Map<string, Dates>();
  const warnings = new Map<string, string[]>();
  for (const [id, { start, finish }] of nodes) {
    if (start.value === undefined && finish.value === undefined) continue;
    dates.set(id, {
      start: isoDate(start.value),
      finish: isoDate(finish.value),
      milestone: !children.has(id) && tasks.get(id)?.duration === 0,
    });
  }
  const problems: ScheduleProblem[] = [];
  const finishMoves: { key: string; target: string }[] = [];
  for (const { id, key, from, to, offset, next, groupFinish } of checks) {
    if (from.value === undefined || to.value === undefined) continue;
    const bound = dependencyBound(from.value, offset, next);
    if (bound === undefined || to.value >= bound) continue;
    if (groupFinish && !finishTargets.has(key)) {
      const pending = [...(children.get(id) ?? [])].reverse();
      const visited = new Set([id]);
      let target: string | undefined;
      let latest = -Infinity;
      while (pending.length) {
        const child = pending.pop();
        if (!child || visited.has(child)) continue;
        visited.add(child);
        const group = children.get(child);
        if (group) {
          for (const id of [...group].reverse()) pending.push(id);
          continue;
        }
        const task = tasks.get(child);
        const node = nodes.get(child);
        if (
          !task ||
          !node ||
          keepsStoredDates(task) ||
          pinnedStart(task) ||
          task.fixedFinish ||
          actualFinish(task) ||
          node.finish.value === undefined ||
          node.finish.value <= latest ||
          reaches(node.start, from)
        )
          continue;
        latest = node.finish.value;
        target = child;
      }
      // Resolve one move at a time so later relationships see the new child dates
      // and the topology with the new edge.
      if (target) {
        finishMoves.push({ key, target });
        break;
      }
    }
    problems.push({
      kind: "dependency",
      id,
      from: from.id,
      days: delay(work, to.value, bound),
    });
    const entries = warnings.get(id) ?? [];
    entries.push(from.id);
    warnings.set(id, entries);
  }
  return {
    dates,
    warnings,
    problems,
    nodes,
    queue,
    cycles: findCycles(vertices.filter(({ count }) => count > 0)),
    finishMoves,
  };
}

function reaches(start: Vertex, target: Vertex) {
  const seen = new Set([start]);
  for (const vertex of seen) {
    if (vertex === target) return true;
    for (const { to } of vertex.edges) seen.add(to);
  }
  return false;
}
