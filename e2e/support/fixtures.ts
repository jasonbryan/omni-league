import { test as base, expect, type Browser, type PlaywrightTestOptions } from '@playwright/test';
import {
  ConsoleGuard,
  type ExpectedDocumentStatus,
  type ExpectedFailedRequest,
} from './console-guard';
import { LOCAL_BASE_URL, remoteBaseUrl } from './env';
import { stubNetlifyDrawer } from './netlify-drawer';
import { currentTest, duringWarmUp, logStep, patchBrowser } from './probe-timings';

export interface ConsoleFixtureOptions {
  expectedDocumentStatus: ExpectedDocumentStatus | undefined;
  expectedConvexErrors: readonly string[];
  expectedFailedRequests: readonly ExpectedFailedRequest[];
  /**
   * Allows `console.warn` messages that start with a listed string or match a listed RegExp; an
   * unused entry fails the test. Each entry needs a one-line why at the call site.
   */
  expectedConsoleWarnings: readonly (string | RegExp)[];
}

export interface NetlifyDrawerOptions {
  /**
   * `false` leaves the context with no `context.route`, so its HTTP cache stays on, as in a user's
   * browser. Only for runs on `localhost` or on a deployed site while the Drawer is off, where the
   * stub does nothing anyway.
   */
  netlifyDrawerStub: boolean;
}

export interface ConsoleFixtures {
  consoleGuard: ConsoleGuard;
  netlifyDrawer: void;
  probeOrdinal: void;
}

interface ProbeWorkerFixtures {
  probePatch: void;
}

export interface WarmUpFixtures {
  webkitWarmUp: void;
}

const WARM_UP_TIMEOUT_MS = 60_000;

type DeviceOptions = Partial<Pick<PlaywrightTestOptions, 'viewport' | 'isMobile' | 'hasTouch'>>;

async function openFirstWebKitPage(
  browser: Browser,
  device: DeviceOptions,
  workerIndex: number,
): Promise<void> {
  const t0 = performance.now();
  const context = await browser.newContext({
    viewport: device.viewport,
    isMobile: device.isMobile,
    hasTouch: device.hasTouch,
  });
  const t1 = performance.now();
  try {
    const page = await context.newPage();
    const t2 = performance.now();
    const guard = new ConsoleGuard();
    guard.attach(page);
    await page.goto(`${LOCAL_BASE_URL}/sign-in`);
    const t3 = performance.now();
    guard.verify();
    console.log(
      `PROBE1109W w=${String(workerIndex)} newContext=${String(Math.round(t1 - t0))} newPage=${String(Math.round(t2 - t1))} goto=${String(Math.round(t3 - t2))}`,
    );
  } finally {
    await context.close();
  }
}

/**
 * Playwright reads a fixture value that is an array whose second element is an object as a `[value,
 * options]` pair, so a plain list of two entries would silently become its first entry and break
 * the guard. One entry needs no helper.
 */
export function failedRequests(
  ...entries: ExpectedFailedRequest[]
): ConsoleFixtureOptions['expectedFailedRequests'] {
  return [entries, {}] as unknown as ConsoleFixtureOptions['expectedFailedRequests'];
}

/**
 * The console fixture runs automatically on every page the test opens and fails the test at
 * teardown. With `E2E_BASE_URL` set, the Netlify Drawer script is stubbed in every test's browser
 * context unless the test sets `netlifyDrawerStub: false`.
 */
export const test = base.extend<
  ConsoleFixtures & ConsoleFixtureOptions & NetlifyDrawerOptions,
  ProbeWorkerFixtures & WarmUpFixtures
>({
  probePatch: [
    async ({ browser }, use) => {
      patchBrowser(browser);
      await use();
    },
    { scope: 'worker', auto: true },
  ],
  webkitWarmUp: [
    async ({ browser, browserName }, use, workerInfo) => {
      if (browserName === 'webkit' && remoteBaseUrl === undefined) {
        await duringWarmUp(() =>
          openFirstWebKitPage(browser, workerInfo.project.use, workerInfo.workerIndex),
        );
      }
      await use();
    },
    { scope: 'worker', auto: true, timeout: WARM_UP_TIMEOUT_MS },
  ],
  probeOrdinal: [
    async ({}, use) => {
      logStep('start', 0, currentTest());
      await use();
    },
    { auto: true },
  ],
  expectedDocumentStatus: [undefined, { option: true }],
  expectedConvexErrors: [[], { option: true }],
  expectedFailedRequests: [[], { option: true }],
  expectedConsoleWarnings: [[], { option: true }],
  netlifyDrawerStub: [true, { option: true }],
  consoleGuard: [
    async (
      {
        context,
        expectedDocumentStatus,
        expectedConvexErrors,
        expectedFailedRequests,
        expectedConsoleWarnings,
      },
      use,
      testInfo,
    ) => {
      const guard = new ConsoleGuard({
        expectedDocumentStatus,
        expectedConvexErrors,
        expectedFailedRequests,
        expectedConsoleWarnings,
      });
      for (const page of context.pages()) guard.attach(page);
      context.on('page', (page) => guard.attach(page));
      await use(guard);
      // `test.skip()` in the body runs after `test.use()` set the allowances.
      guard.verify({ skipped: testInfo.status === 'skipped' });
    },
    { auto: true },
  ],
  netlifyDrawer: [
    async ({ context, netlifyDrawerStub }, use) => {
      if (remoteBaseUrl && netlifyDrawerStub) await stubNetlifyDrawer(context);
      await use();
    },
    { auto: true },
  ],
});

export { expect };
