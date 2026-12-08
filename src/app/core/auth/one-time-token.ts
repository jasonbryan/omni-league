import type { AuthClientLike } from './auth-client';

const ONE_TIME_TOKEN_PARAM = 'ott';
export const GOOGLE_SIGN_IN_STARTED_KEY = 'omni.google-sign-in-started';

/** Better Auth's OAuth state lives 10 minutes, so no return from Google can come later than that. */
export const GOOGLE_SIGN_IN_STARTED_LIMIT_MS = 10 * 60 * 1000;

/**
 * The `crossDomain` plugin skips the OAuth state cookie check, so only this tab's own record ties a return to the browser that
 * started it; without it, a link carrying someone else's token would sign the opener in as them. `sessionStorage` is per tab,
 * so a return in another tab is not exchanged.
 */
export function markGoogleSignInStarted(window: Window | null): void {
  try {
    window?.sessionStorage.setItem(GOOGLE_SIGN_IN_STARTED_KEY, String(Date.now()));
  } catch {
    // Storage is blocked: the return is then not exchanged, and the user signs in again.
  }
}

export function clearGoogleSignInStarted(window: Window | null): void {
  try {
    window?.sessionStorage.removeItem(GOOGLE_SIGN_IN_STARTED_KEY);
  } catch {
    // Storage is blocked, so nothing was stored.
  }
}

function takeGoogleSignInStarted(window: Window): boolean {
  let started: string | null;
  try {
    started = window.sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY);
  } catch {
    return false;
  }
  clearGoogleSignInStarted(window);
  const startedAt = Number(started);
  const age = Date.now() - startedAt;
  return (
    started !== null &&
    Number.isFinite(startedAt) &&
    age >= 0 &&
    age <= GOOGLE_SIGN_IN_STARTED_LIMIT_MS
  );
}

/**
 * The `crossDomain` plugin returns from Google to the app with a one-time token in the query string. It is taken out with a
 * history replace before the router reads the URL, so no `returnTo`, Back, or reload carries it. The token is returned only
 * when this tab started a Google sign-in; the record is removed either way.
 */
export function takeOneTimeToken(window: Window | null): string | null {
  if (!window) return null;
  const startedHere = takeGoogleSignInStarted(window);
  const url = new URL(window.location.href);
  const token = url.searchParams.get(ONE_TIME_TOKEN_PARAM);
  if (token === null) return null;
  url.searchParams.delete(ONE_TIME_TOKEN_PARAM);
  window.history.replaceState(window.history.state, '', url);
  return token === '' || !startedHere ? null : token;
}

/** The plugin stores the session the answer sets; a refused or failed exchange leaves the user signed out. */
export async function exchangeOneTimeToken(client: AuthClientLike, token: string): Promise<void> {
  try {
    await client.crossDomain.oneTimeToken.verify({ token });
  } catch {
    // Signed out, as with a refused token.
  }
}
