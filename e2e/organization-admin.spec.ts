import type { Locator, Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { seedTenant, type Tenant } from './support/tenant';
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

type SeededLeague = NonNullable<Parameters<typeof seedTenant>[0]>['leagues'];

async function memberOf(
  page: Page,
  role: Role | null,
  locations: { name: string; address: string }[] = [],
  leagues: SeededLeague = [],
) {
  const user = newUser('Admin');
  await signUp(page, user);
  return { user, ...(await seedFor(user.email, role, locations, leagues)) };
}

async function seedFor(
  email: string,
  role: Role | null,
  locations: { name: string; address: string }[],
  leagues: SeededLeague = [],
): Promise<{ tenant: Tenant; base: string }> {
  const tenant = await seedTenant({ name: 'E2E Admin', locations, leagues });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email,
      role,
    });
  }
  return { tenant, base: `/app/organizations/${tenant.slug}` };
}

const main = (page: Page) => page.getByRole('main');
const nameField = (page: Page) => page.locator('#name');
const addressField = (page: Page) => page.locator('#address');
const addForm = (page: Page) => page.locator('#add-location form');
const addButton = (page: Page) => addForm(page).getByRole('button', { name: /^Add location/ });
const listRows = (page: Page) => page.locator('#locations-list > app-location-row');

async function openMenu(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Navigation' });
  await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();
  return dialog;
}

async function adminNav(page: Page, organizationName: string): Promise<Locator> {
  const dialog = await openMenu(page);
  return dialog.getByRole('navigation', { name: `${organizationName} admin` });
}

test.describe('the admin area: entry and navigation', () => {
  test('an org admin reaches Locations from /app through the sidebar and the navigation', async ({
    page,
  }) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin');
    await expect(page).toHaveURL(`${baseURL}/app`);
    const account = await openMenu(page);
    await account
      .getByRole('navigation', { name: 'Your account' })
      .getByRole('link', { name: tenant.name })
      .click();
    await expect(page).toHaveURL(`${baseURL}${base}`);
    await expect(page).toHaveTitle(`Overview | ${tenant.name} | Omni League`);
    await expect(main(page).getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();

    const nav = await adminNav(page, tenant.name);
    await nav.getByRole('link', { name: 'Locations' }).click();
    await expect(page).toHaveURL(`${baseURL}${base}/locations`);
    await expect(page).toHaveTitle(`Locations | ${tenant.name} | Omni League`);
    await expect(main(page).getByRole('heading', { level: 1, name: 'Locations' })).toBeVisible();
  });
});

test.describe('Locations', () => {
  test('adds a location in a panel: the panel closes, and the list and the public page show it', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/locations`);
    const open = main(page).getByRole('button', { name: 'Add a location' });
    await open.click();
    await expect(nameField(page)).toBeFocused();
    await nameField(page).fill('  Mustang Courts ');
    await addressField(page).fill('1 Mustang Way, Port Aransas, TX 78373');
    await addButton(page).click();

    const status = main(page).getByRole('status').filter({ hasText: 'added' });
    await expect(status).toContainText('Mustang Courts added.');
    await expect(status).toContainText('It’s on your public page now.');
    await expect(addForm(page)).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(listRows(page)).toHaveCount(1);
    await expect(listRows(page).first()).toContainText('Mustang Courts');
    await screenshot(page, testInfo, '65-locations-added');
    await expectAccessible(page);

    await page.goto(`/organizations/${tenant.slug}`);
    const publicLocation = page.locator('#location-1');
    await expect(publicLocation.locator('h3')).toHaveText('Mustang Courts');
    await expect(publicLocation).toContainText('1 Mustang Way, Port Aransas, TX 78373');
  });
});

test.describe('who may open the admin area', () => {
  function sentFrames(page: Page): string[] {
    const frames: string[] = [];
    page.on('websocket', (socket) => {
      socket.on('framesent', (frame) => {
        frames.push(String(frame.payload));
      });
    });
    return frames;
  }

  for (const [label, role] of [
    ['a league organizer of the organization', 'leagueOrganizer'],
    ['a signed-in user with no membership', null],
  ] as const) {
    test(`${label} sees the no-access view on every admin path, and no location data is requested`, async ({
      page,
    }) => {
      const user = newUser('Outsider');
      await signUp(page, user);
      const { tenant, base } = await seedFor(user.email, role, LOCATIONS);
      const frames = sentFrames(page);
      for (const path of [`${base}/locations`, base]) {
        await page.goto(path);
        await expect(
          main(page).getByRole('heading', {
            level: 1,
            name: 'You can’t manage this organization',
          }),
        ).toBeVisible();
        await expect(page).toHaveTitle('You can’t manage this organization | Omni League');
        await expect(main(page)).toContainText(
          'Only its org admins can open the admin area. If you should have access, ask one of them to invite you as an org admin.',
        );
        const adminNavigation = page.getByRole('navigation', { name: `${tenant.name} admin` });
        await expect(adminNavigation).toHaveCount(0);
        const menu = page.getByRole('button', { name: 'Open navigation' });
        await menu.tap();
        const sheet = page.getByRole('dialog', { name: 'Navigation' });
        await expect(sheet.getByRole('navigation', { name: 'Your account' })).toBeVisible();
        await expect(adminNavigation).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
        await expect(page.locator('body')).not.toContainText(LOCATIONS[0].name);
        // The home sidebar lists the organizations this user belongs to, so the page itself is checked.
        await expect(main(page)).not.toContainText(tenant.name);
      }
      expect(frames.join('\n')).toContain('organizations:getAdminContext');
      expect(frames.join('\n')).not.toContain('locations:listForAdmin');
      await main(page).getByRole('link', { name: 'Go to your organizations' }).click();
      await expect(page).toHaveURL(`${baseURL}/app`);
    });
  }
});
