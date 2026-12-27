// Tests that seed a tenant or a user need the local Convex backend and are skipped with
// E2E_BASE_URL set.
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { documentRequests, gotoUnhydrated, settle } from './support/early-submit';
import { hydrated } from './support/hydrated';
import { seedSeasons, seedTenant, type Tenant } from './support/tenant';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';

async function seed(): Promise<{ tenant: Tenant; paths: string[] }> {
  const tenant = await seedTenant({
    name: 'E2E Public Layout',
    locations: [{ name: 'Beta Courts', address: '2 Beta Street, Corpus Christi, TX 78402' }],
    leagues: [{ name: LEAGUE, sport: 'beachVolleyball', locations: ['Beta Courts'] }],
  });
  await seedSeasons(tenant, LEAGUE_SLUG, [
    { name: 'Summer 2027', slug: 'summer-2027', startDate: '2027-06-06', endDate: '2027-08-29' },
  ]);
  const league = `${tenant.path}/leagues/${LEAGUE_SLUG}`;
  return { tenant, paths: [tenant.path, league, `${league}/seasons/summer-2027`] };
}

test.describe('public layout: skip link before hydration', () => {
  test('the skip link pressed before hydration focuses the main content, with no console error and no page load', async ({
    page,
    consoleGuard,
  }) => {
    const { tenant } = await seed();
    const unhydrated = await gotoUnhydrated(page, consoleGuard, tenant.path, 'OrganizationPage');
    const requests = documentRequests(page);

    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await skipLink.focus();
    await skipLink.press('Enter');
    unhydrated.release();
    await hydrated(consoleGuard, { page });
    await settle(page);

    await expect(page.locator('main#main')).toBeFocused();
    expect(page.url()).toBe(`${baseURL}${tenant.path}#main`);
    expect(requests).toEqual([]);
  });
});
