import { convexClient, crossDomainClient } from '@convex-dev/better-auth/client/plugins';
import { createAuthClient } from 'better-auth/client';

const SESSION_DATA_KEY = 'better-auth_session_data';
const COOKIE_KEY = 'better-auth_cookie';
const JWT_ENTRY = 'convex_jwt';

function cookieWithoutJwtEntries(value: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const entries = Object.entries(parsed);
  const kept = entries.filter(([name]) => !name.includes(JWT_ENTRY));
  return kept.length === entries.length ? null : JSON.stringify(Object.fromEntries(kept));
}

function withoutPersonalData(storage: Storage) {
  return {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => {
      if (key === SESSION_DATA_KEY) return;
      storage.setItem(key, key === COOKIE_KEY ? (cookieWithoutJwtEntries(value) ?? value) : value);
    },
  };
}

function ignoringErrors(action: () => void): void {
  try {
    action();
  } catch {}
}

function removePersonalDataLeftByEarlierVersions(storage: Storage): void {
  ignoringErrors(() => storage.removeItem(SESSION_DATA_KEY));
  ignoringErrors(() => {
    const cookie = storage.getItem(COOKIE_KEY);
    const cleaned = cookie === null ? null : cookieWithoutJwtEntries(cookie);
    if (cleaned !== null) storage.setItem(COOKIE_KEY, cleaned);
  });
}

export function makeAuthClient(baseURL: string) {
  const storage = typeof window === 'undefined' ? undefined : window.localStorage;
  if (storage) removePersonalDataLeftByEarlierVersions(storage);
  return createAuthClient({
    baseURL,
    plugins: [
      convexClient(),
      crossDomainClient(storage ? { storage: withoutPersonalData(storage) } : {}),
    ],
    sessionOptions: { refetchOnWindowFocus: false },
  });
}
