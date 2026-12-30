// Seeds its own organization and manager through the local Convex backend, so the test is
// skipped with E2E_BASE_URL set.
import type { Page } from '@playwright/test';
import { expectAccessible, expectPanelAccessible } from './support/a11y';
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
const LEAGUES = ['Coed 7v7 Rec', 'Sunday Reverse Coed 4s'].map((name) => ({
  ...{ name, sport: 'soccer' as const, locations: ['Redfish Flats Fields'] },
}));

const main = (page: Page) => page.getByRole('main');
const panel = (page: Page) => page.locator('#member-access');

test.describe('Staff: one person', () => {
  test('an owner changes what a manager runs, then removes them, and the list follows each step', async ({
    page,
  }, testInfo) => {
    const owner = newUser('Owner');
    await signUp(page, owner);
    const tenant = await seedTenant({ name: 'E2E Role', locations: LOCATIONS, leagues: LEAGUES });
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: owner.email,
      role: 'owner',
    });
    const manager = await seedUser(newUser('Manager'));
    await convexRun('testing:addLeagueOrganizer', {
      organizationSlug: tenant.slug,
      email: manager.email,
      leagueSlugs: ['coed-7v7-rec'],
    });

    await page.goto(`/app/organizations/${tenant.slug}/staff`);
    const row = main(page).getByRole('button', { name: manager.email });
    await expect(row).toContainText('Manager of Coed 7v7 Rec');
    await screenshot(page, testInfo, 'staff-list');
    await expectAccessible(page);

    await row.click();
    await expect(page).toHaveURL(/\?member=/);
    await expect(panel(page).getByRole('radio', { name: 'Manager' })).toBeChecked();
    await expect(panel(page).getByRole('checkbox', { name: 'Coed 7v7 Rec' })).toBeChecked();
    await screenshot(page, testInfo, 'staff-member');
    await expectPanelAccessible(page);
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect(row).toBeFocused();

    await row.click();
    await panel(page).getByRole('checkbox', { name: 'Sunday Reverse Coed 4s' }).click();
    await panel(page).getByRole('button', { name: 'Save' }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(row).toContainText('Manager of 2 programs');
    await expect(row).toBeFocused();
    const saved = main(page).getByText(`${manager.name}'s leagues and programs are saved.`);
    await expect(saved).toBeVisible();
    await screenshot(page, testInfo, 'staff-saved');

    await row.click();
    await expect(
      panel(page).getByRole('checkbox', { name: 'Sunday Reverse Coed 4s' }),
    ).toBeChecked();
    await panel(page).getByRole('button', { name: 'Remove from staff' }).click();
    const dialog = page.getByRole('alertdialog', {
      name: `Remove ${manager.name} from the staff?`,
    });
    await expect(dialog).toContainText('Their access ends at once.');
    await screenshot(page, testInfo, 'staff-remove');
    await dialog.getByRole('button', { name: 'Remove from staff' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel(page)).toHaveCount(0);
    await expect(row).toHaveCount(0);
    const removed = main(page)
      .getByRole('status')
      .filter({ hasText: `${manager.name} is no longer on the staff.` });
    await expect(removed.locator('[tabindex="-1"]')).toBeFocused();
    await expect(page).toHaveURL(/\/staff$/);
    await screenshot(page, testInfo, 'staff-removed');
    await expectAccessible(page);
  });
});
