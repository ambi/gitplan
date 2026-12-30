export const tokenStorageKey = "gitplan.github-token";
const resumeKey = "gitplan.project-resume";

export type ProjectResume = {
  organization: string;
  viewerId: string;
  ownerId: string;
  projectId?: string;
};

export function loadToken(session: Storage, local: Storage) {
  const tab = session.getItem(tokenStorageKey);
  if (tab)
    return { token: tab, remembered: false, resume: readResume(session) };
  const remembered = local.getItem(tokenStorageKey);
  return remembered
    ? { token: remembered, remembered: true, resume: readResume(local) }
    : null;
}

export function clearToken(session: Storage, local: Storage) {
  for (const storage of [session, local]) {
    storage.removeItem(resumeKey);
    storage.removeItem(tokenStorageKey);
  }
}

export function saveToken(
  session: Storage,
  local: Storage,
  token: string,
  remember: boolean,
  resume: ProjectResume,
) {
  const storage = remember ? local : session;
  clearToken(session, local);
  storage.setItem(resumeKey, JSON.stringify(resume));
  try {
    storage.setItem(tokenStorageKey, token);
  } catch (error) {
    storage.removeItem(resumeKey);
    throw error;
  }
}

export function rememberProject(
  storage: Storage,
  token: string,
  connection: ProjectResume,
  projectId: string,
) {
  const current = readResume(storage);
  if (
    storage.getItem(tokenStorageKey) === token &&
    current?.viewerId === connection.viewerId &&
    current.ownerId === connection.ownerId &&
    current.organization === connection.organization
  ) {
    storage.setItem(resumeKey, JSON.stringify({ ...connection, projectId }));
  }
}

function readResume(storage: Storage): ProjectResume | undefined {
  const raw = storage.getItem(resumeKey);
  if (!raw) return;
  try {
    const value: unknown = JSON.parse(raw);
    if (
      value &&
      typeof value === "object" &&
      "organization" in value &&
      typeof value.organization === "string" &&
      "viewerId" in value &&
      typeof value.viewerId === "string" &&
      "ownerId" in value &&
      typeof value.ownerId === "string"
    ) {
      return {
        organization: value.organization,
        viewerId: value.viewerId,
        ownerId: value.ownerId,
        projectId:
          "projectId" in value && typeof value.projectId === "string"
            ? value.projectId
            : undefined,
      };
    }
  } catch {
    return undefined;
  }
}
