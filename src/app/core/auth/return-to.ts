import { AFTER_AUTH_DEFAULT, returnToOrApp } from '../../../../convex/lib/returnTo';

export { AFTER_AUTH_DEFAULT, returnToOrApp, safeReturnTo } from '../../../../convex/lib/returnTo';

function refusedByBetterAuth(path: string): boolean {
  const pathOnly = path.split(/[?#]/, 1)[0] ?? '';
  return path.includes('\\') || /%2f|%5c/i.test(pathOnly);
}

export function verificationCallbackUrl(returnTo: string | null | undefined): string | undefined {
  const path = returnToOrApp(returnTo);
  return refusedByBetterAuth(path) ? undefined : path;
}

export interface GoogleCallbackUrls {
  callbackURL: string;
  errorCallbackURL: string;
}

export function googleCallbackUrls(returnTo: string | null | undefined): GoogleCallbackUrls {
  const callbackURL = verificationCallbackUrl(returnTo) ?? AFTER_AUTH_DEFAULT;
  return {
    callbackURL,
    errorCallbackURL: `/sign-in?${new URLSearchParams({ returnTo: callbackURL }).toString()}`,
  };
}
