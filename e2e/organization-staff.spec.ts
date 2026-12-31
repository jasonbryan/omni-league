import type { Page } from '@playwright/test';
import { expectAccessible, expectPanelAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { seedTenant, type TenantSeed } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
];
const LEAGUES: NonNullable<TenantSeed['leagues']> = [
  { name: 'Coed 7v7 Rec', sport: 'soccer', locations: ['Redfish Flats Fields'] },
  {
    name: 'Wednesday Coed Slow-Pitch',
    sport: 'softball',
    locations: ['Redfish Flats Fields'],
    status: 'draft',
  },
];
const DAY = 24 * 60 * 60 * 1000;

type Role = 'owner' | 'admin' | 'assigned';

async function memberOf(page: Page, role: Role | null, seed: TenantSeed = {}) {
  const user = newUser('Owner');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Staff', ...seed });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
  return { user, tenant, base: `/app/organizations/${tenant.slug}` };
}

async function openStaff(
  page: Page,
  seed: TenantSeed = { locations: LOCATIONS, leagues: LEAGUES },
) {
  const org = await memberOf(page, 'owner', seed);
  await page.goto(`${org.base}/staff`);
  await expect(main(page).getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible();
  return org;
}

const main = (page: Page) => page.getByRole('main');
const form = (page: Page) => page.locator('#invite form');
const createButton = (page: Page) =>
  form(page).getByRole('button', { name: /^Create invite link/ });
const pendingRows = (page: Page) => page.locator('#pending-list > li');
const memberRows = (page: Page) => page.locator('#members-list > li');
const linkField = (page: Page) => page.locator('#invite-link');
const inviteButton = (page: Page) => main(page).getByRole('button', { name: 'Invite staff' });

async function invite(page: Page, email: string, leagues: string[] = []) {
  await inviteButton(page).click();
  await page.locator('#email').fill(email);
  if (leagues.length === 0) await page.getByRole('radio', { name: 'Admin' }).check();
  for (const league of leagues) await page.getByRole('checkbox', { name: league }).click();
  await createButton(page).click();
}

test.describe('Staff: inviting', () => {
  test('a manager invite shows the link once; the list shows it pending with no link; a reload shows no link', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await openStaff(page);
    await expect(page).toHaveTitle(`Staff | ${tenant.name} | Omni League`);
    await expect(memberRows(page)).toHaveCount(1);
    await expect(memberRows(page).first()).toContainText('(you)');
    await expect(memberRows(page).first()).toContainText(/Owner$/);
    await expect(page.getByText('No pending invites')).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    await screenshot(page, testInfo, '67-staff-empty');
    await expectAccessible(page);

    await inviteButton(page).click();
    await expect(page.getByRole('radio', { name: 'Manager' })).toBeChecked();
    await expectPanelAccessible(page);

    await page.locator('#email').fill('  Dana.Whitlock@Example.com ');
    await page.getByRole('checkbox', { name: 'Wednesday Coed Slow-Pitch' }).click();
    await screenshot(page, testInfo, '67-staff-filled');
    await createButton(page).click();

    const heading = page.getByRole('heading', { name: 'Invite link ready' });
    await expect(heading).toBeFocused();
    await expect(page.locator('#invite')).toContainText(
      'Send this link to dana.whitlock@example.com yourself, by email or text. It works until ',
    );
    await expect(page.locator('#invite')).toContainText('This is the only time the link is shown.');
    await expect(form(page)).toHaveCount(0);
    const link = await linkField(page).inputValue();
    const origin = new URL(page.url()).origin;
    expect(link).toMatch(new RegExp(`^${origin}/invites/accept#[A-Za-z0-9_-]{43}$`));
    await screenshot(page, testInfo, '67-staff-link');
    await expectPanelAccessible(page);

    await expect(pendingRows(page)).toHaveCount(1);
    await expect(pendingRows(page).first()).toContainText('dana.whitlock@example.com');
    await expect(pendingRows(page).first()).toContainText('Manager of Wednesday Coed Slow-Pitch');
    await expect(pendingRows(page).first()).toContainText('Expires ');
    await expect(memberRows(page)).toHaveCount(1);
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(linkField(page)).toHaveCount(0);
    await expect(inviteButton(page)).toBeFocused();
    await expect(pendingRows(page).first().locator('textarea, a')).toHaveCount(0);
    const token = link.split('#')[1];
    expect(await pendingRows(page).first().innerHTML()).not.toContain(token);

    await page.reload();
    await expect(pendingRows(page)).toHaveCount(1);
    await expect(linkField(page)).toHaveCount(0);
    expect(await page.content()).not.toContain(token);
    expect(page.url()).not.toContain(token);
    await screenshot(page, testInfo, '67-staff-reloaded');
    await expectAccessible(page);
    void base;
  });
});

test.describe('Staff: revoking', () => {
  test('the panel of an invite revokes it at once; the status is above the list with focus; the address can be invited again', async ({
    page,
  }, testInfo) => {
    let dialogs = 0;
    page.on('dialog', (dialog) => {
      dialogs++;
      void dialog.dismiss();
    });
    const { tenant } = await openStaff(page);
    for (const email of ['dana@example.com', 'erin@example.com']) {
      await convexRun('testing:addInvite', {
        organizationSlug: tenant.slug,
        email,
        role: 'admin',
        expiresAt: Date.now() + 14 * DAY,
      });
    }
    await expect(pendingRows(page)).toHaveCount(2);

    await pendingRows(page).getByRole('button', { name: 'dana@example.com' }).click();
    await expect(page).toHaveURL(/\?invite=/);
    await expectPanelAccessible(page);
    await page.getByRole('button', { name: 'Revoke invite' }).click();
    const question = page.getByRole('alertdialog');
    await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await question.getByRole('button', { name: 'Revoke invite' }).click();
    const status = page.getByRole('status').filter({ hasText: 'Invite to dana@example.com' });
    await expect(status).toContainText('revoked. Its link no longer works.');
    await expect(status.locator('[tabindex="-1"]')).toBeFocused();
    await expect(page).toHaveURL(/\/staff$/);
    await expect(pendingRows(page)).toHaveCount(1);
    await expect(pendingRows(page).first()).toContainText('erin@example.com');
    expect(dialogs).toBe(0);
    await screenshot(page, testInfo, '67-staff-revoked');
    await expectAccessible(page);

    await invite(page, 'dana@example.com');
    await expect(page.getByRole('heading', { name: 'Invite link ready' })).toBeFocused();
    await expect(pendingRows(page)).toHaveCount(2);
  });
});
