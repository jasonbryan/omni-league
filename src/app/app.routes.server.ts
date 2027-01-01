import { RenderMode, ServerRoute } from '@angular/ssr';

const CLIENT_SHELL_CACHE = 'public, max-age=0, must-revalidate';

export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },
  {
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
    path: 'invites/accept',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE, 'Referrer-Policy': 'no-referrer' },
  },
  {
    path: 'teams/join',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE, 'Referrer-Policy': 'no-referrer' },
  },
  {
    path: 'verify-email',
    renderMode: RenderMode.Client,
    headers: { 'Cache-Control': CLIENT_SHELL_CACHE, 'Referrer-Policy': 'no-referrer' },
  },
  {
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
    path: 'leagues',
    renderMode: RenderMode.Server,
    status: 301,
    headers: { 'Cache-Control': 'no-store' },
  },
  {
    path: 'programs',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    path: 'organizations/:orgSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    path: 'organizations/:orgSlug/sports/:sport',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    path: 'organizations/:orgSlug/leagues/:leagueSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    path: 'organizations/:orgSlug/leagues/:leagueSlug/seasons/:seasonSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    path: 'organizations/:orgSlug/tournaments/:tournamentSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
    path: 'organizations/:orgSlug/camps/:campSlug',
    renderMode: RenderMode.Server,
    headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' },
  },
  {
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
