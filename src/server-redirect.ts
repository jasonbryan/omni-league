import { notFoundResponse } from './server-error-response';

const LEADING_SLASHES = /^[/\\]+/;

export function leadingSlashesRedirect(url: URL): Response | null {
  if (!/^[/\\]{2}/.test(url.pathname)) return null;
  const location = url.pathname.replace(LEADING_SLASHES, '/') + url.search;
  return new Response(null, {
    status: 301,
    headers: { Location: location, 'Cache-Control': 'no-store' },
  });
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function withSafeRedirect(response: Response, requestUrl: URL): Response {
  const location = response.headers.get('Location');
  if (location === null) return response;
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  if (REDIRECT_STATUSES.has(response.status)) {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  void response.body?.cancel();
  let target: URL;
  try {
    target = new URL(location, requestUrl);
  } catch {
    return notFoundResponse();
  }
  headers.set('Location', target.pathname.replace(LEADING_SLASHES, '/') + target.search);
  headers.delete('Content-Length');
  return new Response(null, { status: 302, headers });
}
