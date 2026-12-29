export const tokenStorageKey = "gitplan.github-token";

export function loadToken(session: Storage, local: Storage) {
  const tab = session.getItem(tokenStorageKey);
  if (tab) return { token: tab, remembered: false };
  const remembered = local.getItem(tokenStorageKey);
  return remembered ? { token: remembered, remembered: true } : null;
}

export function clearToken(session: Storage, local: Storage) {
  local.removeItem(tokenStorageKey);
  session.removeItem(tokenStorageKey);
}

export function saveToken(
  session: Storage,
  local: Storage,
  token: string,
  remember: boolean,
) {
  clearToken(session, local);
  (remember ? local : session).setItem(tokenStorageKey, token);
}
