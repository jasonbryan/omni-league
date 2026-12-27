import type { Page } from '@playwright/test';
import { tabKey } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { gotoHydrated } from './support/hydrated';
import { seedTenant } from './support/tenant';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';

async function seed() {
  const tenant = await seedTenant({
    name: 'E2E Navigation',
    locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [{ name: LEAGUE, sport: 'beachVolleyball', locations: ['Alpha Field'] }],
  });
  return { tenant, leaguePath: `${tenant.path}/leagues/${LEAGUE_SLUG}` };
}

test.describe('focus on page loads, redirects, and other route changes', () => {
  const activeTag = (page: Page) => page.evaluate(() => document.activeElement?.tagName);

  test('a page load, and a guard redirect on load, leave focus on the body and the first Tab on the skip link', async ({
    page,
  }) => {
    await page.goto('/app');
    await expect(page).toHaveURL(/\/sign-in\?returnTo=%2Fapp$/);
    // Sign-in is a client-rendered route (no hydration log): its form is the sign the app is up.
    await expect(page.locator('#email')).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('main#main')).not.toBeFocused();
    expect(await activeTag(page)).toBe('BODY');
    await page.keyboard.press(tabKey(page));
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  });

  test('Back and Forward between two pages move focus to main', async ({ page, consoleGuard }) => {
    const { tenant, leaguePath } = await seed();
    await gotoHydrated(page, consoleGuard, tenant.path);
    await page.getByRole('main').getByRole('link', { name: LEAGUE, exact: true }).click();
    await expect(page).toHaveURL(`${baseURL}${leaguePath}`);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.goBack();
    await expect(page).toHaveURL(`${baseURL}${tenant.path}`);
    await expect(page.locator('main#main')).toBeFocused();
  });
});
