import type { Page } from '@playwright/test';
import { expectAccessible, expectPanelAccessible } from './support/a11y';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { fetchRawHtml } from './support/raw-html';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { seedTenant, type TenantSeed } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
  {
    name: 'Pelican Shoals Sand Courts',
    address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
  },
];

type Role = 'orgAdmin' | 'leagueOrganizer';

async function memberOf(page: Page, role: Role | null, seed: TenantSeed = {}) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Leagues', ...seed });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
  return { user, tenant, base: `/app/organizations/${tenant.slug}` };
}

const form = (page: Page) => page.locator('#create-league form');
const submit = (page: Page) => form(page).getByRole('button', { name: /^Create draft league/ });
const leagueRows = (page: Page) => page.locator('#leagues-list > li');
const createButton = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Create a league', exact: true });
const notice = (page: Page) =>
  page.getByRole('main').getByRole('status').filter({ hasText: 'created' });

test.describe('Leagues: creating a draft', () => {
  test('creates a draft in the panel: it closes, the list shows Draft and says so, and nothing is on the public page', async ({
    page,
    request,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin', { locations: LOCATIONS });
    await page.goto(`${base}/leagues`);
    await expect(page).toHaveTitle(`Leagues | ${tenant.name} | Omni League`);
    await expect(page.getByText('No leagues yet')).toBeVisible();
    await screenshot(page, testInfo, '66-leagues-empty');
    await expectAccessible(page);

    await createButton(page).click();
    await expect(page.locator('#name')).toBeFocused();
    await page.locator('#name').fill('  Sunday Reverse Coed 4s ');
    await chooseChip(chipLabel(page, 'Beach volleyball'));
    await expect(page.getByRole('radio', { name: '4v4' })).toBeChecked();
    await page.getByRole('checkbox', { name: 'Pelican Shoals Sand Courts' }).click();
    await screenshot(page, testInfo, '66-leagues-filled');
    await expectPanelAccessible(page);
    await submit(page).click();

    await expect(form(page)).toHaveCount(0);
    await expect(notice(page)).toContainText('Sunday Reverse Coed 4s created as a draft.');
    await expect(notice(page).getByRole('link', { name: 'Add the first season' })).toBeVisible();
    await expect(createButton(page)).toBeFocused();

    await expect(leagueRows(page)).toHaveCount(1);
    const row = leagueRows(page).first();
    await expect(row.locator('h3')).toHaveText('Sunday Reverse Coed 4s');
    await expect(row.locator('[data-slot="badge"]')).toHaveText(['Draft', 'Beach volleyball']);
    await expect(row.locator('[data-slot="league-division"]')).toHaveText('Coed · 4v4 · Rec');
    await expect(row).toContainText('Pelican Shoals Sand Courts');
    await screenshot(page, testInfo, '66-leagues-created');
    await expectAccessible(page);

    const raw = await fetchRawHtml(request, tenant.path);
    expect(raw.status).toBe(200);
    expect(raw.html).not.toContain('Sunday Reverse Coed 4s');
    await page.goto(tenant.path);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(tenant.name);
    await expect(page.locator('body')).not.toContainText('Sunday Reverse Coed 4s');
  });
});

test.describe('who may open Leagues', () => {
  test('an org admin of another organization is refused', async ({ page, browser }) => {
    const owner = await memberOf(page, 'orgAdmin', {
      locations: LOCATIONS,
      leagues: [
        {
          name: 'Hidden Draft',
          sport: 'soccer',
          locations: ['Redfish Flats Fields'],
          status: 'draft',
        },
      ],
    });
    const intruder = await browser.newPage({ baseURL });
    try {
      await memberOf(intruder, 'orgAdmin');
      await intruder.goto(`${owner.base}/leagues`);
      await expect(
        intruder.getByRole('heading', { level: 1, name: 'You can’t manage this organization' }),
      ).toBeVisible();
      await expect(intruder.locator('body')).not.toContainText('Hidden Draft');
    } finally {
      await intruder.context().close();
    }
  });
});
