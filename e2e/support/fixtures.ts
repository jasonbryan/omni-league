import { test as base, expect, type Browser, type PlaywrightTestOptions } from '@playwright/test';
import {
  ConsoleGuard,
  type ExpectedDocumentStatus,
  type ExpectedFailedRequest,
} from './console-guard';
import { LOCAL_BASE_URL, remoteBaseUrl } from './env';
import { stubNetlifyDrawer } from './netlify-drawer';

interface ConsoleFixtureOptions {
  expectedDocumentStatus: ExpectedDocumentStatus | undefined;
  expectedConvexErrors: readonly string[];
  expectedFailedRequests: readonly ExpectedFailedRequest[];
  expectedConsoleWarnings: readonly (string | RegExp)[];
}

interface NetlifyDrawerOptions {
  netlifyDrawerStub: boolean;
}

interface ConsoleFixtures {
  consoleGuard: ConsoleGuard;
  netlifyDrawer: void;
}

interface WarmUpFixtures {
  webkitWarmUp: void;
}

const WARM_UP_TIMEOUT_MS = 60_000;

type DeviceOptions = Partial<Pick<PlaywrightTestOptions, 'viewport' | 'isMobile' | 'hasTouch'>>;

async function openFirstWebKitPage(browser: Browser, device: DeviceOptions): Promise<void> {
  const context = await browser.newContext({
    viewport: device.viewport,
    isMobile: device.isMobile,
    hasTouch: device.hasTouch,
  });
  try {
    const page = await context.newPage();
    const guard = new ConsoleGuard();
    guard.attach(page);
    await page.goto(`${LOCAL_BASE_URL}/sign-in`);
    guard.verify();
  } finally {
    await context.close();
  }
}

export function failedRequests(
  ...entries: ExpectedFailedRequest[]
): ConsoleFixtureOptions['expectedFailedRequests'] {
  return [entries, {}] as unknown as ConsoleFixtureOptions['expectedFailedRequests'];
}

export const test = base.extend<
  ConsoleFixtures & ConsoleFixtureOptions & NetlifyDrawerOptions,
  WarmUpFixtures
>({
  webkitWarmUp: [
    async ({ browser, browserName }, use, workerInfo) => {
      if (browserName === 'webkit' && remoteBaseUrl === undefined) {
        await openFirstWebKitPage(browser, workerInfo.project.use);
      }
      await use();
    },
    { scope: 'worker', auto: true, timeout: WARM_UP_TIMEOUT_MS },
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
