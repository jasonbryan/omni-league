import type { AuthClientLike } from './auth-client';

const ONE_TIME_TOKEN_PARAM = 'ott';
export const GOOGLE_SIGN_IN_NONCE_PARAM = 'googleSignIn';
export const GOOGLE_SIGN_IN_STARTED_KEY = 'omni.google-sign-in-started';

export const GOOGLE_SIGN_IN_STARTED_LIMIT_MS = 10 * 60 * 1000;

export interface GoogleSignInStart {
  nonce: string;
  startedAt: number;
}

const RELATIVE_URL_BASE = 'https://callback.invalid';

export function tieReturnToThisTab(window: Window | null, callbackURL: string): string {
  if (!window) return callbackURL;
  const start: GoogleSignInStart = { nonce: window.crypto.randomUUID(), startedAt: Date.now() };
  try {
    window.sessionStorage.setItem(GOOGLE_SIGN_IN_STARTED_KEY, JSON.stringify(start));
  } catch {}
  const url = new URL(callbackURL, RELATIVE_URL_BASE);
  url.searchParams.set(GOOGLE_SIGN_IN_NONCE_PARAM, start.nonce);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function clearGoogleSignInStarted(window: Window | null): void {
  try {
    window?.sessionStorage.removeItem(GOOGLE_SIGN_IN_STARTED_KEY);
  } catch {}
}

function isGoogleSignInStart(value: unknown): value is GoogleSignInStart {
  if (typeof value !== 'object' || value === null) return false;
  const { nonce, startedAt } = value as Partial<Record<keyof GoogleSignInStart, unknown>>;
  return typeof nonce === 'string' && nonce !== '' && typeof startedAt === 'number';
}

function parseGoogleSignInStart(stored: string | null): GoogleSignInStart | null {
  if (stored === null) return null;
  try {
    const parsed: unknown = JSON.parse(stored);
    return isGoogleSignInStart(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function takeFreshGoogleSignInStart(window: Window): GoogleSignInStart | null {
  let stored: string | null;
  try {
    stored = window.sessionStorage.getItem(GOOGLE_SIGN_IN_STARTED_KEY);
  } catch {
    return null;
  }
  clearGoogleSignInStarted(window);
  const start = parseGoogleSignInStart(stored);
  if (start === null) return null;
  const age = Date.now() - start.startedAt;
  return age >= 0 && age <= GOOGLE_SIGN_IN_STARTED_LIMIT_MS ? start : null;
}

export function takeOneTimeToken(window: Window | null): string | null {
  if (!window) return null;
  const start = takeFreshGoogleSignInStart(window);
  const url = new URL(window.location.href);
  const token = url.searchParams.get(ONE_TIME_TOKEN_PARAM);
  const nonce = url.searchParams.get(GOOGLE_SIGN_IN_NONCE_PARAM);
  if (token === null && nonce === null) return null;
  url.searchParams.delete(ONE_TIME_TOKEN_PARAM);
  url.searchParams.delete(GOOGLE_SIGN_IN_NONCE_PARAM);
  window.history.replaceState(window.history.state, '', url);
  const startedByThisTab = start !== null && nonce === start.nonce;
  return token && startedByThisTab ? token : null;
}

export async function exchangeOneTimeToken(client: AuthClientLike, token: string): Promise<void> {
  try {
    await client.crossDomain.oneTimeToken.verify({ token });
  } catch {}
}
