import { useState } from "react";
import { DateList } from "./date-list";
import { GitHubError } from "./github";
import { type Language, messages } from "./messages";
import type { Plan, PlanStore, ResourceSetup, Task } from "./plan";
import {
  canUseEffort,
  effortDuration,
  type resourceLoad,
} from "./resource-schedule";
import {
  encodeAssignments,
  readAssignments,
  type Resource,
  type ResourceSettings,
} from "./resources";
import { sameValue } from "./schedule-fields";

const copy = {
  ja: {
    title: "リソース",
    preview: "有効化の内容を確認",
    enable: "リソース管理を有効にする",
    addedFields: "追加する Project フィールド",
    reuseFields: "作成済みの Project フィールドを使います。",
    minutes: "標準の1日の長さ（分）",
    person: "人員",
    equipment: "設備",
    addPerson: "人員を追加",
    addEquipment: "設備を追加",
    name: "表示名",
    capacity: "最大稼働率（%）",
    inactive: "無効",
    daysOff: "全日休暇",
    save: "GitHub に設定を保存",
    visibility: "設定用リポジトリの公開範囲",
    history:
      "保存すると、このリポジトリの閲覧者が設定を読めます。過去の値も Git の履歴に残ります。",
    migration: "有効化前に R1 クライアントからの反映を終えてください。",
    assignments: "リソースの割り当て",
    unassigned: "割り当てなし",
    invalid:
      "割り当ての書式か率を読み取れません。率は 1〜100% の整数で指定してください。",
    unknown: "登録されていないリソースの ID が含まれています。",
    duplicate: "同じリソースが複数回割り当てられています。",
    repair: "割り当てを設定し直す",
    resource: "リソースを選ぶ",
    rate: "割り当て率（%）",
    update: "割り当てを変更",
    tooLong: "割り当てを 1,024 バイト以内に収めてください。",
    effort: "工数（分）",
    setEffort: "工数を設定",
    useDuration: "期間指定に切り替える",
    duration: (days: number) => `${days} 稼働日`,
    needPerson: "工数から期間を計算するには人員を割り当ててください。",
    effortUnavailable:
      "工数を指定できるのは、着手前で日付を固定していない自動の通常タスクです。",
    load: "リソースの負荷",
    date: "日付",
    available: "使える率",
    assigned: "割り当て率",
    excess: "超過（ポイント）",
    tasks: "タスク",
    noLoad: "負荷を集計できる割り当てがありません。",
    unscheduled: "日程未定",
    unknownAssignments: "割り当てを読み取れません",
    remove: "割り当てを外す",
  },
  en: {
    title: "Resources",
    preview: "Review resource setup",
    enable: "Enable resource management",
    addedFields: "Project fields to add",
    reuseFields: "Existing project fields will be reused.",
    minutes: "Standard workday (minutes)",
    person: "Person",
    equipment: "Equipment",
    addPerson: "Add person",
    addEquipment: "Add equipment",
    name: "Display name",
    capacity: "Maximum capacity (%)",
    inactive: "Inactive",
    daysOff: "Full days off",
    save: "Save settings to GitHub",
    visibility: "Settings repository visibility",
    history:
      "People with access to this repository can read these settings. Past values remain in Git history.",
    migration:
      "Finish applying changes from R1 clients before enabling resource management.",
    assignments: "Resource assignments",
    unassigned: "No assignments",
    invalid:
      "The assignment format or rate is invalid. Enter a whole percentage from 1 to 100.",
    unknown: "An assignment refers to an unregistered resource ID.",
    duplicate: "A resource is assigned more than once.",
    repair: "Set assignments again",
    resource: "Choose a resource",
    rate: "Assignment rate (%)",
    update: "Update assignments",
    tooLong: "Assignments must fit within 1,024 bytes.",
    effort: "Effort (minutes)",
    setEffort: "Set effort",
    useDuration: "Switch to fixed duration",
    duration: (days: number) => `${days} workday${days === 1 ? "" : "s"}`,
    needPerson: "Assign a person to calculate duration from effort.",
    effortUnavailable:
      "Effort is available for unstarted, automatically scheduled tasks with no fixed date.",
    load: "Resource workload",
    date: "Date",
    available: "Available",
    assigned: "Assigned",
    excess: "Excess (points)",
    tasks: "Tasks",
    noLoad: "There are no assignments with scheduled workload.",
    unscheduled: "Unscheduled",
    unknownAssignments: "Unreadable assignments",
    remove: "Remove assignment",
  },
};

export const resourceTitle = (language: Language) => copy[language].title;
export const workloadTitle = (language: Language) => copy[language].load;

export function ResourcePanel({
  plan,
  store,
  language,
  disabled,
  editable,
  onSave,
  onDirty,
}: {
  plan: Plan;
  store: PlanStore;
  language: Language;
  disabled: boolean;
  editable: boolean;
  onDirty: (dirty: boolean) => void;
  onSave: (
    plan: Plan,
    change: { preview: ResourceSetup } | { resources: ResourceSettings },
  ) => Promise<boolean>;
}) {
  const text = copy[language];
  const [setup, setSetup] = useState<ResourceSetup>();
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [editing, setEditing] = useState<{
    original: Plan;
    settings: ResourceSettings;
  }>();

  async function preview() {
    setLoading(true);
    setProblem(undefined);
    try {
      setSetup(await store.previewResources(plan));
    } catch (error) {
      setProblem(
        messages[language].errors[
          error instanceof GitHubError ? error.kind : "network"
        ],
      );
    } finally {
      setLoading(false);
    }
  }

  if (!plan.resources) {
    if (!editable) return null;
    return (
      <section className="detail-section">
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => void preview()}
        >
          {text.preview}
        </button>
        {problem && <p role="alert">{problem}</p>}
        {setup && (
          <>
            <p>
              <strong>{setup.repository}</strong> <code>{setup.path}</code>
            </p>
            <p>
              {text.visibility} · {setup.visibility}
            </p>
            <p>{text.history}</p>
            <p>{text.migration}</p>
            {setup.fields.length ? (
              <>
                <h3>{text.addedFields}</h3>
                <ul>
                  {setup.fields.map(({ name }) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p>{text.reuseFields}</p>
            )}
            <button
              type="button"
              disabled={disabled || loading}
              onClick={() => void onSave(plan, { preview: setup })}
            >
              {text.enable}
            </button>
          </>
        )}
      </section>
    );
  }

  const initial = plan.resources;
  const settings = editing?.settings ?? initial;
  function update(patch: Partial<ResourceSettings>) {
    const next = { ...settings, ...patch };
    setEditing({ original: editing?.original ?? plan, settings: next });
    onDirty(!sameValue(initial, next));
  }
  function change(resource: Resource, patch: Partial<Resource>) {
    update({
      resources: settings.resources.map((entry) =>
        entry.id === resource.id ? { ...entry, ...patch } : entry,
      ),
    });
  }
  function add(kind: Resource["kind"]) {
    const id = crypto.randomUUID();
    update({
      resources: [...settings.resources, { id, kind, name: "", capacity: 100 }],
    });
  }
  return (
    <form
      className="detail-section"
      onSubmit={(event) => {
        event.preventDefault();
        if (editing && !disabled)
          void onSave(editing.original, { resources: settings }).then(
            (saved) => {
              if (saved) {
                setEditing(undefined);
                onDirty(false);
              }
            },
          );
      }}
    >
      <p>
        <strong>{plan.settings?.repository}</strong>
      </p>
      <p className="secondary">{text.history}</p>
      <fieldset disabled={!editable || disabled}>
        <label>
          {text.minutes}
          <input
            type="number"
            min="1"
            max={Number.MAX_SAFE_INTEGER}
            step="1"
            required
            value={settings.dayMinutes || ""}
            onChange={(event) =>
              update({ dayMinutes: Number(event.currentTarget.value) })
            }
          />
        </label>
        {settings.resources.map((resource) => (
          <fieldset key={resource.id}>
            <legend>{text[resource.kind]}</legend>
            <label>
              {text.name}
              <input
                required
                value={resource.name}
                onChange={(event) =>
                  change(resource, { name: event.currentTarget.value })
                }
              />
            </label>
            <label>
              {text.capacity}
              <input
                type="number"
                min="1"
                max="100"
                step="1"
                required
                value={resource.capacity || ""}
                onChange={(event) =>
                  change(resource, {
                    capacity: Number(event.currentTarget.value),
                  })
                }
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={Boolean(resource.disabled)}
                onChange={(event) =>
                  change(resource, { disabled: event.currentTarget.checked })
                }
              />
              {text.inactive}
            </label>
            {resource.kind === "person" && (
              <DateList
                id={resource.id}
                label={text.daysOff}
                language={language}
                dates={resource.daysOff ?? []}
                onChange={(daysOff) => change(resource, { daysOff })}
              />
            )}
          </fieldset>
        ))}
        {editable && (
          <>
            <button type="button" onClick={() => add("person")}>
              {text.addPerson}
            </button>
            <button type="button" onClick={() => add("equipment")}>
              {text.addEquipment}
            </button>
            <button type="submit" disabled={sameValue(initial, settings)}>
              {text.save}
            </button>
          </>
        )}
      </fieldset>
    </form>
  );
}

export function AssignmentEditor({
  task,
  settings,
  language,
  editable,
  onEdit,
}: {
  task: Task;
  settings: ResourceSettings;
  language: Language;
  editable: boolean;
  onEdit: (patch: Partial<Task>) => void;
}) {
  const text = copy[language];
  const raw = task.resourceAssignments ?? "";
  const read = readAssignments(raw, settings);
  const assigned = "assignments" in read ? read.assignments : undefined;
  const [repairing, setRepairing] = useState(false);
  const [resourceId, setResourceId] = useState("");
  const [rate, setRate] = useState(100);
  const [problem, setProblem] = useState(false);
  const all = new Map(
    settings.resources.map((resource) => [resource.id, resource]),
  );
  const choices = settings.resources.filter(
    ({ id, disabled }) =>
      !disabled || assigned?.some(({ resourceId }) => resourceId === id),
  );

  function save(next: NonNullable<typeof assigned>) {
    const encoded = encodeAssignments(next);
    setProblem(encoded === undefined);
    if (encoded === undefined) return;
    onEdit({ resourceAssignments: encoded || undefined });
    setRepairing(false);
    setResourceId("");
  }

  return (
    <section className="detail-section" aria-label={text.assignments}>
      <h3>{text.assignments}</h3>
      {assigned?.length ? (
        <ul>
          {assigned.map(({ resourceId, percent }) => {
            const resource = all.get(resourceId);
            return (
              <li key={resourceId}>
                {resource?.name} · {percent}%
                {resource?.disabled && ` (${text.inactive})`}
              </li>
            );
          })}
        </ul>
      ) : (
        assigned && <p>{text.unassigned}</p>
      )}
      {"problem" in read && (
        <>
          <p role="alert">{text[read.problem]}</p>
          <p>
            <code>{raw}</code>
          </p>
          {editable && !repairing && (
            <button type="button" onClick={() => setRepairing(true)}>
              {text.repair}
            </button>
          )}
        </>
      )}
      {editable && (assigned || repairing) && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!resourceId && !repairing) return;
            const existing =
              assigned?.filter((entry) => entry.resourceId !== resourceId) ??
              [];
            save(
              resourceId && rate
                ? [...existing, { resourceId, percent: rate }]
                : existing,
            );
          }}
        >
          <label>
            {text.resource}
            <select
              value={resourceId}
              onChange={(event) => {
                const id = event.currentTarget.value;
                setResourceId(id);
                setRate(
                  assigned?.find(({ resourceId }) => resourceId === id)
                    ?.percent ?? 100,
                );
              }}
            >
              <option value="">—</option>
              {choices.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {text.rate}
            <input
              type="number"
              min="1"
              max="100"
              step="1"
              value={rate}
              onChange={(event) => setRate(Number(event.currentTarget.value))}
            />
          </label>
          <button type="submit" disabled={!resourceId && !repairing}>
            {text.update}
          </button>
          {assigned?.some((entry) => entry.resourceId === resourceId) && (
            <button
              type="button"
              onClick={() =>
                save(
                  assigned.filter((entry) => entry.resourceId !== resourceId),
                )
              }
            >
              {text.remove}
            </button>
          )}
          {problem && <p role="alert">{text.tooLong}</p>}
        </form>
      )}
    </section>
  );
}

export function EffortEditor({
  task,
  settings,
  language,
  editable,
  onEdit,
}: {
  task: Task;
  settings: ResourceSettings;
  language: Language;
  editable: boolean;
  onEdit: (patch: Partial<Task>) => void;
}) {
  const text = copy[language];
  const [minutes, setMinutes] = useState(task.effortMinutes ?? 0);
  const eligible = canUseEffort(task);
  const duration = effortDuration(task, settings);
  const preview = effortDuration(
    { ...task, effortMinutes: minutes || 1 },
    settings,
  );
  return (
    <section className="detail-section" aria-label={text.effort}>
      <h3>{text.effort}</h3>
      {task.effortMinutes !== undefined && (
        <p>
          {task.effortMinutes}
          {duration && ` · ${text.duration(duration)}`}
        </p>
      )}
      {!eligible ? (
        <p>{text.effortUnavailable}</p>
      ) : (
        preview === undefined && <p>{text.needPerson}</p>
      )}
      {editable && eligible && preview !== undefined && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (minutes > 0 && Number.isSafeInteger(minutes))
              onEdit({ effortMinutes: minutes });
          }}
        >
          <label>
            {text.effort}
            <input
              type="number"
              min="1"
              max={Number.MAX_SAFE_INTEGER}
              step="1"
              required
              value={minutes || ""}
              onChange={(event) =>
                setMinutes(Number(event.currentTarget.value))
              }
            />
          </label>
          <button type="submit">{text.setEffort}</button>
        </form>
      )}
      {editable && task.effortMinutes !== undefined && (
        <button
          type="button"
          onClick={() =>
            onEdit({
              effortMinutes: undefined,
              duration: duration ?? task.duration,
            })
          }
        >
          {text.useDuration}
        </button>
      )}
    </section>
  );
}

export function Workload({
  result,
  plan,
  language,
  onTask,
}: {
  result: ReturnType<typeof resourceLoad>;
  plan: Plan;
  language: Language;
  onTask: (id: string) => void;
}) {
  const text = copy[language];
  const [selected, setSelected] = useState("");
  const resources = new Map(
    plan.resources?.resources.map(({ id, name }) => [id, name]),
  );
  const days = result.days.filter(
    ({ resourceId }) => !selected || selected === resourceId,
  );
  const taskButton = (id: string) => (
    <button key={id} type="button" onClick={() => onTask(id)}>
      {plan.tasks.get(id)?.title ?? id}
    </button>
  );
  return (
    <section className="detail-section">
      <label>
        {text.resource}
        <select
          value={selected}
          onChange={(event) => setSelected(event.currentTarget.value)}
        >
          <option value="">—</option>
          {[...resources].map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {days.length ? (
        <div className="resource-load-scroll">
          <table className="resource-load">
            <thead>
              <tr>
                {[
                  text.title,
                  text.date,
                  text.available,
                  text.assigned,
                  text.excess,
                  text.tasks,
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map(
                ({ resourceId, date, available, assigned, excess, tasks }) => (
                  <tr key={`${date}:${resourceId}`}>
                    <td>{resources.get(resourceId)}</td>
                    <td>{date}</td>
                    <td>{available}%</td>
                    <td>{assigned}%</td>
                    <td>{excess ? <strong>{excess}</strong> : 0}</td>
                    <td>{tasks.map(taskButton)}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{text.noLoad}</p>
      )}
      {result.excluded.length > 0 && (
        <ul>
          {result.excluded.map(({ id, reason }) => (
            <li key={id}>
              {taskButton(id)} ·{" "}
              {reason === "assignments"
                ? text.unknownAssignments
                : text.unscheduled}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
