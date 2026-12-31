import type { Page } from '@playwright/test';
import { expectAccessible, expectPanelAccessible } from './support/a11y';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { holdQueries } from './support/hold-queries';
import { otherUser, signUp } from './support/session';
import { seedSeasons, seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const SUNDAY = 'sunday-reverse-coed-4s';
const ORGANIZER_CONTEXT = 'leagues:getOrganizerContext';

async function openDetails(page: Page, role: 'admin' | 'assigned' = 'admin') {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: 'E2E League Details',
    locations: [{ name: 'North Beach Sand Courts', address: '4001 Beach Rd, Corpus Christi, TX' }],
    leagues: [
      {
        name: 'Sunday Reverse Coed 4s',
        sport: 'beachVolleyball',
        locations: ['North Beach Sand Courts'],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
      {
        name: 'Thursday Night Coed 2s',
        sport: 'beachVolleyball',
        locations: ['North Beach Sand Courts'],
        division: { gender: 'coed', playersPerSide: 2, level: 'b', ageGroup: 'adult' },
      },
    ],
  });
  await seedSeasons(tenant, SUNDAY, [
    {
      name: 'Summer 2027',
      slug: 'summer-2027',
      startDate: '2027-06-06',
      endDate: '2027-08-29',
      status: 'published',
    },
    {
      name: 'Fall 2027',
      slug: 'fall-2027',
      startDate: '2027-09-12',
      endDate: '2027-11-14',
      status: 'draft',
    },
  ]);
  if (role === 'admin') {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  } else {
    await convexRun('testing:addLeagueOrganizer', {
      organizationSlug: tenant.slug,
      email: user.email,
      leagueSlugs: [SUNDAY],
    });
  }
  const path = `/app/organizations/${tenant.slug}/leagues/${SUNDAY}`;
  await page.goto(path);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sunday Reverse Coed 4s' }),
  ).toBeVisible();
  return { tenant, path };
}

const summary = (page: Page) => page.locator('#details');
const details = (page: Page) => page.locator('#edit-league-details');
const editDetails = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Edit details' }).click();
const save = (page: Page) => details(page).getByRole('button', { name: 'Save changes' });
const status = (page: Page) => page.locator('[data-slot="save-status"]');
const chip = (page: Page, group: string, label: string) =>
  details(page).locator(`#details-${group}`).getByRole('radio', { name: label, exact: true });
const seasonRow = (page: Page, name: string) =>
  page
    .locator('#seasons-list > li, #past-seasons-list > li')
    .filter({ has: page.getByRole('heading', { name }) });

test.describe('League management: league details', () => {
  test('an admin changes the format to 6v6: draft Fall 2027 follows, published Summer 2027 keeps 4v4, and Undo returns both', async ({
    page,
  }, testInfo) => {
    await openDetails(page);
    await expect(summary(page).getByRole('heading', { name: 'League details' })).toBeVisible();
    await expect(summary(page)).toContainText('4v4');
    await expect(seasonRow(page, 'Fall 2027')).toContainText('4v4 · at least 4 players');
    await screenshot(page, testInfo, '237-league-details');
    await expectAccessible(page);

    await editDetails(page);
    await expect(details(page).getByLabel('Name')).toHaveValue('Sunday Reverse Coed 4s');
    await expect(chip(page, 'format', '4v4')).toBeChecked();
    await expect(page.locator('#details-format-description')).toHaveText(
      'Players on each side, and so the minimum roster size. A change applies to new seasons; Summer 2027 keeps 4v4.',
    );
    await screenshot(page, testInfo, '237-league-details-panel');
    await expectPanelAccessible(page);

    await chooseChip(chipLabel(details(page).locator('#details-format'), '6v6'));
    await save(page).click();

    await expect(details(page)).toHaveCount(0);
    await expect(status(page)).toContainText('League details saved.');
    await expect(status(page).getByRole('button', { name: 'Undo' })).toBeVisible();
    await expect(seasonRow(page, 'Fall 2027')).toContainText('6v6 · at least 6 players');
    await expect(seasonRow(page, 'Summer 2027')).toContainText('4v4 · at least 4 players');
    await expect(page.locator('[data-slot="league-division"]')).toHaveText('Coed · 6v6 · BB');
    await screenshot(page, testInfo, '237-league-details-saved');
    await expectAccessible(page);

    await status(page).getByRole('button', { name: 'Undo' }).click();
    await expect(status(page)).toContainText('Earlier details restored.');
    await expect(status(page).locator('[tabindex="-1"]')).toBeFocused();
    await expect(summary(page)).toContainText('4v4');
    await expect(seasonRow(page, 'Fall 2027')).toContainText('4v4 · at least 4 players');
    await expect(seasonRow(page, 'Summer 2027')).toContainText('4v4 · at least 4 players');
    await expect(page.locator('[data-slot="league-division"]')).toHaveText('Coed · 4v4 · BB');
  });

  test.describe('a save from out-of-date details', () => {
    test.use({ expectedConvexErrors: ['leagues:update'] });

    test('an organizer whose form is out of date is refused after an admin saves 6v6, and a second save keeps the admin’s 6v6', async ({
      page,
      browser,
    }, testInfo) => {
      const admin = newUser('Admin');
      const adminPage = await otherUser(browser, admin);
      try {
        const { tenant, path } = await openDetails(page, 'assigned');
        await convexRun('testing:addMembership', {
          organizationSlug: tenant.slug,
          email: admin.email,
          role: 'admin',
        });
        const held = await holdQueries(page, [ORGANIZER_CONTEXT], { holdFromStart: false });
        await page.reload();
        await editDetails(page);
        await expect(details(page).getByLabel('Name')).toHaveValue('Sunday Reverse Coed 4s');
        held.holdNextAnswer();

        await adminPage.goto(path);
        await editDetails(adminPage);
        await chooseChip(chipLabel(details(adminPage).locator('#details-format'), '6v6'));
        await save(adminPage).click();
        await expect(status(adminPage)).toContainText('League details saved.');
        await expect.poll(() => held.isHolding()).toBe(true);
        await expect(chip(page, 'format', '4v4')).toBeChecked();

        await details(page).getByLabel('Name').fill('Sunday Sand Coed 4s');
        await details(page).getByLabel('Name').blur();
        await save(page).click();

        const alert = details(page).locator('[data-slot="alert"]');
        await expect(alert).toContainText(
          'Someone else changed this league while you were editing.',
        );
        await expect(alert).toContainText('Check the details and save again.');
        await expect(alert).toHaveAttribute('role', 'alert');
        await expect(alert).toBeFocused();
        await expect(details(page).getByLabel('Name')).toHaveValue('Sunday Sand Coed 4s');
        await expect(chip(page, 'format', '6v6')).toBeChecked();
        await expect(page.locator('#league-name-error')).toHaveCount(0);
        await screenshot(page, testInfo, '322-league-details-changed');
        await expectPanelAccessible(page);

        // A save resolves only once the held league query catches up.
        held.release();
        await save(page).click();
        await expect(status(page)).toContainText('League details saved.');
        await expect(alert).toHaveCount(0);

        await adminPage.reload();
        await editDetails(adminPage);
        await expect(details(adminPage).getByLabel('Name')).toHaveValue('Sunday Sand Coed 4s');
        await expect(chip(adminPage, 'format', '6v6')).toBeChecked();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Sunday Sand Coed 4s' }),
        ).toBeVisible();
      } finally {
        await adminPage.context().close();
      }
    });
  });
});
