import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { loadPlanCache, savePlanCache } from "./draft-storage";
import { createGitHubStore, GitHubError } from "./github";
import { type Language, messages } from "./messages";
import type { Plan, PlanDates, PlanStore, Project, SetupPreview } from "./plan";
import { PlanView } from "./plan-view";
import { SetupView } from "./setup-view";
import { wbsMessages } from "./wbs-messages";
import { clearToken, loadToken, saveToken } from "./token-storage";

function savedToken() {
  if (typeof window === "undefined") return null;
  try {
    return loadToken(window.sessionStorage, window.localStorage);
  } catch {
    return null;
  }
}

function initialLanguage(): Language {
  if (typeof document === "undefined") return "ja";
  return navigator.language.startsWith("ja") ? "ja" : "en";
}

type Connection = { store: PlanStore; projects: Project[] };
type Feedback = GitHubError | "storage" | null;

export function App() {
  const [language, setLanguage] = useState(initialLanguage);
  const [saved, setSaved] = useState(() => Boolean(savedToken()));
  const [remember, setRemember] = useState(
    () => savedToken()?.remembered ?? false,
  );
  const [organization, setOrganization] = useState("");
  const [connection, setConnection] = useState<Connection | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [cached, setCached] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [preview, setPreview] = useState<SetupPreview | null>(null);
  const [setupSaved, setSetupSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [removed, setRemoved] = useState(false);
  const operation = useRef<AbortController | null>(null);
  const openStarted = useRef<number | null>(null);
  const tokenInput = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const text = messages[language];

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const screen = settingUp
    ? preview
      ? "preview"
      : "setup"
    : plan
      ? "plan"
      : connection
        ? "projects"
        : "connect";
  useEffect(() => {
    if (screen !== "connect") title.current?.focus();
  }, [screen]);

  useEffect(() => {
    if (!plan || openStarted.current === null) return;
    const start = openStarted.current;
    let secondFrame = 0;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        const measure = cached
          ? "gitplan:cached-project"
          : "gitplan:open-project";
        if (!cached) openStarted.current = null;
        performance.clearMeasures(measure);
        performance.measure(measure, {
          start,
          end: performance.now(),
        });
      });
    });
    return () => {
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(secondFrame);
    };
  }, [plan, cached]);

  async function run(action: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setPending(true);
    setFeedback(null);
    setRemoved(false);
    try {
      await action(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) {
        setFeedback(
          error instanceof GitHubError ? error : new GitHubError("network"),
        );
      }
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setPending(false);
      }
    }
  }

  function connect(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const useSaved =
      (event.nativeEvent.submitter as HTMLButtonElement | null)?.value ===
      "saved";
    const token = useSaved
      ? savedToken()?.token
      : tokenInput.current?.value.trim();
    if (!token) return;
    void run(async (signal) => {
      const store = createGitHubStore(token);
      const projects = await store.listProjects(organization.trim(), signal);
      if (signal.aborted) return;
      try {
        saveToken(sessionStorage, localStorage, token, remember);
      } catch {
        setSaved(Boolean(savedToken()));
        setFeedback("storage");
        return;
      }
      setSaved(true);
      setSelectedId(projects[0]?.id ?? "");
      setConnection({ store, projects });
    });
  }

  function disconnect() {
    operation.current?.abort();
    operation.current = null;
    openStarted.current = null;
    setPending(false);
    setConnection(null);
    setPlan(null);
    setCached(false);
    resetSetup();
    setRemember(false);
    if (tokenInput.current) tokenInput.current.value = "";
    try {
      clearToken(sessionStorage, localStorage);
      setSaved(false);
      setFeedback(null);
      setRemoved(true);
    } catch {
      setFeedback("storage");
      setSaved(Boolean(savedToken()));
    }
  }

  function openProject(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const project = connection?.projects.find(({ id }) => id === selectedId);
    if (!project || !connection) return;
    if (operation.current) return;
    const { store } = connection;
    openStarted.current = performance.now();
    performance.clearMeasures("gitplan:cached-project");
    void run(async (signal) => {
      let settled = false;
      try {
        const result = await store.readPlan(
          project,
          signal,
          ({ viewerId, settings }) => {
            void (async () => {
              const previous = await loadPlanCache(viewerId, project.id);
              if (!previous || settled || signal.aborted) return;
              const allowed = await store.verifyIssueAccess(
                viewerId,
                [...previous.tasks.keys()],
                signal,
              );
              if (!allowed || settled || signal.aborted) return;
              setCached(true);
              setPlan({
                ...previous,
                project,
                settings,
                viewerId: undefined,
                canInitialize: false,
              });
            })().catch(() => {});
          },
        );
        if (signal.aborted) return;
        setCached(false);
        setPlan(result);
        void savePlanCache(result).catch(() => {});
      } catch (error) {
        if (!signal.aborted) {
          openStarted.current = null;
          setCached(false);
          setPlan(null);
        }
        throw error;
      } finally {
        settled = true;
      }
    });
  }

  function closeProject() {
    operation.current?.abort();
    operation.current = null;
    openStarted.current = null;
    setPending(false);
    setCached(false);
    setPlan(null);
    resetSetup();
  }

  function changeConnection() {
    operation.current?.abort();
    operation.current = null;
    setPending(false);
    setFeedback(null);
    setConnection(null);
    setPlan(null);
    setCached(false);
    resetSetup();
  }

  function resetSetup() {
    setSettingUp(false);
    setPreview(null);
    setSetupSaved(false);
  }

  function previewSetup(repository: string, dates: PlanDates) {
    if (!connection || !plan) return;
    void run(async (signal) => {
      const result = await connection.store.previewSetup(
        plan.project,
        repository,
        dates,
        signal,
      );
      if (!signal.aborted) setPreview(result);
    });
  }

  function saveSetup() {
    if (!connection || !plan || !preview) return;
    void run(async (signal) => {
      await connection.store.initializePlan(preview, signal);
      const savedPlan = await connection.store.readPlan(plan.project, signal);
      if (signal.aborted) return;
      setPlan(savedPlan);
      void savePlanCache(savedPlan).catch(() => {});
      resetSetup();
      setSetupSaved(true);
    });
  }

  const alert = feedback && (
    <p className="notice error" role="alert">
      {feedback instanceof GitHubError && feedback.step && (
        <>{text.errorStep[feedback.step]} </>
      )}
      {feedback instanceof GitHubError && feedback.field && (
        <>
          <code>{feedback.field}</code>{" "}
        </>
      )}
      {feedback === "storage" ? text.storage : text.errors[feedback.kind]}
      {feedback instanceof GitHubError && feedback.retryAt !== undefined && (
        <>
          {" "}
          {text.retryAfter(
            new Intl.DateTimeFormat(language, {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(feedback.retryAt),
          )}
        </>
      )}
    </p>
  );

  return (
    <main className={plan && !settingUp ? "workspace" : "setup"}>
      <header className="app-header">
        <div className="brand">
          <span className="brand-icon" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <h1>GitPlan</h1>
        </div>
        <div className="header-actions">
          {saved && (
            <button type="button" className="quiet" onClick={disconnect}>
              {text.clear}
            </button>
          )}
          <select
            aria-label={text.language}
            className="language"
            value={language}
            onChange={(event) =>
              setLanguage(event.currentTarget.value as Language)
            }
          >
            <option value="ja" lang="ja">
              日本語
            </option>
            <option value="en" lang="en">
              English
            </option>
          </select>
        </div>
      </header>
      {plan && settingUp ? (
        <SetupView
          text={text}
          headingRef={title}
          preview={preview}
          availableDateFields={plan.availableDateFields}
          feedback={alert}
          pending={pending}
          onPreview={previewSetup}
          onSave={saveSetup}
          onEdit={() => {
            setFeedback(null);
            setPreview(null);
          }}
          onBack={() => {
            setFeedback(null);
            resetSetup();
          }}
        />
      ) : plan && connection ? (
        <PlanView
          key={`${plan.project.id}:${cached ? "cached" : "current"}`}
          cached={cached}
          store={connection.store}
          plan={plan}
          language={language}
          headingRef={title}
          setupSaved={setupSaved}
          onSetup={() => setSettingUp(true)}
          onBack={closeProject}
        />
      ) : connection ? (
        <section className="setup-card">
          <button
            type="button"
            className="back quiet"
            onClick={changeConnection}
          >
            ← {text.connectTitle}
          </button>
          <h2 ref={title} tabIndex={-1}>
            {text.projectsTitle}
          </h2>
          <p className="secondary">{text.projectsIntro}</p>
          {alert}
          {connection.projects.length ? (
            <form className="form" onSubmit={openProject}>
              <label htmlFor="project">
                {organization.trim() || text.personal}
              </label>
              <select
                id="project"
                value={selectedId}
                disabled={pending}
                onChange={(event) => setSelectedId(event.currentTarget.value)}
              >
                {connection.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.title} · #{project.number}
                  </option>
                ))}
              </select>
              <button className="primary" type="submit" disabled={pending}>
                {pending ? text.opening : text.open}
              </button>
            </form>
          ) : (
            <p className="notice">{text.emptyProjects}</p>
          )}
        </section>
      ) : (
        <section className="setup-card">
          <div className="connection-meta">
            <span>{text.github}</span>
          </div>
          <h2>{text.connectTitle}</h2>
          <p className="secondary">{text.connectIntro}</p>
          {alert}
          {removed && (
            <p className="notice" role="status">
              {text.cleared}
            </p>
          )}
          <form className="form" onSubmit={connect} autoComplete="off">
            <div className="field">
              <label htmlFor="token">{text.token}</label>
              <input
                id="token"
                ref={tokenInput}
                type="password"
                required
                placeholder={text.tokenPlaceholder}
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="off"
                disabled={pending}
              />
            </div>
            <div className="field">
              <label htmlFor="organization">{text.organization}</label>
              <input
                id="organization"
                value={organization}
                aria-describedby="organization-hint"
                disabled={pending}
                spellCheck={false}
                autoCapitalize="off"
                onChange={(event) => setOrganization(event.currentTarget.value)}
              />
              <small id="organization-hint">{text.organizationHint}</small>
            </div>
            <div className="field">
              <label className="check">
                <input
                  type="checkbox"
                  checked={remember}
                  disabled={pending}
                  onChange={(event) => setRemember(event.currentTarget.checked)}
                />
                {text.remember}
              </label>
              <small className="check-hint">{text.session}</small>
            </div>
            <button className="primary" type="submit" disabled={pending}>
              {pending ? text.connecting : text.connect}
            </button>
            {saved && (
              <button
                type="submit"
                value="saved"
                formNoValidate
                disabled={pending}
              >
                {text.useSaved}
              </button>
            )}
          </form>
          <details className="token-help" open>
            <summary>{text.permissionsTitle}</summary>
            <ul>
              <li>{text.classic}</li>
              <li>{text.fineGrained}</li>
              <li>{text.setupPermissions}</li>
              <li>{wbsMessages[language].writePermissions}</li>
              <li>{text.expiration}</li>
            </ul>
            <a
              href="https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens"
              target="_blank"
              rel="noreferrer"
            >
              {text.openGitHub} ↗
            </a>
          </details>
        </section>
      )}
    </main>
  );
}
