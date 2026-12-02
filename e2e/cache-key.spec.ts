import { randomUUID } from 'node:crypto';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { cameFromNetlify } from './support/netlify-host';
import { rawGet } from './support/raw-get';
import { seedTenantWithCamps } from './support/camp';
import { seedPublishedTraining } from './support/training';
import { RAW_HTTP } from './support/raw-http';
import {
  dateFromToday,
  numberedLocations,
  numberedSeasons,
  seedSeasons,
  seedTenant,
} from './support/tenant';

/**
 * Paths the edge function answers (server and client routes), one per route kind. Add one for every
 * new server route, with a sample value for each parameter.
 */
const EDGE_PATHS = [
  '/this-page-does-not-exist',
  '/app/x',
  '/app',
  '/leagues',
  '/programs',
  '/organizations/cache-key-sample',
  '/organizations/cache-key-sample/sports/soccer',
  '/organizations/cache-key-sample/leagues/cache-key-sample',
  '/organizations/cache-key-sample/leagues/cache-key-sample/seasons/cache-key-sample',
  '/organizations/cache-key-sample/tournaments/cache-key-sample',
  '/organizations/cache-key-sample/camps/cache-key-sample',
  '/organizations/cache-key-sample/training/cache-key-sample',
  '/sign-up',
  '/sign-in',
];
const STATIC_PATHS = ['/'];

function sharedCacheable(cacheControl: string | undefined): boolean {
  return !!cacheControl && !/\b(?:no-store|private)\b/i.test(cacheControl);
}

const canary = (): string => `ott${randomUUID().replaceAll('-', '')}`;

test.describe('query strings and the CDN', () => {
  test(
    'no response holds the request query string; edge responses vary by query',
    RAW_HTTP,
    async () => {
      for (const path of [...EDGE_PATHS, ...STATIC_PATHS]) {
        const token = canary();
        // `q` is the find page's search, so its HTML holds the parsed value, and the `/leagues` redirect's `Location` does; every other parameter stays out.
        const param = path === '/leagues' || path === '/programs' ? 'r' : 'q';
        const response = await rawGet(`${path}?ott=${token}&${param}=${token}x`);
        expect(response.status, path).toBeLessThan(500);
        expect(response.body, path).not.toContain(token);
        expect(response.headers.location ?? '', path).not.toContain(token);
        // Netlify passes `Netlify-Vary` on to the client.
        if (EDGE_PATHS.includes(path)) {
          expect(response.headers['netlify-vary'], path).toBe('query');
        }
      }
    },
  );

  test(
    'the invite pages and the app pages answer with the Client shell, and the invite pages send no referrer',
    RAW_HTTP,
    async () => {
      for (const path of ['/invites/accept', '/teams/join', '/app', '/app/account']) {
        const response = await rawGet(path);
        expect(response.status, path).toBe(200);
        expect(response.body, path).toContain('<app-root></app-root>');
        expect(response.body, path).not.toContain('ng-server-context');
        // Netlify removes the spaces after the commas.
        expect(response.headers['cache-control']?.replace(/\s+/g, ''), path).toBe(
          'public,max-age=0,must-revalidate',
        );
        expect(response.headers['referrer-policy'], path).toBe(
          path === '/invites/accept' || path === '/teams/join' ? 'no-referrer' : undefined,
        );
      }
    },
  );

  // On a preview, the first request stores the page, and the next ones with another query string,
  // or none, must not get the first one's value.
  test(
    'a request never gets the body or Location of a request with another query string',
    RAW_HTTP,
    async () => {
      const unique = `/cache-key-${randomUUID()}`;
      const [a, b] = [canary(), canary()];
      for (const path of [
        unique,
        '/programs',
        `/app${unique}`,
        `/organizations${unique}`,
        `/organizations${unique}/sports/soccer`,
        `/organizations${unique}/leagues/sample`,
        `/organizations${unique}/leagues/sample/seasons/sample`,
        `/organizations${unique}/tournaments/sample`,
        `/organizations${unique}/camps/sample`,
        `/organizations${unique}/training/sample`,
        `/sign-up`,
        `/sign-in`,
      ]) {
        const first = await rawGet(`${path}?token=${a}`);
        expect(sharedCacheable(first.headers['cache-control']), path).toBe(true);
        await rawGet(`${path}?token=${a}`);
        for (const query of [`?token=${b}`, '']) {
          const later = await rawGet(`${path}${query}`);
          expect(later.status, `${path}${query}`).toBe(first.status);
          expect(later.body, `${path}${query}`).not.toContain(a);
        }
      }

      const redirect = `/${unique}/x`;
      const normalized = `${unique}//`;
      const first = await rawGet(`${redirect}?token=${a}`);
      // Netlify merges the repeated slashes before the handler, so both paths get the stored 404 of the collapsed path.
      if (cameFromNetlify(first)) {
        for (const path of [redirect, normalized]) {
          for (const query of [`?token=${a}`, `?token=${a}`, `?token=${b}`, '']) {
            const response = await rawGet(`${path}${query}`);
            expect(response.status, `${path}${query}`).toBe(404);
            expect(response.location, `${path}${query}`).toBeUndefined();
            expect(response.body, `${path}${query}`).not.toContain(a);
          }
        }
        return;
      }
      expect(first.status).toBe(301);
      expect(first.headers['cache-control']).toBe('no-store');
      expect(first.location).toBe(`${unique}/x?token=${a}`);
      for (const query of [`?token=${b}`, '']) {
        const later = await rawGet(`${redirect}${query}`);
        expect(later.status, query).toBe(301);
        expect(later.location, query).toBe(`${unique}/x${query}`);
      }

      // The router normalizes `/x//` to `/x/`, and the engine redirects there.
      for (const query of [`?token=${a}`, `?token=${a}`, `?token=${b}`, '']) {
        const response = await rawGet(`${normalized}${query}`);
        expect(response.status, query).toBe(302);
        expect(response.headers['cache-control'], query).toBe('no-store');
        expect(response.location, query).toBe(`${unique}/${query}`);
      }
    },
  );

  test(
    'the /leagues redirect: each request gets its own Location, built from the known parameters, and none is stored',
    RAW_HTTP,
    async () => {
      const [a, b, other] = [canary(), canary(), canary()];
      const samples: [string, string][] = [
        [`/leagues?q=${a}&utm_source=${other}`, `/programs?type=league&q=${a}`],
        [`/leagues?q=${b}`, `/programs?type=league&q=${b}`],
        ['/leagues', '/programs?type=league'],
        [`/leagues?sport=soccer&ott=${other}`, '/programs?type=league&sport=soccer'],
        [`/leagues?sport=${other}&page=${other}`, '/programs?type=league'],
        [`/leagues?q=${a}&q=${other}&page=2`, `/programs?type=league&q=${a}&page=2`],
      ];
      for (const path of [...samples, ...samples].map(([sample]) => sample)) {
        const expected = samples.find(([sample]) => sample === path)![1];
        const response = await rawGet(path);
        expect(response.status, path).toBe(301);
        expect(response.location, path).toBe(expected);
        expect(response.headers['cache-control'], path).toBe('no-store');
        expect(response.headers['netlify-vary'], path).toBe('query');
        expect(`${response.body}${JSON.stringify(response.headers)}`, path).not.toContain(other);
      }
    },
  );

  test(
    'the programs page: each type, sport, and ?q gets its own HTML, and another parameter never reaches the response',
    RAW_HTTP,
    async () => {
      const [a, other] = [canary(), canary()];
      const current = (body: string) => {
        const types =
          /<nav\b[^>]*aria-label="Program type"[^>]*>([\s\S]*?)<\/nav>/.exec(body)?.[1] ?? '';
        return /<a\b[^>]*aria-current="page"[^>]*>\s*([^<]*?)\s*<\/a>/.exec(types)?.[1];
      };
      const withType = await rawGet(`/programs?type=tournament&q=${a}&utm_source=${other}`);
      expect(withType.status).toBe(200);
      expect(sharedCacheable(withType.headers['cache-control'])).toBe(true);
      expect(withType.body).toContain(a);
      expect(withType.body).not.toContain(other);
      expect(current(withType.body)).toBe('Tournaments');
      await rawGet(`/programs?type=tournament&q=${a}&utm_source=${other}`);
      for (const [query, chip] of [
        [`?q=${a}`, 'All'],
        ['?type=league', 'Leagues'],
        ['?type=tournament', 'Tournaments'],
        ['', 'All'],
      ]) {
        const later = await rawGet(`/programs${query}`);
        expect(later.status, query).toBe(200);
        expect(current(later.body), query).toBe(chip);
        expect(later.body, query).not.toContain(other);
      }
    },
  );

  test(
    'the find page: each ?q gets its own HTML, and another parameter never reaches the response',
    RAW_HTTP,
    async () => {
      const [a, b, other] = [canary(), canary(), canary()];
      const first = await rawGet(`/programs?q=${a}&utm_source=${other}`);
      expect(first.status).toBe(200);
      expect(sharedCacheable(first.headers['cache-control'])).toBe(true);
      expect(first.body).toContain(a);
      expect(first.body).not.toContain(other);
      await rawGet(`/programs?q=${a}&utm_source=${other}`);
      for (const query of [`?q=${b}`, '']) {
        const later = await rawGet(`/programs${query}`);
        expect(later.status, query).toBe(200);
        expect(later.body, query).not.toContain(a);
        expect(later.body, query).not.toContain(other);
      }
      const second = await rawGet(`/programs?q=${b}`);
      expect(second.body).toContain(b);
    },
  );

  test(
    'the find page by sport: a canary as the sport, a filter, or an unknown level never reaches the response, and each sport gets its own HTML',
    RAW_HTTP,
    async () => {
      const current = (body: string) => {
        const sports = /<nav\b[^>]*aria-label="Sport"[^>]*>([\s\S]*?)<\/nav>/.exec(body)?.[1] ?? '';
        return /<a\b[^>]*aria-current="page"[^>]*>\s*([^<]*?)\s*<\/a>/.exec(sports)?.[1];
      };
      for (const sample of [
        (c: string) => `?sport=${c}`,
        (c: string) => `?sport=soccer&age=${c}`,
        (c: string) => `?sport=soccer&gender=${c}&level=${c}&format=${c}&page=${c}`,
        (c: string) => `?sport=soccer&sport=${c}`,
        (c: string) => `?q=a&sport=soccer&age=u10&age=${c}`,
        (c: string) => `?type=${c}`,
        (c: string) => `?type=league&type=${c}`,
        (c: string) => `?type=${c}&q=a&sport=soccer`,
      ]) {
        const token = canary();
        const response = await rawGet(`/programs${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
        expect(response.headers['netlify-vary'], sample(token)).toBe('query');
        expect(sharedCacheable(response.headers['cache-control']), sample(token)).toBe(true);
      }
      const soccer = await rawGet('/programs?sport=soccer');
      const softball = await rawGet('/programs?sport=softball&level=bb');
      expect(current(soccer.body)).toBe('Soccer');
      expect(current(softball.body)).toBe('Softball');
      expect(softball.body).not.toContain('level=bb');
      expect(softball.body).not.toContain('level%3Dbb');
      const back = await rawGet('/programs?sport=soccer');
      expect(current(back.body)).toBe('Soccer');
    },
  );

  test(
    'the find page without a search: ?page=<canary> and ?page=2&page=<canary> read as page 1 and never reach the response',
    RAW_HTTP,
    async () => {
      // The list holds every organization with a published league, whatever else has run, so the
      // test seeds enough for a page 2. `seed:demo` lists 6 (7 organizations, one without a league)
      // and the page holds 5.
      if (remoteBaseUrl === undefined) {
        for (let i = 1; i <= 6; i++) {
          await seedTenant({
            name: 'E2E Cache Key Find',
            locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
            leagues: [{ name: 'Find League', sport: 'soccer', locations: ['Alpha Field'] }],
          });
        }
      }
      // The canonical falls back to page 1 when the render has no result, so a body with no list
      // would pass.
      const listsOrganizations = (body: string) => /\d+–\d+ of \d+/.test(body);

      const second = await rawGet('/programs?page=2');
      expect(second.status).toBe(200);
      expect(canonicalOf(second.body)).toBe(`${ORIGIN}/programs?page=2`);

      for (const sample of [(c: string) => `?page=${c}`, (c: string) => `?page=2&page=${c}`]) {
        const token = canary();
        const response = await rawGet(`/programs${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
        expect(response.headers['netlify-vary'], sample(token)).toBe('query');
        expect(sharedCacheable(response.headers['cache-control']), sample(token)).toBe(true);
        expect(listsOrganizations(response.body), sample(token)).toBe(true);
        expect(canonicalOf(response.body), sample(token)).toBe(`${ORIGIN}/programs`);
      }
    },
  );

  // The public league page reads `?page=N`, the one query parameter whose value the HTML may hold
  // (as an integer from the query result). Nothing else of the query string may: not the canary in
  // `?page=<canary>` (which reads as page 1), nor one beside a valid `page`.
  test(
    'the league page: ?page=<canary> and ?page=2&page=<canary> read as page 1 and never reach the response',
    RAW_HTTP,
    async () => {
      // On a preview the demo league has the published seasons `seed:demo` gives it; locally the
      // test seeds a league with 7.
      let path = '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s';
      if (remoteBaseUrl === undefined) {
        const tenant = await seedTenant({
          name: 'E2E Cache Key League',
          locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
          leagues: [
            { name: 'Cache Key League', sport: 'beachVolleyball', locations: ['Alpha Field'] },
          ],
        });
        await seedSeasons(tenant, 'cache-key-league', numberedSeasons(7));
        path = `${tenant.path}/leagues/cache-key-league`;
      }
      const first = await rawGet(path);
      expect(first.status).toBe(200);
      expect(first.headers['netlify-vary']).toBe('query');
      expect(sharedCacheable(first.headers['cache-control'])).toBe(true);

      for (const sample of [(c: string) => `?page=${c}`, (c: string) => `?page=2&page=${c}`]) {
        const token = canary();
        const response = await rawGet(`${path}${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
        expect(response.headers['netlify-vary'], sample(token)).toBe('query');
        const names = (body: string) =>
          [...body.matchAll(/<h3\b[^>]*>\s*(?:<a\b[^>]*>)?([^<]*)/g)].map(([, name]) =>
            name.trim(),
          );
        expect(names(response.body), sample(token)).toEqual(names(first.body));
      }
    },
  );

  test(
    'the sport view: ?page=<canary> and ?page=2&page=<canary> read as page 1 and never reach the response',
    RAW_HTTP,
    async () => {
      let path = '/organizations/gulf-coast-sport-social/sports/soccer';
      if (remoteBaseUrl === undefined) {
        const tenant = await seedTenant({
          name: 'E2E Cache Key Sport',
          locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
          leagues: Array.from({ length: 7 }, (_, i) => ({
            name: `Soccer League ${i + 1}`,
            sport: 'soccer' as const,
            locations: ['Alpha Field'],
          })),
        });
        path = `${tenant.path}/sports/soccer`;
      }
      const first = await rawGet(path);
      expect(first.status).toBe(200);
      expect(first.headers['netlify-vary']).toBe('query');
      expect(sharedCacheable(first.headers['cache-control'])).toBe(true);

      for (const sample of [
        (c: string) => `?page=${c}`,
        (c: string) => `?page=2&page=${c}`,
        (c: string) => `?sport=${c}`,
      ]) {
        const token = canary();
        const response = await rawGet(`${path}${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
        expect(response.headers['netlify-vary'], sample(token)).toBe('query');
        const names = (body: string) =>
          [...body.matchAll(/<h3\b[^>]*>\s*(?:<a\b[^>]*>)?([^<]*)/g)].map(([, name]) =>
            name.trim(),
          );
        expect(names(response.body), sample(token)).toEqual(names(first.body));
      }
    },
  );

  // Locally only: a preview needs a league with more than 5 published seasons.
  test(
    'a request for one page never gets the body of a request for another',
    RAW_HTTP,
    async () => {
      test.skip(
        remoteBaseUrl !== undefined,
        'E2E_BASE_URL is set: no local Convex backend to seed',
      );
      const tenant = await seedTenant({
        name: 'E2E Cache Key Pages',
        locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
        leagues: [{ name: 'Pages League', sport: 'beachVolleyball', locations: ['Alpha Field'] }],
      });
      await seedSeasons(tenant, 'pages-league', numberedSeasons(12));
      const path = `${tenant.path}/leagues/pages-league`;
      // The league page's h3 also name its locations.
      const names = (body: string) =>
        [...body.matchAll(/<h3\b[^>]*>\s*(?:<a\b[^>]*>)?(Season [^<]*)/g)].map(([, name]) =>
          name.trim(),
        );
      const expected: Record<string, string[]> = {
        '?page=2': ['Season 07', 'Season 06', 'Season 05', 'Season 04', 'Season 03'],
        '?page=3': ['Season 02', 'Season 01'],
        '?page=2&page=3': ['Season 12', 'Season 11', 'Season 10', 'Season 09', 'Season 08'],
        '': ['Season 12', 'Season 11', 'Season 10', 'Season 09', 'Season 08'],
      };
      const pageTwoFirstThenOthers = [
        '?page=2',
        '?page=2',
        '?page=3',
        '?page=2&page=3',
        '',
        '?page=2',
      ];
      for (const query of pageTwoFirstThenOthers) {
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        expect(names(response.body), query).toEqual(expected[query]);
      }
    },
  );

  test(
    'the season page: no query string value reaches the response, and every query string gets the same page',
    RAW_HTTP,
    async () => {
      // On a preview the demo league has the published season `upcoming-season`; locally the test seeds
      // one.
      let path =
        '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s/seasons/upcoming-season';
      if (remoteBaseUrl === undefined) {
        const tenant = await seedTenant({
          name: 'E2E Cache Key Season',
          locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
          leagues: [
            { name: 'Cache Key League', sport: 'beachVolleyball', locations: ['Alpha Field'] },
          ],
        });
        await seedSeasons(tenant, 'cache-key-league', numberedSeasons(1));
        path = `${tenant.path}/leagues/cache-key-league/seasons/season-01`;
      }
      const first = await rawGet(path);
      expect(first.status).toBe(200);
      expect(first.headers['netlify-vary']).toBe('query');
      expect(sharedCacheable(first.headers['cache-control'])).toBe(true);

      for (const sample of [
        (c: string) => `?ott=${c}`,
        (c: string) => `?page=2&q=${c}`,
        (c: string) => `?seasonSlug=${c}`,
        (c: string) => `?page=${c}`,
        (c: string) => `?page=2&page=${c}`,
      ]) {
        const token = canary();
        const response = await rawGet(`${path}${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
        expect(response.headers['netlify-vary'], sample(token)).toBe('query');
        const h1 = (body: string) => /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(body)?.[1]?.trim();
        expect(h1(response.body), sample(token)).toBe(h1(first.body));
        const teams = (body: string) =>
          /<section\b[^>]*id="teams"[^>]*>[\s\S]*?<\/section>/.exec(body)?.[0];
        expect(teams(response.body), sample(token)).toBe(teams(first.body));
      }
    },
  );
});

const PUBLIC_PAGE_CACHE = 'public,max-age=0,s-maxage=60,stale-while-revalidate=300';
const ORIGIN = new URL(baseURL).origin;

const rowIdsOf = (body: string, kind: 'league' | 'location' | 'tournament' | 'camp' | 'training') =>
  [...body.matchAll(new RegExp(`\\sid="(${kind}-\\d+)"`, 'g'))].map(([, id]) => id);
const canonicalOf = (body: string) => {
  const tag = /<link\b[^>]*\brel="canonical"[^>]*>/.exec(body)?.[0] ?? '';
  return /\bhref="([^"]*)"/.exec(tag)?.[1]?.replaceAll('&amp;', '&');
};
const rowIds = (
  kind: 'league' | 'location' | 'tournament' | 'camp' | 'training',
  from: number,
  to: number,
) => Array.from({ length: to - from + 1 }, (_, i) => `${kind}-${from + i}`);

/**
 * On a preview, Confluence Sport & Social from `seed:demo` (26 leagues, 14 locations; soccer has 8
 * leagues and 7 locations). Locally, a tenant seeded with the same counts.
 */
async function pagedOrganization(): Promise<string> {
  if (remoteBaseUrl !== undefined) return '/organizations/confluence-sport-social';
  const locations = numberedLocations(14);
  const tenant = await seedTenant({
    name: 'E2E Cache Key Organization Pages',
    locations,
    leagues: Array.from({ length: 26 }, (_, i) => ({
      name: `League ${String(i + 1).padStart(2, '0')}`,
      sport: i < 8 ? ('soccer' as const) : ('softball' as const),
      locations: [locations[i < 8 ? i % 7 : 7 + (i % 7)].name],
    })),
  });
  return tenant.path;
}

test.describe('numbered pages of the organization page and the sport view', () => {
  test(
    'the organization page: a page that is not valid or past the last renders page 1, cacheable, with no Location and none of the value',
    RAW_HTTP,
    async () => {
      const path = await pagedOrganization();
      for (const query of [
        '?leagues=0',
        '?leagues=7',
        '?leagues=41',
        '?leagues=2.5',
        '?leagues=02',
        '?leagues=abc',
        '?leagues=',
        '?leagues=2&leagues=3',
      ]) {
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        expect(response.headers['cache-control']?.replace(/\s+/g, ''), query).toBe(
          PUBLIC_PAGE_CACHE,
        );
        expect(response.headers.location, query).toBeUndefined();
        expect(response.headers['netlify-vary'], query).toBe('query');
        expect(rowIdsOf(response.body, 'league'), query).toEqual(rowIds('league', 1, 5));
        expect(canonicalOf(response.body), query).toBe(`${ORIGIN}${path}`);
        if (query !== '?leagues=') {
          const raw = query.slice(1);
          expect(response.body, query).not.toContain(raw);
          expect(response.body, query).not.toContain(raw.replaceAll('&', '&amp;'));
        }
      }
      for (const sample of [
        (c: string) => `?leagues=${c}`,
        (c: string) => `?leagues=2&leagues=${c}`,
      ]) {
        const token = canary();
        const response = await rawGet(`${path}${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
        expect(rowIdsOf(response.body, 'league'), sample(token)).toEqual(rowIds('league', 1, 5));
      }
    },
  );

  test(
    'the organization page: a request for one leagues page never gets the body of a request for another',
    RAW_HTTP,
    async () => {
      const path = await pagedOrganization();
      const expected: Record<string, string[]> = {
        '?leagues=2': rowIds('league', 6, 10),
        '?leagues=3': rowIds('league', 11, 15),
        '?leagues=2&leagues=3': rowIds('league', 1, 5),
        '': rowIds('league', 1, 5),
      };
      for (const query of [
        '?leagues=2',
        '?leagues=2',
        '?leagues=3',
        '?leagues=2&leagues=3',
        '',
        '?leagues=2',
      ]) {
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        expect(rowIdsOf(response.body, 'league'), query).toEqual(expected[query]);
      }
    },
  );

  test(
    'the sport view: a locations page that is not valid renders page 1 with no Location, and ?locations=2 holds the last 2 of 7',
    RAW_HTTP,
    async () => {
      const path = `${await pagedOrganization()}/sports/soccer`;
      const lastTwo =
        remoteBaseUrl === undefined
          ? ['Location 06', 'Location 07']
          : ['Mallard Point Park', 'Sunrise Ridge Turf'];
      const second = await rawGet(`${path}?locations=2`);
      expect(second.status).toBe(200);
      expect(rowIdsOf(second.body, 'location')).toEqual(['location-6', 'location-7']);
      const locations =
        /<section\b[^>]*\bid="locations"[^>]*>([\s\S]*?)<\/section>/.exec(second.body)?.[1] ?? '';
      expect(
        [...locations.matchAll(/<h3\b[^>]*>\s*([^<]*)/g)].map(([, name]) => name.trim()),
      ).toEqual(lastTwo);
      expect(locations).toMatch(/>\s*6–7 of 7\s*<span\b[^>]*>\s*locations\s*<\/span>/);
      expect(canonicalOf(second.body)).toBe(`${ORIGIN}${path}?locations=2`);

      for (const query of ['?locations=0', '?locations=abc', '?locations=2&locations=3']) {
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        expect(response.headers.location, query).toBeUndefined();
        expect(response.headers['netlify-vary'], query).toBe('query');
        expect(rowIdsOf(response.body, 'location'), query).toEqual(rowIds('location', 1, 5));
        expect(canonicalOf(response.body), query).toBe(`${ORIGIN}${path}`);
      }
      for (const sample of [
        (c: string) => `?locations=${c}`,
        (c: string) => `?locations=2&locations=${c}`,
      ]) {
        const token = canary();
        const response = await rawGet(`${path}${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
      }
    },
  );
});

test.describe('the tournaments page of the organization page', () => {
  test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

  async function sevenTournaments(): Promise<string> {
    const location = { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' };
    const tenant = await seedTenant({
      name: 'E2E Cache Key Tournaments',
      locations: [location],
      leagues: [{ name: 'Alpha League', sport: 'soccer', locations: [location.name] }],
      tournaments: Array.from({ length: 7 }, (_, i) => ({
        name: `Open ${i + 1}`,
        slug: `open-${i + 1}`,
        locations: [location.name],
        startDate: dateFromToday(20 + i),
        endDate: dateFromToday(20 + i),
        registrationDeadline: dateFromToday(10),
      })),
    });
    return tenant.path;
  }

  test(
    'a page that is not valid or past the last renders page 1, cacheable, with no Location and none of the value; ?tournamentsPage=2 holds the last 2 and never gets another page’s body',
    RAW_HTTP,
    async () => {
      const path = await sevenTournaments();
      for (const query of [
        '?tournamentsPage=0',
        '?tournamentsPage=3',
        '?tournamentsPage=2.5',
        '?tournamentsPage=abc',
        '?tournamentsPage=2&tournamentsPage=3',
      ]) {
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        expect(response.headers['cache-control']?.replace(/\s+/g, ''), query).toBe(
          PUBLIC_PAGE_CACHE,
        );
        expect(response.headers.location, query).toBeUndefined();
        expect(response.headers['netlify-vary'], query).toBe('query');
        expect(rowIdsOf(response.body, 'tournament'), query).toEqual(rowIds('tournament', 1, 5));
        expect(canonicalOf(response.body), query).toBe(`${ORIGIN}${path}`);
        expect(response.body, query).not.toContain(query.slice(1));
      }
      for (const sample of [
        (c: string) => `?tournamentsPage=${c}`,
        (c: string) => `?tournamentsPage=2&tournamentsPage=${c}`,
      ]) {
        const token = canary();
        const response = await rawGet(`${path}${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
      }

      const expected: Record<string, string[]> = {
        '?tournamentsPage=2': ['tournament-6', 'tournament-7'],
        '': rowIds('tournament', 1, 5),
      };
      for (const query of ['?tournamentsPage=2', '', '?tournamentsPage=2', '']) {
        const response = await rawGet(`${path}${query}`);
        expect(rowIdsOf(response.body, 'tournament'), query).toEqual(expected[query]);
      }
      const second = await rawGet(`${path}?tournamentsPage=2`);
      expect(canonicalOf(second.body)).toBe(`${ORIGIN}${path}?tournamentsPage=2`);
    },
  );
});

test.describe('the camps page of the organization page', () => {
  test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

  async function sevenCamps(): Promise<string> {
    const location = { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' };
    const tenant = await seedTenantWithCamps(
      {
        name: 'E2E Cache Key Camps',
        locations: [location],
        leagues: [{ name: 'Alpha League', sport: 'soccer', locations: [location.name] }],
      },
      Array.from({ length: 7 }, (_, i) => ({
        name: `Camp ${i + 1}`,
        slug: `camp-${i + 1}`,
        locations: [location.name],
        minimumAge: 9,
        maximumAge: 14,
        sessions: [
          {
            name: 'Week 1',
            startDate: dateFromToday(20 + i),
            endDate: dateFromToday(24 + i),
            places: 20,
            registrationDeadline: dateFromToday(10),
          },
        ],
      })),
    );
    return tenant.path;
  }

  test(
    'a page that is not valid or past the last renders page 1, cacheable, with no Location and none of the value; ?campsPage=2 holds the last 2 and never gets another page’s body',
    RAW_HTTP,
    async () => {
      const path = await sevenCamps();
      for (const query of [
        '?campsPage=0',
        '?campsPage=3',
        '?campsPage=2.5',
        '?campsPage=abc',
        '?campsPage=2&campsPage=3',
      ]) {
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        expect(response.headers['cache-control']?.replace(/\s+/g, ''), query).toBe(
          PUBLIC_PAGE_CACHE,
        );
        expect(response.headers.location, query).toBeUndefined();
        expect(response.headers['netlify-vary'], query).toBe('query');
        expect(rowIdsOf(response.body, 'camp'), query).toEqual(rowIds('camp', 1, 5));
        expect(canonicalOf(response.body), query).toBe(`${ORIGIN}${path}`);
        expect(response.body, query).not.toContain(query.slice(1));
      }
      for (const sample of [
        (c: string) => `?campsPage=${c}`,
        (c: string) => `?campsPage=2&campsPage=${c}`,
      ]) {
        const token = canary();
        const response = await rawGet(`${path}${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
      }

      const expected: Record<string, string[]> = {
        '?campsPage=2': ['camp-6', 'camp-7'],
        '': rowIds('camp', 1, 5),
      };
      for (const query of ['?campsPage=2', '', '?campsPage=2', '']) {
        const response = await rawGet(`${path}${query}`);
        expect(rowIdsOf(response.body, 'camp'), query).toEqual(expected[query]);
      }
      const second = await rawGet(`${path}?campsPage=2`);
      expect(canonicalOf(second.body)).toBe(`${ORIGIN}${path}?campsPage=2`);
    },
  );
});

test.describe('the training page of the organization page', () => {
  test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

  async function sevenTrainingPrograms(): Promise<string> {
    const location = { name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' };
    const tenant = await seedTenant({
      name: 'E2E Cache Key Training',
      locations: [location],
      leagues: [{ name: 'Alpha League', sport: 'soccer', locations: [location.name] }],
    });
    for (let i = 0; i < 7; i++) {
      const firstDate = dateFromToday(20 + i);
      await seedPublishedTraining(tenant, {
        name: `Clinic ${i + 1}`,
        slug: `clinic-${i + 1}`,
        locations: [location.name],
        coachName: 'Dana Ruiz',
        classes: {
          weekday: new Date(`${firstDate}T00:00:00Z`).getUTCDay(),
          startTime: '18:00',
          endTime: '19:00',
          firstDate,
          weeks: 2,
          registrationDeadline: dateFromToday(10),
        },
      });
    }
    return tenant.path;
  }

  test(
    'a page that is not valid or past the last renders page 1, cacheable, with no Location and none of the value; ?trainingPage=2 holds the last 2 and never gets another page’s body',
    RAW_HTTP,
    async () => {
      const path = await sevenTrainingPrograms();
      for (const query of [
        '?trainingPage=0',
        '?trainingPage=3',
        '?trainingPage=2.5',
        '?trainingPage=abc',
        '?trainingPage=2&trainingPage=3',
      ]) {
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        expect(response.headers['cache-control']?.replace(/\s+/g, ''), query).toBe(
          PUBLIC_PAGE_CACHE,
        );
        expect(response.headers.location, query).toBeUndefined();
        expect(response.headers['netlify-vary'], query).toBe('query');
        expect(rowIdsOf(response.body, 'training'), query).toEqual(rowIds('training', 1, 5));
        expect(canonicalOf(response.body), query).toBe(`${ORIGIN}${path}`);
        expect(response.body, query).not.toContain(query.slice(1));
      }
      for (const sample of [
        (c: string) => `?trainingPage=${c}`,
        (c: string) => `?trainingPage=2&trainingPage=${c}`,
      ]) {
        const token = canary();
        const response = await rawGet(`${path}${sample(token)}`);
        expect(response.status, sample(token)).toBe(200);
        expect(response.body, sample(token)).not.toContain(token);
        expect(JSON.stringify(response.headers), sample(token)).not.toContain(token);
        expect(response.headers.location, sample(token)).toBeUndefined();
      }

      const expected: Record<string, string[]> = {
        '?trainingPage=2': ['training-6', 'training-7'],
        '': rowIds('training', 1, 5),
      };
      for (const query of ['?trainingPage=2', '', '?trainingPage=2', '']) {
        const response = await rawGet(`${path}${query}`);
        expect(rowIdsOf(response.body, 'training'), query).toEqual(expected[query]);
      }
      const second = await rawGet(`${path}?trainingPage=2`);
      expect(canonicalOf(second.body)).toBe(`${ORIGIN}${path}?trainingPage=2`);
    },
  );
});

const countOf = (body: string) => {
  const form = body.slice(body.indexOf('aria-label="Filter leagues"'));
  const status = form.slice(form.indexOf('role="status"'));
  return status
    .slice(status.indexOf('>') + 1, status.indexOf('</p>'))
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

test.describe('division filters of the organization page', () => {
  test(
    'an unknown or canary filter value is ignored, cacheable, with no Location and none of the value',
    RAW_HTTP,
    async () => {
      const path = await pagedOrganization();
      for (const sample of [
        () => '?gender=nope',
        () => '?format=4x4',
        (c: string) => `?gender=${c}`,
        (c: string) => `?format=${c}`,
        (c: string) => `?level=${c}`,
        (c: string) => `?age=${c}`,
        (c: string) => `?gender=coed&format=${c}&leagues=2`,
      ]) {
        const token = canary();
        const query = sample(token);
        const value = query.includes(token) ? token : query.split('=')[1];
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        expect(response.headers['cache-control']?.replace(/\s+/g, ''), query).toBe(
          PUBLIC_PAGE_CACHE,
        );
        expect(response.headers.location, query).toBeUndefined();
        expect(response.headers['netlify-vary'], query).toBe('query');
        expect(response.body, query).not.toContain(value);
        expect(JSON.stringify(response.headers), query).not.toContain(value);
      }
    },
  );

  test(
    'a request for one filter never gets the body of a request for another',
    RAW_HTTP,
    async () => {
      const path = await pagedOrganization();
      const seen: Record<string, string> = {};
      for (const query of [
        '?gender=coed',
        '',
        '?gender=coed',
        '?gender=mens',
        '',
        '?gender=mens',
      ]) {
        const response = await rawGet(`${path}${query}`);
        expect(response.status, query).toBe(200);
        const count = countOf(response.body);
        seen[query] ??= count;
        expect(count, query).toBe(seen[query]);
      }
      expect(seen['']).toBe('26 leagues');
      expect(seen['?gender=coed']).toMatch(/^\d+ of 26 leagues$/);
      expect(seen['?gender=mens']).toMatch(/^\d+ of 26 leagues$/);
    },
  );
});
