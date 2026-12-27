import type { Browser, ConsoleMessage, Page } from '@playwright/test';
import { ConsoleGuard, type ConsoleGuardOptions } from '../support/console-guard';
import { baseURL, LOCAL_BUILD_ONLY, remoteBaseUrl } from '../support/env';
import { expect, test } from '../support/fixtures';

// The expected-failure probes would otherwise write a failure screenshot into the report.
// Playwright allows `screenshot` only at file level (a describe-level `use` would force a new
// worker).
test.use({ screenshot: 'off' });

async function guardedPage(
  browser: Browser,
  options: ConsoleGuardOptions = {},
): Promise<{ page: Page; guard: ConsoleGuard; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  const guard = new ConsoleGuard(options);
  guard.attach(page);
  return { page, guard, close: () => context.close() };
}

async function logInPage(
  page: Page,
  level: 'error' | 'warn' | 'log' | 'info',
  text: string,
): Promise<void> {
  await Promise.all([
    page.waitForEvent('console', (m: ConsoleMessage) => m.text() === text),
    page.evaluate(([l, t]) => console[l](t), [level, text] as const),
  ]);
}

test.describe('console fixture rules', () => {
  test('fails on an uncaught page error', async ({ browser }) => {
    const { page, guard, close } = await guardedPage(browser);
    await Promise.all([
      page.waitForEvent('pageerror'),
      page.evaluate(() => {
        setTimeout(() => {
          throw new Error('probe page error');
        });
      }),
    ]);
    expect(guard.problems()).toEqual([expect.stringMatching(/^pageerror: .*probe page error/s)]);
    await close();
  });

  test('fails on console.error', async ({ browser }) => {
    const { page, guard, close } = await guardedPage(browser);
    await logInPage(page, 'error', 'probe error');
    expect(guard.problems()).toEqual(['console.error: probe error']);
    await close();
  });

  test.describe('expectedDocumentStatus: 404', () => {
    test.skip(!!remoteBaseUrl, LOCAL_BUILD_ONLY);

    test('ignores the 404 document message only with the option set', async ({ browser }) => {
      const withOption = await guardedPage(browser, { expectedDocumentStatus: 404 });
      // WebKit logs nothing for a 404 document whose COOP moves the tab out of about:blank's
      // browsing context group, so each 404 here follows a page of the app.
      await withOption.page.goto('/');
      const [message, response] = await Promise.all([
        withOption.page.waitForEvent('console', (m) => m.type() === 'error'),
        withOption.page.goto('/does-not-exist'),
      ]);
      expect(response?.status()).toBe(404);
      expect(message.text()).toMatch(
        /^Failed to load resource: the server responded with a status of 404/,
      );
      expect(withOption.guard.problems()).toEqual([]);
      await withOption.close();

      const unset = await guardedPage(browser);
      await unset.page.goto('/');
      await Promise.all([
        unset.page.waitForEvent('console', (m) => m.type() === 'error'),
        unset.page.goto('/does-not-exist'),
      ]);
      expect(unset.guard.problems()).toEqual([
        expect.stringMatching(
          /^console\.error: Failed to load resource: the server responded with a status of 404 .*\(at http:\/\/[^)]+\/does-not-exist\)$/,
        ),
      ]);
      await unset.close();
    });
  });

  test.describe('expectedFailedRequests: 409 on /probe-conflict', () => {
    const options = { expectedFailedRequests: [{ status: 409, path: '/probe-conflict' }] };

    async function failRequest(page: Page, path: string, status: number): Promise<void> {
      await page.route(`**${path}`, (route) => route.fulfill({ status, body: '' }));
      await Promise.all([
        page.waitForEvent('console', (m) => m.type() === 'error'),
        page.evaluate((p) => fetch(p).then(() => undefined), path),
      ]);
    }

    test('allows the listed status and path', async ({ browser }) => {
      const { page, guard, close } = await guardedPage(browser, options);
      await page.goto('/');
      await failRequest(page, '/probe-conflict', 409);
      expect(guard.problems()).toEqual([]);
      await close();
    });

    test('fails on an unused entry, naming it', async ({ browser }) => {
      const { guard, close } = await guardedPage(browser, options);
      expect(guard.problems()).toEqual([
        expect.stringContaining('expectedFailedRequests entry 409 /probe-conflict was not used'),
      ]);
      await close();
    });
  });
});

test.describe('console fixture wiring (real fixture)', () => {
  test('a console.error fails the test', async ({ page }) => {
    test.fail(true, 'the console fixture must fail this test');
    await page.setContent('<p>ok</p>');
    await logInPage(page, 'error', 'probe error through the real fixture');
  });
});
