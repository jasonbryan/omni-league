declare global {
  const __NOINDEX__: boolean;
}

export const NOINDEX_BUILD: boolean = typeof __NOINDEX__ !== 'undefined' && __NOINDEX__;

export function withNoindex(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
