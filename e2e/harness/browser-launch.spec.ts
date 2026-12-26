import { chromiumExecutable, CLOUD_SESSION_CHROMIUM } from '../support/env';
import { expect, test } from '../support/fixtures';
import { RAW_HTTP } from '../support/raw-http';

const PINNED = '/browsers/pinned/chrome';

test.describe('the browser a run launches', () => {
  test('keeps the pinned Chromium wherever it is installed', RAW_HTTP, () => {
    expect(chromiumExecutable({ pinned: PINNED, exists: () => true })).toBeUndefined();
  });

  test('takes the session Chromium only when the pinned one is missing', RAW_HTTP, () => {
    const only = (path: string) => (candidate: string) => candidate === path;
    expect(chromiumExecutable({ pinned: PINNED, exists: only(CLOUD_SESSION_CHROMIUM) })).toBe(
      CLOUD_SESSION_CHROMIUM,
    );
    expect(chromiumExecutable({ pinned: PINNED, exists: () => false })).toBeUndefined();
  });

  test('records the page when the run asks for video', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toBeVisible();
    expect(page.video() !== null).toBe(process.env['E2E_VIDEO'] === '1');
  });
});
