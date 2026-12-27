import { remoteBaseUrl } from '../support/env';
import { expect, test } from '../support/fixtures';
import { NETLIFY_DRAWER_SCRIPT_PATH } from '../support/netlify-drawer';
import { fetchRawHtml } from '../support/raw-html';

test.describe('a deployed site', () => {
  test.skip(!remoteBaseUrl, 'needs E2E_BASE_URL: only a deployed site can have the Drawer');
  // The default stub would answer a returning Drawer script empty, so no iframe could appear.
  test.use({ netlifyDrawerStub: false });

  test('the Netlify Drawer stays off', async ({ page, request }) => {
    const raw = await fetchRawHtml(request, '/');
    expect(raw.status).toBe(200);
    expect(raw.html).toContain('<app-root');
    expect(raw.html).not.toContain(NETLIFY_DRAWER_SCRIPT_PATH);
    await page.goto('/');
    await expect(page.locator('iframe')).toHaveCount(0);
  });
});
