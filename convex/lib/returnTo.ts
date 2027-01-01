export const AFTER_AUTH_DEFAULT = '/app';

const PLACEHOLDER_ORIGIN = 'https://return-to.invalid';

function namesAnotherHost(path: string): boolean {
  return path.startsWith('//') || path.startsWith('/\\');
}

export function safeReturnTo(raw: string): string {
  return validReturnTo(raw) ?? '/';
}

function validReturnTo(raw: string): string | null {
  if (!raw.startsWith('/') || namesAnotherHost(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, PLACEHOLDER_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PLACEHOLDER_ORIGIN || namesAnotherHost(url.pathname)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function returnToOrApp(returnTo: string | null | undefined): string {
  if (returnTo === null || returnTo === undefined) return AFTER_AUTH_DEFAULT;
  const valid = validReturnTo(returnTo);
  return valid === null || isPublicHome(valid) ? AFTER_AUTH_DEFAULT : valid;
}

function isPublicHome(validPath: string): boolean {
  return new URL(validPath, PLACEHOLDER_ORIGIN).pathname === '/';
}

export const MAX_LINK_RETURN_TO_LENGTH = 512;

export function linkReturnTo(callbackURL: string | null, siteUrl: string): string | null {
  if (callbackURL === null) return null;
  let parsed: URL;
  let site: URL;
  try {
    parsed = new URL(callbackURL);
    site = new URL(siteUrl);
  } catch {
    return null;
  }
  if (parsed.origin !== site.origin) return null;
  const valid = validReturnTo(`${parsed.pathname}${parsed.search}${parsed.hash}`);
  if (valid === null || isPublicHome(valid)) return null;
  return valid.length > MAX_LINK_RETURN_TO_LENGTH ? null : valid;
}

function callbackUrlOf(url: string): string | null {
  try {
    return new URL(url).searchParams.get('callbackURL');
  } catch {
    return null;
  }
}

export function verificationLink({
  siteUrl,
  token,
  url,
}: {
  siteUrl: string;
  token: string;
  url: string;
}): string {
  return appLink('/verify-email', {
    siteUrl,
    token,
    returnTo: linkReturnTo(callbackUrlOf(url), siteUrl),
  });
}

export function resetPasswordLink({
  siteUrl,
  token,
  url,
}: {
  siteUrl: string;
  token: string;
  url: string;
}): string {
  const callbackURL = callbackUrlOf(url);
  const absolute = callbackURL ? absoluteOn(callbackURL, siteUrl) : null;
  return appLink('/reset-password', { siteUrl, token, returnTo: linkReturnTo(absolute, siteUrl) });
}

function absoluteOn(value: string, siteUrl: string): string | null {
  try {
    return new URL(value, siteUrl).toString();
  } catch {
    return null;
  }
}

function appLink(
  path: string,
  { siteUrl, token, returnTo }: { siteUrl: string; token: string; returnTo: string | null },
): string {
  const link = new URL(path, siteUrl);
  if (returnTo !== null) link.searchParams.set('returnTo', returnTo);
  link.hash = token;
  return link.toString();
}
