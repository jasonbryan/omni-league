import type { Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible, tabKey } from './support/a11y';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { overlayPanes } from './support/overlay';
import { fetchRawHtml } from './support/raw-html';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { connectAccount, seedTenant, type TenantSeed } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
  {
    name: 'Pelican Shoals Sand Courts',
    address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
  },
];

const LEAGUES: NonNullable<TenantSeed['leagues']> = [
  { name: 'Coed 7v7 Rec', sport: 'soccer', locations: ['Redfish Flats Fields'] },
  {
    name: 'Tuesday Coed Slow-Pitch',
    sport: 'softball',
    locations: ['Redfish Flats Fields'],
    status: 'draft',
  },
];

const COED = 'coed-7v7-rec';
const SLOW_PITCH = 'tuesday-coed-slow-pitch';

const SEASONS = [
  ['spring-2037', 'Spring 2037', '2037-03-03', '2037-05-12', '2037-02-17', 'draft'],
  ['summer-2037', 'Summer 2037', '2037-06-02', '2037-08-25', '2037-05-19', 'published'],
  ['fall-2037', 'Fall 2037', '2037-09-08', '2037-11-10', '2037-08-25', 'draft'],
] as const;

type Role = 'admin' | 'assigned';

async function memberOf(page: Page, role: Role, assigned: string[] = [COED]) {
  const user = newUser(role === 'admin' ? 'Admin' : 'Organizer');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E Publish Season',
    locations: LOCATIONS,
    leagues: LEAGUES,
  });
  const memberships =
    role === 'admin'
      ? convexRun('testing:addMembership', {
          organizationSlug: tenant.slug,
          email: user.email,
          role,
        })
      : convexRun('testing:addLeagueOrganizer', {
          organizationSlug: tenant.slug,
          email: user.email,
          leagueSlugs: assigned,
        });
  const rows = [
    ...SEASONS.map((season) => [COED, season] as const),
    [SLOW_PITCH, SEASONS[0]] as const,
  ].map(([leagueSlug, [slug, name, startDate, endDate, registrationDeadline, status]]) =>
    convexRun('testing:seedSeason', {
      organizationSlug: tenant.slug,
      leagueSlug,
      name,
      slug,
      startDate,
      endDate,
      registrationDeadline,
      playersPerSide: leagueSlug === COED ? 7 : 10,
      minimumRosterSize: leagueSlug === COED ? 7 : 10,
      status,
    }),
  );
  await Promise.all([memberships, ...rows]);
  return { user, tenant, base: `/app/organizations/${tenant.slug}` };
}

const main = (page: Page) => page.getByRole('main');
const rows = (page: Page) => page.locator('#seasons-list > li');
const row = (page: Page, season: string) => rows(page).filter({ hasText: season });
const status = (page: Page, season: string) =>
  row(page, season).locator('[data-slot="badge"]').first();
const dialog = (page: Page) => page.getByRole('alertdialog');
const publishButton = (page: Page, season: string) =>
  page.getByRole('button', { name: `Publish ${season}` });
const result = (page: Page) =>
  main(page).locator(
    'section[aria-labelledby="seasons-heading"] [data-slot="alert"][role="status"]',
  );

test.describe('League management: publishing a season', () => {
  test('confirming publishes it: Published in the list, the result announced and focused, and the dialog names the league and the deadline', async ({
    page,
    request,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'admin');
    await connectAccount(tenant);
    await page.goto(`${base}/leagues/${COED}`);
    await expect(rows(page)).toHaveCount(3);
    await expect(rows(page).locator('h3')).toHaveText(['Fall 2037', 'Summer 2037', 'Spring 2037']);
    await expect(publishButton(page, 'Summer 2037')).toHaveCount(0);
    await screenshot(page, testInfo, '126-seasons-draft-rows');
    await expectAccessible(page);
    await publishButton(page, 'Fall 2037').click();

    await expect(dialog(page)).toBeVisible();
    expect(await overlayPanes(page)).toEqual([{ inContainer: true, inPopover: false }]);
    await expect(dialog(page).getByRole('heading')).toHaveText('Publish Fall 2037?');
    await expect(dialog(page)).toContainText(
      'It will appear on Coed 7v7 Rec’s public page, and players can register until Aug 25, 2037. Seasons can’t be unpublished yet.',
    );
    await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('app-league-management')).toHaveAttribute('inert', '');
    await screenshot(page, testInfo, '126-publish-confirm');
    // The modal holds focus, so the page-wide Tab walk (which expects to leave the page) does not
    // apply: axe, and a Tab that cycles inside the dialog.
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
    await page.keyboard.press(tabKey(page));
    await expect(dialog(page).getByRole('button', { name: 'Publish season' })).toBeFocused();
    await page.keyboard.press(tabKey(page));
    await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press(`Shift+${tabKey(page)}`);
    await expect(dialog(page).getByRole('button', { name: 'Publish season' })).toBeFocused();

    await dialog(page).getByRole('button', { name: 'Publish season' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(status(page, 'Fall 2037')).toHaveText('Published');
    await expect(row(page, 'Fall 2037').getByRole('button')).toHaveCount(0);
    await expect(result(page)).toContainText('Fall 2037 is published.');
    await expect(result(page)).toContainText('It’s on the league’s public page now.');
    await expect(result(page)).toBeFocused();
    await expect(page.locator('app-league-management')).not.toHaveAttribute('inert', '');
    await expect(result(page).getByRole('link', { name: 'View season page' })).toHaveAttribute(
      'href',
      `/organizations/${tenant.slug}/leagues/${COED}/seasons/fall-2037`,
    );
    const [resultBox, listBox] = await Promise.all([
      result(page).boundingBox(),
      page.locator('#seasons-list').boundingBox(),
    ]);
    expect(resultBox!.y).toBeLessThan(listBox!.y);
    await screenshot(page, testInfo, '126-publish-done');
    await expectAccessible(page);

    await expect(publishButton(page, 'Spring 2037')).toBeVisible();
    const raw = await fetchRawHtml(request, tenant.path);
    expect(raw.html).not.toContain('Spring 2037');
  });
});
