import type { APIResponse, Page, Request } from '@playwright/test';
import type { ConsoleGuard } from './console-guard';
import { expect } from './fixtures';

const SCRIPT = /\.js(\?|$)/;

const isMainDocument = (page: Page, request: Request) =>
  request.isNavigationRequest() && request.frame() === page.mainFrame();

const pathAndQuery = (url: string) => {
  const { pathname, search } = new URL(url);
  return pathname + search;
};

export function documentRequests(page: Page): readonly string[] {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (isMainDocument(page, request)) requests.push(pathAndQuery(request.url()));
  });
  return requests;
}

const BOOTSTRAP_LOG = 'Angular is running in development mode';

interface HeldPage {
  release: () => void;
}

export async function gotoUnhydrated(
  page: Page,
  consoleGuard: Pick<ConsoleGuard, 'logMessages'>,
  path: string,
  pageClass: string,
): Promise<HeldPage> {
  const definesPage = new RegExp(`\\bvar ${pageClass} = class\\b`);
  let holding = false;
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(SCRIPT, async (route) => {
    let response: APIResponse;
    let body: string;
    try {
      response = await route.fetch();
      body = await response.text();
    } catch {
      return;
    }
    if (definesPage.test(body)) {
      holding = true;
      await released;
    }
    await route.fulfill({ response, body }).catch(() => undefined);
  });
  await page.goto(path, { waitUntil: 'commit' });
  await expect
    .poll(() => holding, {
      message: `expected the request for the chunk that defines ${pageClass}`,
    })
    .toBe(true);
  await expect
    .poll(() => consoleGuard.logMessages.some((text) => text.includes(BOOTSTRAP_LOG)), {
      message: `expected the dev-mode log "${BOOTSTRAP_LOG}"`,
    })
    .toBe(true);
  return { release };
}

const SETTLE_MS = 1_000;

export async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(SETTLE_MS);
}
