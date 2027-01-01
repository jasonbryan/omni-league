import type { AuthClientLike } from './auth-client';
import type { GoogleCallbackUrls } from './return-to';

export interface GoogleSignInInput extends GoogleCallbackUrls {
  signUp: boolean;
}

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
      ...(signUp ? { requestSignUp: true, additionalData: { adultConfirmed: true } } : {}),
    }));
  } catch {
    return { ok: false, error: 'unexpected' };
  }
  if (!error) return { ok: true };
  return { ok: false, error: error.status === 429 ? 'rate-limited' : 'unexpected' };
}

export type GoogleReturnError =
  'no-account' | 'password-account' | 'google-email-not-verified' | 'failed';

export function googleReturnError(error: string | null): GoogleReturnError | null {
  if (error === null) return null;
  if (error === 'signup_disabled') return 'no-account';
  if (error === 'account_not_linked') return 'password-account';
  if (error === 'GOOGLE_EMAIL_NOT_VERIFIED') return 'google-email-not-verified';
  return 'failed';
}
