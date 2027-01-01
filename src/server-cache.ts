export const NETLIFY_VARY = 'Netlify-Vary';

export function withQueryCacheKey(response: Response): Response {
  if (response.headers.has(NETLIFY_VARY)) return response;
  const headers = new Headers(response.headers);
  headers.set(NETLIFY_VARY, 'query');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
