// Seeds its own organization and league organizer through the local Convex backend, so the test is
// skipped with E2E_BASE_URL set.
import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { expectOnScreen, expectWhollyAboveFooter, PHONE } from './support/sticky-footer';
import { seedTenant } from './support/tenant';
import { newUser, seedUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
];
const LEAGUES = [
  { name: 'Coed 7v7 Rec', sport: 'soccer' as const, locations: ['Redfish Flats Fields'] },
];

const EIGHT_LEAGUES = [
  'Coed 7v7 Rec',
  'Monday Coed 6s',
  'Sunday Reverse Coed 4s',
  'Thursday Night Coed 2s',
  'Tuesday Kickball Social',
  'Wednesday Coed Slow-Pitch',
  'Weekend Futsal',
  'Saturday Doubles',
].map((name) => ({ name, sport: 'soccer' as const, locations: ['Redfish Flats Fields'] }));
const DESKTOP = { width: 1280, height: 900 } as const;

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

  for (const viewport of [PHONE, DESKTOP]) {
    test(`at ${viewport.width}px an org admin makes another org admin a league organizer, then undoes it`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      const admin = newUser('Admin');
      await signUp(page, admin);
      const tenant = await seedTenant({
        name: 'E2E Organizer',
        locations: LOCATIONS,
        leagues: EIGHT_LEAGUES,
      });
      await convexRun('testing:addMembership', {
        organizationSlug: tenant.slug,
        email: admin.email,
        role: 'orgAdmin',
      });
      const second = await seedUser(newUser('Second'));
      await convexRun('testing:addMembership', {
        organizationSlug: tenant.slug,
        email: second.email,
        role: 'orgAdmin',
      });

      await page.goto(`/app/organizations/${tenant.slug}/staff`);
      await expect(main(page).getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible();
      await page.locator('#email').fill('jordan.mills@example.com');
      await page.getByRole('button', { name: 'Create invite link' }).click();
      await expect(page.locator('#invite form [data-slot="field-error"]')).toHaveText(
        'Choose at least one league.',
      );

      const toggle = page.getByRole('button', { name: `Make league organizer for ${second.name}` });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const form = members(page).getByRole('form', {
        name: `Make ${second.name} a league organizer`,
      });
      await expect(form.getByRole('checkbox')).toHaveCount(EIGHT_LEAGUES.length);
      const save = form.getByRole('button', { name: 'Save' });
      await save.click();
      const error = form.locator('[data-slot="field-error"]');
      await expect(error).toHaveText('Choose at least one league.');
      const firstBox = form.getByRole('checkbox').first();
      await expect(firstBox).toBeFocused();
      if (viewport === PHONE) {
        await expectWhollyAboveFooter(page, firstBox);
        const errorBottom = (await error.boundingBox())!;
        const footerTop = (await form.locator('[data-slot="form-footer"]').boundingBox())!;
        expect(errorBottom.y + errorBottom.height).toBeLessThanOrEqual(footerTop.y);
        await expectOnScreen(page, save);
      }
      await screenshot(page, testInfo, 'staff-organizer-nothing-chosen');
      await expectAccessible(page);

      await form.getByRole('checkbox', { name: 'Coed 7v7 Rec' }).click();
      await save.click();
      const made = members(page)
        .getByRole('status')
        .filter({ hasText: 'is now a league organizer' });
      await expect(made).toContainText(`${second.name} is now a league organizer.`);
      await expect(made).toContainText('They run Coed 7v7 Rec.');
      await expect(made).toBeFocused();
      await expect(form).toHaveCount(0);
      const row = members(page).locator('#members-list > li').filter({ hasText: second.name });
      await expect(row).toContainText('League organizer for Coed 7v7 Rec');
      await screenshot(page, testInfo, 'staff-organizer-made');
      await expectAccessible(page);

      await page
        .getByRole('button', { name: `Undo making ${second.name} a league organizer` })
        .click();
      const undone = members(page).getByRole('status').filter({ hasText: 'org admin again' });
      await expect(undone).toContainText(`${second.name} is an org admin again.`);
      await expect(undone).toBeFocused();
      await expect(row).not.toContainText('Coed 7v7 Rec');
      await expect(toggle).toBeVisible();
      await screenshot(page, testInfo, 'staff-organizer-undone');
      await expectAccessible(page);
    });
  }

  for (const viewport of [PHONE, DESKTOP]) {
    test(`at ${viewport.width}px an org admin changes a league organizer's leagues, then undoes it`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize(viewport);
      const admin = newUser('Admin');
      await signUp(page, admin);
      const tenant = await seedTenant({
        name: 'E2E Assign',
        locations: LOCATIONS,
        leagues: EIGHT_LEAGUES,
      });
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

      const toggle = page.getByRole('button', {
        name: `Change leagues and programs for ${organizer.name}`,
      });
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const form = members(page).getByRole('form', {
        name: `Change ${organizer.name}'s leagues and programs`,
      });
      await expect(form.getByRole('checkbox')).toHaveCount(EIGHT_LEAGUES.length);
      const coed = form.getByRole('checkbox', { name: 'Coed 7v7 Rec' });
      await expect(coed).toHaveAttribute('aria-checked', 'true');
      await coed.click();
      const save = form.getByRole('button', { name: 'Save' });
      await save.click();
      const error = form.locator('[data-slot="field-error"]');
      await expect(error).toHaveText('Choose at least one league.');
      const firstBox = form.getByRole('checkbox').first();
      await expect(firstBox).toBeFocused();
      if (viewport === PHONE) {
        await expectWhollyAboveFooter(page, firstBox);
        await expectOnScreen(page, save);
      }
      await screenshot(page, testInfo, 'staff-assign-nothing-chosen');
      await expectAccessible(page);

      await form.getByRole('checkbox', { name: 'Monday Coed 6s' }).click();
      await form.getByRole('checkbox', { name: 'Weekend Futsal' }).click();
      await save.click();
      const saved = members(page).getByRole('status').filter({ hasText: 'are saved' });
      await expect(saved).toContainText(`${organizer.name}'s leagues and programs are saved.`);
      await expect(saved).toContainText('Monday Coed 6s');
      await expect(saved).toContainText('Weekend Futsal');
      await expect(saved).toBeFocused();
      await expect(form).toHaveCount(0);
      await expect(row).toContainText('Monday Coed 6s');
      await expect(row).toContainText('Weekend Futsal');
      await expect(row).not.toContainText('Coed 7v7 Rec');
      await screenshot(page, testInfo, 'staff-assign-saved');
      await expectAccessible(page);

      await page
        .getByRole('button', {
          name: `Undo changing ${organizer.name}'s leagues and programs`,
        })
        .click();
      const undone = members(page).getByRole('status').filter({ hasText: 'as before' });
      await expect(undone).toContainText(
        `${organizer.name} runs the same leagues and programs as before.`,
      );
      await expect(undone).toContainText('They run Coed 7v7 Rec.');
      await expect(undone).toBeFocused();
      await expect(row).toContainText('League organizer for Coed 7v7 Rec');
      await expect(row).not.toContainText('Weekend Futsal');
      await screenshot(page, testInfo, 'staff-assign-undone');
      await expectAccessible(page);
    });
  }
});
