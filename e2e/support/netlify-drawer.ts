import type { BrowserContext } from '@playwright/test';

export const NETLIFY_DRAWER_SCRIPT_PATH = '/.netlify/scripts/cdp';

export async function stubNetlifyDrawer(context: BrowserContext): Promise<void> {
  await context.route(
    (url) => url.pathname === NETLIFY_DRAWER_SCRIPT_PATH,
    (route) =>
      route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: '' }),
  );
}
