// Seeds its own organization and manager through the local Convex backend, so the test is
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
  test('an owner makes a manager an admin, then undoes it', async ({ page }, testInfo) => {
    const owner = newUser('Owner');
    await signUp(page, owner);
    const tenant = await seedTenant({ name: 'E2E Role', locations: LOCATIONS, leagues: LEAGUES });
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: owner.email,
      role: 'owner',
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
    await expect(row).toContainText('Manager for Coed 7v7 Rec');
    await expect(
      members(page)
        .locator('#members-list > li')
        .filter({ hasText: owner.name })
        .getByRole('button'),
    ).toHaveCount(0);

    await page.getByRole('button', { name: `Make admin for ${organizer.name}` }).click();
    const promoted = members(page).getByRole('status');
    await expect(promoted).toContainText(`${organizer.name} is now an admin.`);
    await expect(promoted).toContainText(
      `They can manage everything in ${tenant.name} but Stripe, platform bills, owners, and admins.`,
    );
    await expect(promoted).toBeFocused();
    await expect(row).toContainText('Admin');
    await expect(row).not.toContainText('Coed 7v7 Rec');
    await screenshot(page, testInfo, 'staff-role-promoted');
    await expectAccessible(page);

    await page.getByRole('button', { name: `Undo making ${organizer.name} an admin` }).click();
    const undone = members(page).getByRole('status');
    await expect(undone).toContainText(`${organizer.name} is a manager again.`);
    await expect(undone).toBeFocused();
    await expect(row).toContainText('Manager for Coed 7v7 Rec');
    await expect(
      page.getByRole('button', { name: `Make admin for ${organizer.name}` }),
    ).toBeVisible();
    await screenshot(page, testInfo, 'staff-role-undone');
    await expectAccessible(page);
  });
});
