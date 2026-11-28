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

/** The plugin's hook writes the whole session answer and the Convex JWT, and both hold the user's name and email. */
function withoutPersonalData(storage: Storage) {
  return {
    getItem: (key: string) => storage.getItem(key),
    setItem: (key: string, value: string) => {
      if (key === SESSION_DATA_KEY) return;
      storage.setItem(key, key === COOKIE_KEY ? (cookieWithoutJwtEntries(value) ?? value) : value);
    },
  };
}

/** A failure here must not sign out a valid session, so it is ignored. */
function ignoringErrors(action: () => void): void {
  try {
    action();
  } catch {
    // Storage that refuses the change keeps what an earlier version left.
  }
}

function removePersonalDataLeftByEarlierVersions(storage: Storage): void {
  ignoringErrors(() => storage.removeItem(SESSION_DATA_KEY));
  ignoringErrors(() => {
    const cookie = storage.getItem(COOKIE_KEY);
    const cleaned = cookie === null ? null : cookieWithoutJwtEntries(cookie);
    if (cleaned !== null) storage.setItem(COOKIE_KEY, cleaned);
  });
}

/**
 * The app and `*.convex.site` are different sites, so the `crossDomain` plugin keeps the session in `localStorage`. Only the session token stays there:
 * the user's name and email are never written. Only the `AUTH_CLIENT` factory calls this, through a dynamic import, so Better Auth's client code
 * (about 40 kB) stays out of the initial bundle.
 */
export function makeAuthClient(baseURL: string) {
  // Read once, as the plugin's default does, so blocked storage still fails here.
  const storage = typeof window === 'undefined' ? undefined : window.localStorage;
  if (storage) removePersonalDataLeftByEarlierVersions(storage);
  return createAuthClient({
    baseURL,
    plugins: [
      convexClient(),
      crossDomainClient(storage ? { storage: withoutPersonalData(storage) } : {}),
    ],
    // By default every tab focus fetches the session again.
    sessionOptions: { refetchOnWindowFocus: false },
  });
}
