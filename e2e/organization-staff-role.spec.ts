// Seeds its own organization and league organizer through the local Convex backend, so the test is
// skipped with E2E_BASE_URL set.
import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { seedTenant } from './support/tenant';
import { newUser, seedUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
];
const LEAGUES = [
  { name: 'Coed 7v7 Rec', sport: 'soccer' as const, locations: ['Redfish Flats Fields'] },
];

const main = (page: Page) => page.getByRole('main');
const members = (page: Page) => page.locator('section[aria-labelledby="members-heading"]');

test.describe('Staff: changing a role', () => {
  test('an org admin makes a league organizer an org admin, then undoes it', async ({
    page,
  }, testInfo) => {
    const admin = newUser('Admin');
    await signUp(page, admin);
    const tenant = await seedTenant({ name: 'E2E Role', locations: LOCATIONS, leagues: LEAGUES });
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: admin.email,
      role: 'orgAdmin',
    });
    const organizer = await seedUser(newUser('Organizer'));
    await convexRun('testing:addLeagueOrganizer', {
      organizationSlug: tenant.slug,
      email: organizer.email,
      leagueSlugs: ['coed-7v7-rec'],
    });

    await page.goto(`/app/organizations/${tenant.slug}/staff`);
    await expect(main(page).getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible();
    const row = members(page).locator('#members-list > li').filter({ hasText: organizer.name });
    await expect(row).toContainText('League organizer for Coed 7v7 Rec');
    await expect(
      members(page)
        .locator('#members-list > li')
        .filter({ hasText: admin.name })
        .getByRole('button'),
    ).toHaveCount(0);

    await page.getByRole('button', { name: `Make org admin for ${organizer.name}` }).click();
    const promoted = members(page).getByRole('status');
    await expect(promoted).toContainText(`${organizer.name} is now an org admin.`);
    await expect(promoted).toContainText(
      `They can manage everything in ${tenant.name}, including staff.`,
    );
    await expect(promoted).toBeFocused();
    await expect(row).toContainText('Org admin');
    await expect(row).not.toContainText('Coed 7v7 Rec');
    await screenshot(page, testInfo, 'staff-role-promoted');
    await expectAccessible(page);

    await page.getByRole('button', { name: `Undo making ${organizer.name} an org admin` }).click();
    const undone = members(page).getByRole('status');
    await expect(undone).toContainText(`${organizer.name} is a league organizer again.`);
    await expect(undone).toBeFocused();
    await expect(row).toContainText('League organizer for Coed 7v7 Rec');
    await expect(
      page.getByRole('button', { name: `Make org admin for ${organizer.name}` }),
    ).toBeVisible();
    await screenshot(page, testInfo, 'staff-role-undone');
    await expectAccessible(page);
  });
});
