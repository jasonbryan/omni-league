import type { Page, Request } from '@playwright/test';

export const TOKEN_PATH = '/api/auth/convex/token';

const SIGNED_IN_LOAD_TOKENS = 2;

export function tokensSettled(page: Page, expected = SIGNED_IN_LOAD_TOKENS): Promise<void> {
  let started = 0;
  let inFlight = 0;
  const isToken = (request: Request) => new URL(request.url()).pathname === TOKEN_PATH;
  return new Promise((resolve) => {
    const onRequest = (request: Request) => {
      if (!isToken(request)) return;
      started += 1;
      inFlight += 1;
    };
    const onDone = (request: Request) => {
      if (!isToken(request)) return;
      inFlight -= 1;
      if (started >= expected && inFlight === 0) finish();
    };
    const finish = () => {
      page.off('request', onRequest);
      page.off('requestfinished', onDone);
      page.off('requestfailed', onDone);
      resolve();
    };
    page.on('request', onRequest);
    page.on('requestfinished', onDone);
    page.on('requestfailed', onDone);
  });
}
