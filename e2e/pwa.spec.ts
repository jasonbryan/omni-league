// Development builds register no worker, so this spec runs only with E2E_BASE_URL set, against a
// production build: locally `npm run build`, `npm run serve:ssr`, then
// `E2E_BASE_URL=http://localhost:4000 npx playwright test e2e/pwa.spec.ts` (not `npm run e2e`,
// which rebuilds dist/ in development mode), or a preview with the Netlify Drawer off. A local
// build has no Convex URL, so the offline note follows `navigator.onLine` (docs/process/hosting.md,
// Service worker). A preview has one; its Convex sockets are routed (`routeConvexSockets`). The
// saved-copy tests need page data: a build against a backend seeded by `seed:demo` (a preview, or
// the local sequence in docs/process/hosting.md, Service worker). Without it they are skipped with
// that reason.
import type { BrowserContext, Page, TestInfo } from '@playwright/test';
import { DEMO } from '../convex/seed';
import { expectAccessible } from './support/a11y';
import { baseURL, LOCAL_CONVEX_SITE_URL, LOCAL_CONVEX_URL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { expectedRegistrationOpenCards } from './support/open-seasons';
import { expectLogoLoaded } from './support/organization-mark';
import {
  expectSavedCopies,
  organizationHeaderSavedKey,
  organizationPageSavedKeys,
} from './support/saved-copies';
import { signUp } from './support/session';
import { newUser, type TestUser } from './support/users';

interface NgswManifest {
  assetGroups: { name: string; urls: string[] }[];
}

let offline = false;
let fieldWifi = false;
let firstSocketOrigin: string | undefined;

const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;
const NOT_SAVED_TITLE = 'Not saved on this device | Omni League';

function socketHttpOrigin(socketUrl: string): string {
  const url = new URL(socketUrl);
  return `${url.protocol === 'wss:' ? 'https:' : 'http:'}//${url.host}`;
}

/**
 * Offline, Chromium logs every socket that fails to connect as a console error
 * (`net::ERR_INTERNET_DISCONNECTED`), which the console fixture reports. So while `setOffline` has
 * the context offline, or in field-wifi mode, the route closes the Convex sockets at once and never
 * calls `connectToServer()` (Playwright would otherwise open a mocked socket, which the client
 * counts as connected).
 */
async function routeConvexSockets(
  context: BrowserContext,
  { localOnly = false }: { localOnly?: boolean } = {},
): Promise<void> {
  offline = false;
  fieldWifi = false;
  firstSocketOrigin = undefined;
  await context.routeWebSocket(CONVEX_SOCKET, (ws) => {
    const origin = socketHttpOrigin(ws.url());
    firstSocketOrigin ??= origin;
    if (offline || fieldWifi || (localOnly && origin !== LOCAL_CONVEX_URL)) void ws.close();
    else ws.connectToServer();
  });
}

async function setOffline(context: BrowserContext, value: boolean): Promise<void> {
  offline = value;
  await context.setOffline(value);
}

async function cacheContents(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(async () => {
    const contents: Record<string, string[]> = {};
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      contents[name] = (await cache.keys()).map((request) => request.url);
    }
    return contents;
  });
}

async function installWorker(page: Page): Promise<NgswManifest> {
  const manifest = (await (await page.request.get('/ngsw.json')).json()) as NgswManifest;
  const shell = manifest.assetGroups.find((group) => group.name === 'shell');
  expect(shell?.urls.length).toBeGreaterThan(0);
  await page.goto('/');
  // registerWhenStable:30000 registers once the app is stable, at the latest after 30 s.
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
      timeout: 45_000,
    })
    .toBe(true);
  await expect
    .poll(
      async () => {
        const contents = await cacheContents(page);
        const name = Object.keys(contents).find((key) => key.endsWith(':assets:shell:cache'));
        return name ? contents[name]?.length : 0;
      },
      { timeout: 30_000 },
    )
    .toBe(shell?.urls.length);
  await page.reload();
  await page.evaluate(() => document.fonts.ready);
  return manifest;
}

async function blurActiveElement(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}

test.describe('service worker (production build)', () => {
  test.skip(
    remoteBaseUrl === undefined,
    'needs E2E_BASE_URL and a production build (docs/process/hosting.md, Service worker)',
  );
  // Registration can take up to 30 s (registerWhenStable:30000), then the shell prefetch.
  test.describe.configure({ timeout: 120_000 });
  test.beforeEach(async ({ context }) => {
    await routeConvexSockets(context);
  });

  test('opens / and an unknown path offline in the app shell with the offline note, which clears online', async ({
    page,
    context,
  }) => {
    await installWorker(page);
    const note = page.locator('header + [role="status"] [data-offline-note]');
    await expect(note).toBeHidden();

    await setOffline(context, true);
    const home = await page.reload();
    expect(home?.status()).toBe(200);
    expect(home?.fromServiceWorker()).toBe(true);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Find your next game' }),
    ).toBeVisible();
    await expect(note).toHaveText("You're offline. Changes need a connection.");

    const unknown = await page.goto('/never-visited/offline-path');
    expect(unknown?.status()).toBe(200);
    expect(unknown?.fromServiceWorker()).toBe(true);
    await expect(page.getByRole('banner')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
    await expect(note).toBeVisible();

    const url = page.url();
    await setOffline(context, false);
    await expect(note).toBeHidden({ timeout: 10_000 });
    expect(page.url()).toBe(url);
  });

  test('serves every JavaScript chunk offline, including lazily loaded ones never used online', async ({
    page,
    context,
  }) => {
    const manifest = await installWorker(page);
    const shell = manifest.assetGroups.find((group) => group.name === 'shell');
    const chunks = (shell?.urls ?? []).filter((url) => /^\/chunk-[^/]+\.js$/.test(url));
    expect(chunks.length).toBeGreaterThan(1);

    await setOffline(context, true);
    const statuses = await page.evaluate(
      async (urls) =>
        Promise.all(urls.map(async (url) => [url, (await fetch(url)).status] as const)),
      chunks,
    );
    expect(statuses).toEqual(chunks.map((url) => [url, 200]));
  });
});

const [SAVED_ORG] = DEMO;
const orgPath = (slug: string) => `/organizations/${slug}`;
const SAVED_PATH = orgPath(SAVED_ORG.organization.slug);

async function savedAtOf(page: Page, slug: string): Promise<number | null> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as { savedAt: number }).savedAt;
  }, organizationHeaderSavedKey(slug));
}

async function expectLinksEnabled(page: Page): Promise<void> {
  const links = page.locator('a[href]');
  expect(await links.count()).toBeGreaterThan(0);
  expect(await page.locator('a[aria-disabled], a[disabled]').count()).toBe(0);
}

async function screenshotsAndAxe(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  for (const [width, height] of [
    [360, 800],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await blurActiveElement(page);
    const path = testInfo.outputPath(`${name}-${String(width)}.png`);
    await page.screenshot({ path });
    await testInfo.attach(`${name}-${String(width)}.png`, { path, contentType: 'image/png' });
    await expectAccessible(page);
  }
  await page.setViewportSize({ width: 360, height: 800 });
}

test.describe('saved copies (production build with seed:demo data)', () => {
  test.skip(
    remoteBaseUrl === undefined,
    'needs E2E_BASE_URL and a production build (docs/process/hosting.md, Service worker)',
  );
  test.describe.configure({ timeout: 120_000 });
  // The saved-copy note shows the time in the device's locale and time zone: fix both.
  test.use({ locale: 'en-US', timezoneId: 'America/Chicago' });
  test.beforeEach(async ({ context, request }) => {
    const status = (await request.get(SAVED_PATH)).status();
    test.skip(
      status !== 200,
      `${SAVED_PATH} answered ${String(status)}: needs a build against a backend seeded by ` +
        'seed:demo (docs/process/hosting.md, Service worker)',
    );
    await routeConvexSockets(context);
  });

  test.describe('on the demo organization with a logo', () => {
    // A route would turn off the context's HTTP cache; a user's browser has no route and keeps the logo.
    test.use({ netlifyDrawerStub: false });

    test('a page opened online opens offline from its saved copy with the note; the live result replaces it on reconnect', async ({
      page,
      context,
    }, testInfo) => {
      const { organization, leagues, locations } = SAVED_ORG;
      await installWorker(page);
      await page.goto(SAVED_PATH);
      const h1 = page.getByRole('heading', { level: 1, name: organization.name });
      await expect(h1).toBeVisible();
      const mark = page.locator('app-organization-mark');
      await expectLogoLoaded(mark);
      await expectSavedCopies(page, organizationPageSavedKeys(organization.slug));
      const firstSavedAt = (await savedAtOf(page, organization.slug)) ?? 0;
      const savedNote = page.locator('main [data-saved-copy-note]');
      const offlineNote = page.locator('header + [role="status"] [data-offline-note]');
      await expect(savedNote).toHaveCount(0);

      await setOffline(context, true);
      const reload = await page.reload();
      expect(reload?.fromServiceWorker()).toBe(true);
      await expect(h1).toBeVisible();
      await expectLogoLoaded(mark);
      const leagueList = page.locator('#leagues');
      const publishedLeagues = leagues.filter(
        (league) => (league.status ?? 'published') === 'published',
      );
      for (const league of publishedLeagues) {
        await expect(
          leagueList.getByRole('heading', { level: 3, name: league.name }),
        ).toBeVisible();
      }
      const locationList = page.locator('#locations');
      for (const location of locations) {
        await expect(
          locationList.getByRole('heading', { level: 3, name: location.name }),
        ).toBeVisible();
        await expect(locationList.getByText(location.address)).toBeVisible();
      }
      const registrationOpen = page.locator('#registration-open');
      const expectedCards = expectedRegistrationOpenCards(organization.slug, Date.now());
      if (expectedCards.length === 0) {
        await expect(registrationOpen.getByText(/^No season is open/)).toBeVisible();
      } else {
        const cards = registrationOpen.locator(':scope > ul > li');
        await expect(cards.getByRole('heading', { level: 3 })).toHaveText(
          expectedCards.map((card) => card.title),
        );
        for (const [i, card] of expectedCards.entries()) {
          await expect(cards.nth(i).getByText(card.subtitle, { exact: true })).toBeVisible();
        }
      }
      await expect(offlineNote).toBeVisible();
      await expect(savedNote).toBeVisible();
      expect(
        await page.evaluate(
          () =>
            document.querySelector('main h1')?.parentElement?.nextElementSibling?.nextElementSibling
              ?.tagName,
        ),
      ).toBe('APP-SAVED-COPY-NOTE');
      const expectedTime = await page.evaluate(
        (savedAt) => new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(savedAt),
        firstSavedAt,
      );
      const noteText = ((await savedNote.textContent()) ?? '').replace(/\s+/g, ' ').trim();
      expect(noteText).toBe(
        `Saved copy from today at ${expectedTime.replace(/\s+/g, ' ')}. It may have changed since.`,
      );
      await expect(savedNote.locator('time')).toHaveAttribute(
        'datetime',
        /^\d{4}-\d\d-\d\dT\d\d:\d\d-0[56]:00$/,
      );
      await expectLinksEnabled(page);
      await screenshotsAndAxe(page, testInfo, 'saved-copy-offline');

      await page.evaluate(() => {
        (window as Window & { e2eNoReload?: boolean }).e2eNoReload = true;
      });
      await setOffline(context, false);
      await expect(savedNote).toHaveCount(0, { timeout: 30_000 });
      await expect(offlineNote).toBeHidden();
      await expect(h1).toBeVisible();
      await expect.poll(() => savedAtOf(page, organization.slug)).toBeGreaterThan(firstSavedAt);
      expect(
        await page.evaluate(() => (window as Window & { e2eNoReload?: boolean }).e2eNoReload),
      ).toBe(true);
    });
  });
});

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

function shellScripts(manifest: NgswManifest): string[] {
  const shell = manifest.assetGroups.find((group) => group.name === 'shell');
  return (shell?.urls ?? []).filter((url) => url.endsWith('.js'));
}

async function scriptsContaining(page: Page, urls: string[], text: string): Promise<string[]> {
  const found: string[] = [];
  for (const url of urls) {
    if ((await (await page.request.get(url)).text()).includes(text)) found.push(url);
  }
  return found;
}

/** `scripts/ng-convex.mjs` compiles the origin into the bundle as the `__CONVEX_URL__` string. */
async function buildConvexUrl(page: Page, manifest: NgswManifest): Promise<string | undefined> {
  if (firstSocketOrigin !== undefined) return firstSocketOrigin;
  const compiled = await scriptsContaining(page, shellScripts(manifest), LOCAL_CONVEX_URL);
  return compiled.length > 0 ? LOCAL_CONVEX_URL : undefined;
}

/**
 * The tests create an account, so each check skips the test with its reason before any request to
 * `/sign-up`.
 */
async function signUpOnLocalBuild(page: Page): Promise<{ manifest: NgswManifest; user: TestUser }> {
  test.skip(
    !LOCAL_HOSTS.has(new URL(baseURL).hostname),
    'E2E_BASE_URL is not local: this test creates an account, so it runs only against a local ' +
      'production build (docs/process/hosting.md, Service worker, With data)',
  );
  const manifest = await installWorker(page);
  const convexUrl = await buildConvexUrl(page, manifest);
  test.skip(
    convexUrl === undefined,
    'no Convex URL found: needs a build against the local backend (docs/process/hosting.md, ' +
      'Service worker, With data)',
  );
  test.skip(
    convexUrl !== LOCAL_CONVEX_URL,
    `the build's Convex URL ${String(convexUrl)} is not ${LOCAL_CONVEX_URL}: this test creates ` +
      'an account, so it needs the local backend (docs/process/hosting.md, Service worker, With data)',
  );
  const status = (await page.request.get(SAVED_PATH)).status();
  test.skip(
    status !== 200,
    `${SAVED_PATH} answered ${String(status)}: needs a build against a backend seeded by ` +
      'seed:demo (docs/process/hosting.md, Service worker)',
  );
  const user = newUser();
  await signUp(page, user);
  return { manifest, user };
}

const OFFLINE_NOTE = "You're offline. Changes need a connection.";
const STORE_KEY = 'better-auth_cookie';
const SESSION_TOKEN = 'better-auth.session_token';

const offlineNote = (page: Page) => page.locator('header + [role="status"] [data-offline-note]');
const accountRowName = (page: Page, user: TestUser) =>
  page.getByRole('link', { name: `Account settings: ${user.name}` });

function convexSiteRequests(context: BrowserContext): string[] {
  const seen: string[] = [];
  context.on('request', (request) => {
    if (!request.url().startsWith(LOCAL_CONVEX_SITE_URL)) return;
    seen.push(new URL(request.url()).pathname);
  });
  return seen;
}

async function storedSessionToken(page: Page): Promise<string | undefined> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), STORE_KEY);
  const parsed = JSON.parse(raw ?? '{}') as Record<string, { value?: string } | null>;
  const value = parsed[SESSION_TOKEN]?.value;
  return value === '' ? undefined : value;
}

async function expectAccountRowWithoutUser(page: Page, user: TestUser): Promise<void> {
  await expect(page.locator('app-account-row').first()).toBeAttached();
  for (const text of [user.name, user.email]) {
    await expect(page.locator('body')).not.toContainText(text);
  }
}

test.describe('offline navigation inside the app (production build against the local backend)', () => {
  test.skip(
    remoteBaseUrl === undefined,
    'needs E2E_BASE_URL and a production build (docs/process/hosting.md, Service worker)',
  );
  test.describe.configure({ timeout: 120_000 });
  test.beforeEach(async ({ context }) => {
    // The test creates an account, so no socket may reach a deployment other than the local one.
    await routeConvexSockets(context, { localOnly: true });
  });

  test('signed in, an offline reload of /app and a new tab on /app/account stay signed in and load the account back online; a refused token then goes to sign-in', async ({
    page,
    context,
  }) => {
    const { user } = await signUpOnLocalBuild(page);
    await expect(accountRowName(page, user)).toBeVisible();

    await setOffline(context, true);
    // Chromium's offline emulation can hand a leaving document an `online` event, and Better Auth refetches on it, so the requests are counted from a page that loaded offline and never asked.
    await page.goto('/app');
    await expect(page.locator('app-account-page')).toBeAttached();
    await expect(offlineNote(page)).toHaveText(OFFLINE_NOTE);
    const siteRequests = convexSiteRequests(context);
    await page.reload();
    await expect(page).toHaveURL(`${baseURL}/app`);
    await expect(page).toHaveTitle(NOT_SAVED_TITLE);
    await expect(page.locator('app-account-page')).toBeAttached();
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
      "This page isn't saved on this device",
    );
    await expect(offlineNote(page)).toHaveText(OFFLINE_NOTE);
    await expect(page.locator('header p')).toHaveText('Not saved on this device');
    await expectAccountRowWithoutUser(page, user);

    const account = await context.newPage();
    await account.goto('/app/account');
    await expect(account).toHaveURL(`${baseURL}/app/account`);
    await expect(
      account.getByRole('heading', { level: 1, name: 'Account settings' }),
    ).toBeVisible();
    await expect(offlineNote(account)).toHaveText(OFFLINE_NOTE);
    await expect(account.locator('header p')).toHaveText('Account settings');
    await expect(account.getByRole('region', { name: 'Your details' })).toContainText(
      "Your details show when you're connected.",
    );
    expect(siteRequests, 'requests to the Convex site while offline').toEqual([]);

    await setOffline(context, false);
    await expect(accountRowName(page, user)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('main')).toContainText("You're not on a team yet");
    const details = account.getByRole('region', { name: 'Your details' });
    await expect(details).toContainText(user.name, { timeout: 20_000 });
    await expect(details).toContainText(user.email);

    await page.close();
    await setOffline(context, true);
    await account.evaluate(
      ([key, name]) => {
        const stored = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<
          string,
          { value: string; expires: string | null }
        >;
        stored[name] = { ...stored[name], value: 'refused-token.refused-signature' };
        localStorage.setItem(key, JSON.stringify(stored));
      },
      [STORE_KEY, SESSION_TOKEN],
    );
    await account.reload();
    await expect(account).toHaveURL(`${baseURL}/app/account`);
    await expect(
      account.getByRole('heading', { level: 1, name: 'Account settings' }),
    ).toBeVisible();

    await setOffline(context, false);
    await expect(account).toHaveURL(`${baseURL}/sign-in?returnTo=%2Fapp%2Faccount`, {
      timeout: 20_000,
    });
    await expect.poll(() => storedSessionToken(account)).toBeUndefined();
  });
});
