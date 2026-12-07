import type { AuthClientLike } from './auth-client';

const ONE_TIME_TOKEN_PARAM = 'ott';

/**
 * The `crossDomain` plugin returns from Google to the app with a one-time token in the query string. It is taken out with a
 * history replace before the router reads the URL, so no `returnTo`, Back, or reload carries it.
 */
export function takeOneTimeToken(window: Window | null): string | null {
  if (!window) return null;
  const url = new URL(window.location.href);
  const token = url.searchParams.get(ONE_TIME_TOKEN_PARAM);
  if (token === null) return null;
  url.searchParams.delete(ONE_TIME_TOKEN_PARAM);
  window.history.replaceState(window.history.state, '', url);
  return token === '' ? null : token;
}

/** The plugin stores the session the answer sets; a refused or failed exchange leaves the user signed out. */
export async function exchangeOneTimeToken(client: AuthClientLike, token: string): Promise<void> {
  try {
    await client.crossDomain.oneTimeToken.verify({ token });
  } catch {
    // Signed out, as with a refused token.
  }
}
