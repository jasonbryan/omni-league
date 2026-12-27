import type { Page } from '@playwright/test';
import { tabKey } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { gotoHydrated } from './support/hydrated';
import {
  dateFromToday,
  numberedLocations,
  seedSeasons,
  seedTenant,
  type DivisionSeed,
  type Tenant,
} from './support/tenant';

const NO_SEED = 'E2E_BASE_URL is set: no local Convex backend to seed a tenant';

const LOCATIONS = numberedLocations(6);

const beach = (
  name: string,
  gender: DivisionSeed['gender'],
  playersPerSide: number,
  level: DivisionSeed['level'],
) => ({
  name,
  sport: 'beachVolleyball' as const,
  locations: [LOCATIONS[0].name],
  division: { gender, playersPerSide, level, ageGroup: 'adult' as const },
});

const LEAGUES = [
  beach('Monday Coed 4s', 'coed', 4, 'bb'),
  beach('Wednesday Reverse Coed 4s', 'coed', 4, 'b'),
  beach('Saturday Coed 6s', 'coed', 6, 'rec'),
  beach('Friday Coed 6s', 'coed', 6, 'b'),
  beach('Sunday Women 6s', 'womens', 6, 'a'),
  beach('Tuesday Women 2s', 'womens', 2, 'a'),
  beach('Thursday Men 4s', 'mens', 4, 'aa'),
];

const openSeason = (name: string) => ({
  name,
  slug: 'summer',
  startDate: dateFromToday(20),
  endDate: dateFromToday(80),
  registrationDeadline: dateFromToday(10),
});

/** The seven beach volleyball leagues, six locations so Locations has two pages, and two open seasons. */
async function filterTenant(): Promise<Tenant> {
  const tenant = await seedTenant({ name: 'E2E Filters', locations: LOCATIONS, leagues: LEAGUES });
  await Promise.all([
    seedSeasons(tenant, 'monday-coed-4s', [openSeason('Monday Summer')]),
    seedSeasons(tenant, 'saturday-coed-6s', [openSeason('Saturday Summer')]),
  ]);
  return tenant;
}

test.describe('organization filters in the browser', () => {
  test.skip(remoteBaseUrl !== undefined, NO_SEED);

  const count = (page: Page) =>
    page.getByRole('search', { name: 'Filter leagues' }).getByRole('status');
  const filtersButton = (page: Page) =>
    page.getByRole('search', { name: 'Filter leagues' }).getByRole('button', { name: /^Filters/ });
  const sheet = (page: Page) => page.getByRole('dialog', { name: 'Filters' });
  // The dialog element is the CDK container, which has no box of its own; the sheet is its content.

  test('from page 2, the keyboard opens the filters, checks Coed, and Show loads page 1 of the result with focus back on the button', async ({
    page,
    consoleGuard,
  }) => {
    const tenant = await filterTenant();
    await gotoHydrated(page, consoleGuard, `${tenant.path}?format=4v4&format=6v6&leagues=2`);
    const opener = filtersButton(page);
    await opener.focus();
    await page.keyboard.press('Enter');
    const overlay = sheet(page);
    await expect(overlay.getByRole('button', { name: 'Close filters' })).toBeFocused();
    await page.keyboard.press(tabKey(page));
    const coed = overlay.getByRole('checkbox', { name: 'Coed' });
    await expect(coed).toBeFocused();
    await page.keyboard.press('Space');
    await expect(coed).toBeChecked();
    const show = overlay.getByRole('button', { name: 'Show 4 leagues' });
    for (let presses = 0; presses < 20; presses++) {
      if (await show.evaluate((button) => button === document.activeElement)) break;
      await page.keyboard.press(tabKey(page));
    }
    await expect(show).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${baseURL}${tenant.path}?gender=coed&format=4v4&format=6v6`);
    await expect(count(page)).toHaveText('4 of 7 leagues');
    await expect(filtersButton(page)).toBeFocused();
  });
});
