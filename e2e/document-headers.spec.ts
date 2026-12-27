import type { Browser, BrowserContext } from '@playwright/test';
import { SECURITY_HEADERS } from '../src/server-security-headers';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { stubNetlifyDrawer } from './support/netlify-drawer';

const EXPECTED_HEADERS = Object.entries(SECURITY_HEADERS).map(([name, value]) => [
  name.toLowerCase(),
  value,
]);
// A navigation the cut handle could still start would begin asynchronously in another process, and
// nothing signals one that never starts, so the test waits this long before checking.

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

test.describe('document security headers', () => {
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

test.describe('a page on another site', () => {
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
