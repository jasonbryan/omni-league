import { randomUUID } from 'node:crypto';
import { expect, test } from './support/fixtures';
import { cameFromNetlify } from './support/netlify-host';
import { rawGet } from './support/raw-get';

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
  test('no response holds the request query string; edge responses vary by query', async () => {
    for (const path of [...EDGE_PATHS, ...STATIC_PATHS]) {
      const token = canary();
      const param = path === '/leagues' || path === '/programs' ? 'r' : 'q';
      const response = await rawGet(`${path}?ott=${token}&${param}=${token}x`);
      expect(response.status, path).toBeLessThan(500);
      expect(response.body, path).not.toContain(token);
      expect(response.headers.location ?? '', path).not.toContain(token);
      if (EDGE_PATHS.includes(path)) {
        expect(response.headers['netlify-vary'], path).toBe('query');
      }
    }
  });

  test('the invite pages and the app pages answer with the Client shell, and the invite pages send no referrer', async () => {
    for (const path of ['/invites/accept', '/teams/join', '/app', '/app/account']) {
      const response = await rawGet(path);
      expect(response.status, path).toBe(200);
      expect(response.body, path).toContain('<app-root></app-root>');
      expect(response.body, path).not.toContain('ng-server-context');
      expect(response.headers['cache-control']?.replace(/\s+/g, ''), path).toBe(
        'public,max-age=0,must-revalidate',
      );
      expect(response.headers['referrer-policy'], path).toBe(
        path === '/invites/accept' || path === '/teams/join' ? 'no-referrer' : undefined,
      );
    }
  });

  test('a request never gets the body or Location of a request with another query string', async () => {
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

    for (const query of [`?token=${a}`, `?token=${a}`, `?token=${b}`, '']) {
      const response = await rawGet(`${normalized}${query}`);
      expect(response.status, query).toBe(302);
      expect(response.headers['cache-control'], query).toBe('no-store');
      expect(response.location, query).toBe(`${unique}/${query}`);
    }
  });
});
