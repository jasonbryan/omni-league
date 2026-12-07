export const AFTER_AUTH_DEFAULT = '/app';

const PLACEHOLDER_ORIGIN = 'https://return-to.invalid';

function namesAnotherHost(path: string): boolean {
  return path.startsWith('//') || path.startsWith('/\\');
}

/**
 * The URL parser drops tabs and newlines and turns `\` into `/`, so the checks run on the raw input and again on the parsed result:
 * dot segments (`/..//evil.example`, `/%2e%2e//…`, `/./\…`) parse to `//evil.example`, which becomes `/`.
 */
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

// The public home has nothing for a signed-in user.
function isPublicHome(validPath: string): boolean {
  return new URL(validPath, PLACEHOLDER_ORIGIN).pathname === '/';
}

// The link's text is its URL, so a caller's long `callbackURL` would put that text in mail to any
// address.
export const MAX_LINK_RETURN_TO_LENGTH = 512;

/**
 * `crossDomain` has made a relative `callbackURL` absolute on `SITE_URL`, so the path is taken back
 * from a value on that origin only. Another origin, a path that fails the rule, and the public home
 * give `null`, which leaves `returnTo` out of the link.
 */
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

/**
 * The emailed link opens the app's page, not Better Auth's `url`: the token goes in the fragment,
 * which no request, server log, or `Referer` carries.
 */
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

/**
 * As `verificationLink`. Better Auth keeps the reset request's `redirectTo` as given, so a relative
 * path is resolved on `SITE_URL` before the same rule.
 */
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
