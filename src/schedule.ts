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

export function keepsStoredDates(task: Task) {
  return (
    taskMode(task) !== "asap" ||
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
  edges: { to: Vertex; offset: number; collect: boolean; next: boolean }[];
  count: number;
  bounds: number[];
  children: number[];
  blocked: boolean;
  value?: number;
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
) {
  from.edges.push({ to, offset, collect, next });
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

export function calculateSchedule(
  tasks: ReadonlyMap<string, Task>,
  calendar: PlanSettings["calendar"],
  anchor?: string | null,
) {
  const work = workCalendar(calendar);
  const anchorDay = anchor ? work.onOrAfter(dayNumber(anchor)) : undefined;
  const children = new Map<string, string[]>();
  for (const task of tasks.values()) {
    if (!task.parent || !tasks.has(task.parent)) continue;
    const group = children.get(task.parent) ?? [];
    group.push(task.id);
    children.set(task.parent, group);
  }
  const finishTargets = new Map<string, string>();
  while (true) {
    const { finishMoves, ...result } = calculatePass(
      tasks,
      children,
      work,
      anchorDay,
      finishTargets,
    );
    if (!finishMoves.length) return result;
    for (const { key, target } of finishMoves) finishTargets.set(key, target);
  }
}

function calculatePass(
  tasks: ReadonlyMap<string, Task>,
  children: ReadonlyMap<string, string[]>,
  work: ReturnType<typeof workCalendar>,
  anchorDay: number | undefined,
  finishTargets: ReadonlyMap<string, string>,
) {
  const nodes = new Map<
    string,
    { gate: Vertex; start: Vertex; finish: Vertex }
  >();
  const vertices: Vertex[] = [];
  for (const task of tasks.values()) {
    const group = children.has(task.id);
    const manual = keepsStoredDates(task);
    const length = Math.max(0, (task.duration ?? 1) - 1);
    const gate = vertex(task.id, ({ bounds }) => maxDay(bounds));
    const start = vertex(task.id, ({ bounds, children }) => {
      if (group) return minDay(children);
      if (manual) return date(task.start);
      const fixedStart = date(task.fixedStart);
      if (fixedStart !== undefined) return fixedStart;
      const fixedFinish = date(task.fixedFinish);
      if (fixedFinish !== undefined) return work.shift(fixedFinish, -length);
      const lower = maxDay(
        [...bounds, anchorDay, date(task.startNoEarlierThan)].filter(present),
      );
      return present(lower) ? work.onOrAfter(lower) : undefined;
    });
    const finish = vertex(task.id, ({ children }) => {
      if (group) return maxDay(children);
      if (manual) return date(task.finish);
      if (task.fixedFinish) return dayNumber(task.fixedFinish);
      return start.value === undefined
        ? undefined
        : work.shift(start.value, length);
    });
    if (!group) connect(start, finish);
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
    connect(projection, start);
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
        to === node.finish && !groupFinish && !keepsStoredDates(task);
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
          task.fixedStart ||
          task.fixedFinish ||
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
    const entries = warnings.get(id) ?? [];
    entries.push(from.id);
    warnings.set(id, entries);
  }
  return {
    dates,
    warnings,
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
