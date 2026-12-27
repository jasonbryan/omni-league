import type { AuthClientLike } from './auth-client';
import type { GoogleCallbackUrls } from './return-to';

export interface GoogleSignInInput extends GoogleCallbackUrls {
  signUp: boolean;
}

/** `ok` means Better Auth is sending the browser to Google. */
export type GoogleSignInResult = { ok: true } | { ok: false; error: 'rate-limited' | 'unexpected' };

export async function requestGoogleSignIn(
  client: AuthClientLike,
  { callbackURL, errorCallbackURL, signUp }: GoogleSignInInput,
): Promise<GoogleSignInResult> {
  let error: { status: number } | null;
  try {
    ({ error } = await client.signIn.social({
      provider: 'google',
      callbackURL,
      errorCallbackURL,
      // Only a sign-up may create an account: the server refuses it without the 18+ confirmation.
      ...(signUp ? { requestSignUp: true, additionalData: { adultConfirmed: true } } : {}),
    }));
  } catch {
    return { ok: false, error: 'unexpected' };
  }
  if (!error) return { ok: true };
  // The per-IP limit answers before any route runs, so its 429 has no code.
  return { ok: false, error: error.status === 429 ? 'rate-limited' : 'unexpected' };
}

export type GoogleReturnError =
  'no-account' | 'password-account' | 'google-email-not-verified' | 'failed';

/** The `error` query parameter Better Auth adds when it sends a Google sign-in back to the sign-in page. */
export function googleReturnError(error: string | null): GoogleReturnError | null {
  if (error === null) return null;
  if (error === 'signup_disabled') return 'no-account';
  if (error === 'account_not_linked') return 'password-account';
  if (error === 'GOOGLE_EMAIL_NOT_VERIFIED') return 'google-email-not-verified';
  return 'failed';
}
