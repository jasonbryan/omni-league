import { RenderMode, ServerRoute } from '@angular/ssr';

/** A Client route's shell names this build's content-hashed bundles, and a deploy deletes the previous build's. A shared cache that kept the shell would serve a blank page until it expired, so none does. */
const CLIENT_SHELL_CACHE = 'public, max-age=0, must-revalidate';

export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  {
    // Rendered in the browser only, so no auth code runs on the server.
    path: 'sign-up',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE },
  },
  {
    path: 'sign-in',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE },
  },
  {
    path: 'forgot-password',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE },
  },
  {
    // The link's token is a bearer secret: rendered in the browser only, with `Referrer-Policy: no-referrer` so no Referer carries the page's URL.
    // The token is in the fragment, which no request carries, and the page moves it to sessionStorage and out of the URL first.
    path: 'invites/accept',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE, 'Referrer-Policy': 'no-referrer' },
  },
  {
    // A team invite link's token is a bearer secret too, handled as the staff link above.
    path: 'teams/join',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE, 'Referrer-Policy': 'no-referrer' },
  },
  {
    // An email verification link's token is a bearer secret too, handled as the staff link above.
    path: 'verify-email',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE, 'Referrer-Policy': 'no-referrer' },
  },
  {
    // A password reset link's token is a bearer secret too, handled as the staff link above.
    path: 'reset-password',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE, 'Referrer-Policy': 'no-referrer' },
  },
  {
    path: 'app',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE },
  },
  {
    path: 'app/**',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE },
  },
  {
    // The engine sends the router's redirect to the programs page with this status. Its `Location` holds only the known parameters (`src/app/find/programs-location.ts`), and it is `no-store` all the same.
    path: 'leagues',
    renderMode: RenderMode.Server,
    status: 301,
    headers: { 'Cache-Control': 'no-store' },
  },
  {
    // `Netlify-Vary: query` from the handler (src/server-cache.ts) stores each `?q=`, `?sport=`, filter, and `?page=N` on its own. The HTML holds only the parsed
    // search, sport, and filters (from the standard lists) and the page number from the query result, never another parameter. A failed query replaces the Cache-Control with no-store (src/app/core/server-error-status.ts).
    path: 'programs',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    // A failed query replaces the Cache-Control with no-store (src/app/core/server-error-status.ts).
    path: 'organizations/:orgSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    // `Netlify-Vary: query` from the handler (src/server-cache.ts) stores each `?page=N` on its own. The HTML holds only the page number
    // from the query result, never the request's query string.
    path: 'organizations/:orgSlug/sports/:sport',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    // `Netlify-Vary: query` from the handler (src/server-cache.ts) stores each `?page=N` on its own. The HTML holds only the page number
    // from the query result, never the request's query string.
    path: 'organizations/:orgSlug/leagues/:leagueSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    // The HTML holds nothing of the query string.
    path: 'organizations/:orgSlug/leagues/:leagueSlug/seasons/:seasonSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    // The HTML holds nothing of the query string.
    path: 'organizations/:orgSlug/tournaments/:tournamentSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    // The HTML holds nothing of the query string.
    path: 'organizations/:orgSlug/camps/:campSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    // The HTML holds nothing of the query string.
    path: 'organizations/:orgSlug/training/:trainingSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    path: '**',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
];
