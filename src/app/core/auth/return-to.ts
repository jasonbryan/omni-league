import { AFTER_AUTH_DEFAULT, returnToOrApp } from '../../../../convex/lib/returnTo';

export { AFTER_AUTH_DEFAULT, returnToOrApp, safeReturnTo } from '../../../../convex/lib/returnTo';

/** Better Auth refuses these with `403 INVALID_CALLBACK_URL` before the route runs (`isSafeRelativeURL`). */
function refusedByBetterAuth(path: string): boolean {
  const pathOnly = path.split(/[?#]/, 1)[0] ?? '';
  return path.includes('\\') || /%2f|%5c/i.test(pathOnly);
}

/**
 * The `callbackURL` a verification email carries back as `returnTo`. A value Better Auth would refuse is left out, so a crafted
 * `returnTo` never fails a sign-up or a resend.
 */
export function verificationCallbackUrl(returnTo: string | null | undefined): string | undefined {
  const path = returnToOrApp(returnTo);
  return refusedByBetterAuth(path) ? undefined : path;
}

export interface GoogleCallbackUrls {
  callbackURL: string;
  errorCallbackURL: string;
}

/** Relative, so the `crossDomain` plugin resolves both on `SITE_URL` and Better Auth's origin check refuses any other origin. */
export function googleCallbackUrls(returnTo: string | null | undefined): GoogleCallbackUrls {
  const callbackURL = verificationCallbackUrl(returnTo) ?? AFTER_AUTH_DEFAULT;
  return {
    callbackURL,
    errorCallbackURL: `/sign-in?${new URLSearchParams({ returnTo: callbackURL }).toString()}`,
  };
}
