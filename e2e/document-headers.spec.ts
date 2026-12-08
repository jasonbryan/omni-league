import type { Browser, BrowserContext, Page, Request } from '@playwright/test';
import {
  GOOGLE_SIGN_IN_NONCE_PARAM,
  GOOGLE_SIGN_IN_STARTED_KEY,
  type GoogleSignInStart,
} from '../src/app/core/auth/one-time-token';
import { SECURITY_HEADERS } from '../src/server-security-headers';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, failedRequests, test } from './support/fixtures';
import { stubNetlifyDrawer } from './support/netlify-drawer';
import { RAW_HTTP } from './support/raw-http';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';

const EXPECTED_HEADERS = Object.entries(SECURITY_HEADERS).map(([name, value]) => [
  name.toLowerCase(),
  value,
]);
const ONE_TIME_TOKEN_VERIFY = '/api/auth/cross-domain/one-time-token/verify';
const NONCE = '0c6f4d0e-3b8a-4f43-9a51-2d7e8c1b5f60';
// A navigation the cut handle could still start would begin asynchronously in another process, and
// nothing signals one that never starts, so the test waits this long before checking.
const STEER_SETTLE_MS = 1_000;

const signInHeading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Sign in' });

function standInPage(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;
}

/**
 * Its own context, outside the console guard: the refused frame logs an error on the other site's
 * page, which the guard has no allowance for.
 */
async function unguardedContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL });
  if (browser.browserType().name() === 'chromium') {
    // The fulfilled other-site page has no address space, so Chromium would block its frame of a local app before any request.
    await context.grantPermissions(['local-network-access']);
  }
  if (remoteBaseUrl) await stubNetlifyDrawer(context);
  return context;
}

/**
 * A stand-in origin on another site. Chromium lets a page on another site frame the local app only
 * from a secure page with the local network permission; WebKit neither frames nor follows a link to
 * `http://localhost` from a fulfilled `https` page, so it gets plain HTTP.
 */
function standInOrigin(browserName: string, host: string): string {
  return `${browserName === 'chromium' ? 'https' : 'http'}://${host}`;
}

async function serveOtherSite(
  context: BrowserContext,
  origin: string,
  body: string,
): Promise<void> {
  await context.route(`${origin}/**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: standInPage('Other site', body),
    }),
  );
}

test.describe('document security headers', RAW_HTTP, () => {
  for (const [path, status] of [
    ['/', 200],
    ['/sign-in', 200],
    ['/programs', 200],
    ['/does-not-exist', 404],
  ] as const) {
    test(`${path} sends the opener and framing headers, each once`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0 });

      expect(response.status()).toBe(status);
      const names = new Set(EXPECTED_HEADERS.map(([name]) => name));
      const sent = response
        .headersArray()
        .map(({ name, value }) => [name.toLowerCase(), value])
        .filter(([name]) => names.has(name))
        .sort(([a], [b]) => a.localeCompare(b));
      expect(sent).toEqual(EXPECTED_HEADERS);
    });
  }
});

test.describe('a page on another site', VIEWPORT_AGNOSTIC, () => {
  test('that opens the app loses its window handle and cannot steer the tab', async ({
    browser,
  }) => {
    const context = await unguardedContext(browser);
    const otherSite = standInOrigin(browser.browserType().name(), 'other-site.example');
    const steered: Request[] = [];
    context.on('request', (request) => {
      if (request.url().startsWith(`${otherSite}/steer`)) steered.push(request);
    });
    await serveOtherSite(
      context,
      otherSite,
      `<button type="button" onclick="window.appTab = window.open('${baseURL}/sign-in')">Open the app</button>`,
    );
    const otherSitePage = await context.newPage();
    await otherSitePage.goto(`${otherSite}/`);

    const [app] = await Promise.all([
      context.waitForEvent('page'),
      otherSitePage.getByRole('button', { name: 'Open the app' }).click(),
    ]);
    await expect(signInHeading(app)).toBeVisible();

    expect(await app.evaluate(() => window.opener as unknown)).toBeNull();
    await expect
      .poll(() => otherSitePage.evaluate(() => (window as { appTab?: Window }).appTab?.closed))
      .toBe(true);

    await otherSitePage.evaluate((url) => {
      const appTab = (window as { appTab?: Window }).appTab;
      if (appTab) appTab.location.href = url;
    }, `${otherSite}/steer`);
    await app.waitForTimeout(STEER_SETTLE_MS);
    expect(app.url()).toBe(`${baseURL}/sign-in`);
    await expect(signInHeading(app)).toBeVisible();
    expect(steered).toEqual([]);
    await context.close();
  });

  test('cannot show the app in a frame', async ({ browser }) => {
    const context = await unguardedContext(browser);
    const otherSite = standInOrigin(browser.browserType().name(), 'other-site.example');
    const appRequests: string[] = [];
    context.on('request', (request) => {
      if (request.url().startsWith(baseURL)) appRequests.push(new URL(request.url()).pathname);
    });
    await serveOtherSite(
      context,
      otherSite,
      `<iframe title="The app" src="${baseURL}/sign-in" onload="window.frameLoaded = true"></iframe>`,
    );
    const otherSitePage = await context.newPage();

    const framed = otherSitePage.waitForResponse(`${baseURL}/sign-in`);
    await otherSitePage.goto(`${otherSite}/`);
    expect((await framed).status()).toBe(200);
    await expect
      .poll(() => otherSitePage.evaluate(() => (window as { frameLoaded?: boolean }).frameLoaded))
      .toBe(true);

    for (const frame of otherSitePage.frames()) {
      await expect(frame.getByRole('heading', { name: 'Sign in' })).toHaveCount(0);
      await expect(frame.locator('app-root *')).toHaveCount(0);
    }
    expect(appRequests).toEqual(['/sign-in']);
    await context.close();
  });
});

test.describe('DIAGNOSTIC sessionStorage across a provider', VIEWPORT_AGNOSTIC, () => {
  for (const [stripCoop, how] of [
    [false, 'click'],
    [true, 'click'],
    [false, 'assign'],
    [true, 'assign'],
    [false, 'goto'],
    [true, 'goto'],
  ] as const) {
    test(`DIAGNOSTIC record kept, COOP stripped ${String(stripCoop)}, back by ${how}`, async ({
      page,
      browserName,
    }) => {
      const PROVIDER = standInOrigin(browserName, 'provider.example');
      if (stripCoop) {
        await page.route(`${baseURL}/**`, async (route) => {
          const response = await route.fetch();
          const headers = { ...response.headers() };
          delete headers['cross-origin-opener-policy'];
          await route.fulfill({ response, headers });
        });
      }
      await page.route(`${PROVIDER}/**`, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/html; charset=utf-8',
          body: standInPage('Provider', `<a href="${baseURL}/favicon.ico">Continue</a>`),
        }),
      );
      await page.goto('/sign-in');
      await expect(signInHeading(page)).toBeVisible();
      await page.evaluate(() => sessionStorage.setItem('diag', 'kept'));
      const before = await page.evaluate(() => window.crossOriginIsolated);
      await page.evaluate((url) => location.assign(url), `${PROVIDER}/o/oauth2/auth`);
      await expect(page.getByRole('link', { name: 'Continue' })).toBeVisible();
      await page.unrouteAll({ behavior: 'wait' });
      if (how === 'click') await page.getByRole('link', { name: 'Continue' }).click();
      if (how === 'assign') {
        await page.evaluate((url) => location.assign(url), `${baseURL}/favicon.ico`);
      }
      if (how === 'goto') await page.goto(`${baseURL}/favicon.ico`);
      await expect(page).toHaveURL(`${baseURL}/favicon.ico`);
      const after = await page.evaluate(() => sessionStorage.getItem('diag'));
      console.log(
        `DIAG stripCoop=${String(stripCoop)} how=${how} before=${String(before)} after=${String(after)}`,
      );
      expect(after).toBe('kept');
    });
  }
});

test.describe('a Google sign-in started in this tab', VIEWPORT_AGNOSTIC, () => {
  test.use({
    expectedFailedRequests: failedRequests({ status: 400, path: ONE_TIME_TOKEN_VERIFY }),
  });

  test('keeps its record across a provider without COOP, and the return is exchanged once', async ({
    page,
    browserName,
  }) => {
    const provider = standInOrigin(browserName, 'provider.example');
    const returnUrl = `${baseURL}/app?${GOOGLE_SIGN_IN_NONCE_PARAM}=${NONCE}&ott=not-a-real-token`;
    await page.route(`${provider}/**`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: standInPage('Provider', `<a href="${returnUrl}">Continue</a>`),
      }),
    );
    const sent: Request[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith(ONE_TIME_TOKEN_VERIFY)) {
        sent.push(request);
      }
    });

    await page.goto('/sign-in');
    await expect(signInHeading(page)).toBeVisible();
    // No Google client means no button to press, so the record is written as the press writes it.
    await page.evaluate(
      ([key, nonce]) => {
        const start: GoogleSignInStart = { nonce, startedAt: Date.now() };
        sessionStorage.setItem(key, JSON.stringify(start));
      },
      [GOOGLE_SIGN_IN_STARTED_KEY, NONCE] as const,
    );

    await page.evaluate((url) => location.assign(url), `${provider}/o/oauth2/auth`);
    await expect(page.getByRole('link', { name: 'Continue' })).toBeVisible();

    const verified = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && response.url().endsWith(ONE_TIME_TOKEN_VERIFY),
    );
    await page.unrouteAll({ behavior: 'wait' });
    await page.getByRole('link', { name: 'Continue' }).click();
    expect((await verified).status()).toBe(400);
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
    await expect(signInHeading(page)).toBeVisible();
    expect(
      await page.evaluate((key) => sessionStorage.getItem(key), GOOGLE_SIGN_IN_STARTED_KEY),
    ).toBeNull();
    expect(sent.map((request): unknown => request.postDataJSON())).toEqual([
      { token: 'not-a-real-token' },
    ]);
  });
});
