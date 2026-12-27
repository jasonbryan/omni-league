/**
 * `Cross-Origin-Opener-Policy` cuts the window handle of a page on another site that opened the app, so it cannot navigate the tab
 * while the user is on Google's page. `same-origin`, not `same-origin-allow-popups`: no flow keeps the handle of a popup it opens.
 * The other two refuse framing everywhere, old browsers included. Netlify does not apply `netlify.toml` `[[headers]]` to edge-function
 * responses, so the handler sets them; `netlify.toml` and `scripts/serve-ssr.mjs` send the same values on static files.
 * Web-API-only: bundled into the Netlify edge function (ESLint enforces it for `src/server*.ts`).
 */
export const SECURITY_HEADERS = {
  'Content-Security-Policy': "frame-ancestors 'none'",
  'Cross-Origin-Opener-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
} as const;

/**
 * A copy of `response` with the security headers, replacing any value the route set. A copy, because a response's headers can be
 * immutable (`Response.redirect`).
 */
export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
