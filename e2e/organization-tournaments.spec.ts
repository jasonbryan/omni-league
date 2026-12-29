import type { Page } from '@playwright/test';
import {
  axeScan,
  describeViolations,
  expectAccessible,
  expectPanelAccessible,
} from './support/a11y';
import { chipLabel } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { connectAccount, dateFromToday, seedTenant, type TenantSeed } from './support/tenant';
import { seedTournament } from './support/tournament';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATIONS = [
  {
    name: 'Pelican Shoals Sand Courts',
    address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418',
  },
];

type Role = 'orgAdmin' | 'leagueOrganizer';

async function memberOf(page: Page, role: Role | null, seed: TenantSeed = {}) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Tournaments', locations: LOCATIONS, ...seed });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
  return { user, tenant, url: `/app/organizations/${tenant.slug}/tournaments` };
}

const main = (page: Page) => page.getByRole('main');
const form = (page: Page) => page.locator('#create-tournament form');
const submit = (page: Page) => form(page).getByRole('button', { name: /^Create draft tournament/ });
const rows = (page: Page) => page.locator('#tournaments-list > li');
const createButton = (page: Page) =>
  page.getByRole('main').getByRole('button', { name: 'Create a tournament', exact: true });
const notice = (page: Page) =>
  page.getByRole('main').getByRole('status').filter({ hasText: 'created' });

const PELICAN = LOCATIONS[0].name;

async function managedBy(page: Page, role: Role | null) {
  const { user, tenant } = await memberOf(page, role);
  await connectAccount(tenant);
  const publicPath = await seedTournament(tenant, {
    name: 'Winter Doubles Classic',
    slug: 'winter-doubles-classic',
    locations: [PELICAN],
    division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
    startDate: dateFromToday(40),
    endDate: dateFromToday(41),
    registrationDeadline: dateFromToday(30),
    status: 'draft',
  });
  return {
    user,
    tenant,
    publicPath,
    managePath: `/app/organizations/${tenant.slug}/tournaments/winter-doubles-classic`,
  };
}

const publishDialog = (page: Page) => page.getByRole('alertdialog');
const publishButton = (page: Page) => main(page).getByRole('button', { name: 'Publish' });
const stateBadge = (page: Page) => main(page).locator('h1 + div [data-slot="badge"]').first();

test.describe('Tournaments: the management page and Publish', () => {
  test('an org admin publishes: Cancel changes nothing, Publish confirms, and the public page then answers 200', async ({
    page,
  }, testInfo) => {
    const { tenant, publicPath, managePath } = await managedBy(page, 'orgAdmin');
    await page.goto(managePath);
    await expect(page).toHaveTitle(`Winter Doubles Classic | ${tenant.name} | Omni League`);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Winter Doubles Classic' }),
    ).toBeVisible();
    await expect(stateBadge(page)).toHaveText('Draft');
    await expect(main(page).getByText('Coed · 2v2 · Open')).toBeVisible();
    await expect(main(page).getByText(LOCATIONS[0].address)).toBeVisible();
    await screenshot(page, testInfo, 'tournament-draft');
    await expectAccessible(page);
    expect((await page.request.get(publicPath)).status()).toBe(404);

    await publishButton(page).click();
    await expect(publishDialog(page)).toContainText('Publish Winter Doubles Classic?');
    await expect(publishDialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await screenshot(page, testInfo, 'tournament-publish-dialog');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
    await publishDialog(page).getByRole('button', { name: 'Cancel' }).click();
    await expect(publishDialog(page)).toHaveCount(0);
    await expect(publishButton(page)).toBeFocused();
    await expect(stateBadge(page)).toHaveText('Draft');
    expect((await page.request.get(publicPath)).status()).toBe(404);

    await publishButton(page).click();
    await publishDialog(page).getByRole('button', { name: 'Publish tournament' }).click();
    await expect(publishDialog(page)).toHaveCount(0);
    await expect(stateBadge(page)).toHaveText('Published');
    const notice = main(page).getByRole('status').filter({ hasText: 'is published.' });
    await expect(notice).toContainText('Winter Doubles Classic is published.');
    await expect(notice).toBeFocused();
    await expect(publishButton(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'tournament-published');
    await expectAccessible(page);
    expect((await page.request.get(publicPath)).status()).toBe(200);

    await notice.getByRole('link', { name: 'View public page' }).click();
    await expect(page).toHaveURL(publicPath);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Winter Doubles Classic' }),
    ).toBeVisible();
    await expect(page.locator('#registration')).toContainText('Registration open · closes');
  });
});

async function assignedTo(page: Page, tournamentSlugs: string[]) {
  const managed = await managedBy(page, null);
  await seedTournament(managed.tenant, {
    name: 'Spring Open',
    slug: 'spring-open',
    locations: [PELICAN],
    startDate: dateFromToday(80),
    endDate: dateFromToday(80),
    registrationDeadline: dateFromToday(70),
    status: 'draft',
  });
  await convexRun('testing:addLeagueOrganizer', {
    organizationSlug: managed.tenant.slug,
    email: managed.user.email,
    leagueSlugs: [],
    tournamentSlugs,
  });
  return managed;
}

const PELICAN_AND_REDFISH = [
  ...LOCATIONS,
  { name: 'Redfish Flats Fields', address: '880 Redfish Flats Ln, Rockport, TX 78382' },
];

async function copyable(page: Page, role: Role | null = 'orgAdmin') {
  const { user, tenant } = await memberOf(page, role, { locations: PELICAN_AND_REDFISH });
  await seedTournament(tenant, {
    name: 'Gulf Coast Beach Open',
    slug: 'gulf-coast-beach-open',
    locations: ['Redfish Flats Fields'],
    division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
    startDate: dateFromToday(40),
    endDate: dateFromToday(41),
    registrationDeadline: dateFromToday(30),
    maximumTeams: 12,
  });
  const tournaments = `/app/organizations/${tenant.slug}/tournaments`;
  return {
    user,
    tenant,
    tournaments,
    managePath: `${tournaments}/gulf-coast-beach-open`,
    copyPath: `${tournaments}?copyOf=gulf-coast-beach-open#create-tournament`,
  };
}

const copyLink = (page: Page) => main(page).getByRole('link', { name: 'Copy to a new tournament' });
const copyNote = (page: Page) => form(page).locator('[data-slot="copy-note"]');

test.describe('Tournaments: copying one to run it again', () => {
  test('Copy opens the form filled with blank dates and the next free address, and creating it adds a new draft', async ({
    page,
  }, testInfo) => {
    const { tournaments, managePath } = await copyable(page);
    await page.goto(managePath);
    await expect(copyLink(page)).toBeVisible();
    await screenshot(page, testInfo, 'tournament-copy-action');
    await expectAccessible(page);

    await copyLink(page).click();
    await expect(page).toHaveURL(`${tournaments}?copyOf=gulf-coast-beach-open#create-tournament`);
    await expect(page.locator('#name')).toHaveValue('Gulf Coast Beach Open');
    await expect(page.locator('#slug')).toHaveValue('gulf-coast-beach-open-2');
    await expect(chipLabel(page, 'Beach volleyball').getByRole('radio')).toBeChecked();
    await expect(chipLabel(page, '2v2').getByRole('radio')).toBeChecked();
    await expect(chipLabel(page, 'Open').getByRole('radio')).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Redfish Flats Fields' })).toBeChecked();
    await expect(
      page.getByRole('checkbox', { name: 'Pelican Shoals Sand Courts' }),
    ).not.toBeChecked();
    await expect(page.locator('#maximum-teams')).toHaveValue('12');
    for (const id of ['#start-date', '#end-date', '#registration-deadline']) {
      await expect(page.locator(id)).toHaveValue('');
    }
    await expect(copyNote(page)).toContainText('Copied from Gulf Coast Beach Open.');
    await screenshot(page, testInfo, 'tournament-copy-form');
    await expectPanelAccessible(page);

    await submit(page).click();
    await expect(page.locator('#start-date-error')).toHaveText('Enter the start date.');
    await expect(page.locator('#start-date')).toBeFocused();
    await expect(rows(page)).toHaveCount(1);

    await page.locator('#start-date').fill('2031-06-12');
    await page.locator('#end-date').fill('2031-06-13');
    await page.locator('#registration-deadline').fill('2031-06-05');
    await submit(page).click();
    await expect(form(page)).toHaveCount(0);
    await expect(notice(page)).toContainText('Gulf Coast Beach Open created.');
    await expect(notice(page)).toContainText('It stays a draft until you publish it.');
    await expect(createButton(page)).toBeFocused();
    await expect(rows(page)).toHaveCount(2);
    const added = rows(page).filter({ hasText: 'Jun 12 – Jun 13, 2031' });
    await expect(added.locator('[data-slot="badge"]')).toHaveText('Draft');
    await expect(rows(page).filter({ hasText: 'Published' })).toHaveCount(1);
    await screenshot(page, testInfo, 'tournament-copy-created');
    await expectAccessible(page);

    await notice(page).getByRole('link', { name: 'Open Gulf Coast Beach Open' }).click();
    await expect(page).toHaveURL(`${tournaments}/gulf-coast-beach-open-2`);
    await expect(stateBadge(page)).toHaveText('Draft');
    await expect(main(page).getByText('Up to 12 teams')).toBeVisible();
    await expect(main(page).getByText('Redfish Flats Fields')).toBeVisible();
  });
});

test.describe('an assigned league organizer', () => {
  test('manages and publishes the tournament, with the organizer sidebar and a breadcrumb they can follow', async ({
    page,
  }, testInfo) => {
    const { tenant, managePath, publicPath } = await assignedTo(page, ['winter-doubles-classic']);
    await page.goto(managePath);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Winter Doubles Classic' }),
    ).toBeVisible();
    await expect(stateBadge(page)).toHaveText('Draft');
    await expect(copyLink(page)).toHaveCount(0);
    const crumbs = main(page).getByRole('navigation', { name: 'Breadcrumb' });
    await expect(crumbs.getByRole('link', { name: 'Your organizations' })).toHaveAttribute(
      'href',
      '/app',
    );
    await expect(crumbs.getByRole('link', { name: 'Winter Doubles Classic' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    // The sidebar is the phone sheet's content below 1024px, so it is read hidden.
    const nav = page.getByRole('navigation', {
      name: `${tenant.name} tournaments`,
      includeHidden: true,
    });
    const mine = nav.getByRole('list', { name: 'Your tournaments', includeHidden: true });
    await expect(mine.getByRole('link', { includeHidden: true })).toHaveCount(1);
    await expect(
      mine.getByRole('link', { name: 'Winter Doubles Classic', includeHidden: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Staff', includeHidden: true })).toHaveCount(0);
    await screenshot(page, testInfo, 'tournament-organizer');
    await expectAccessible(page);

    await publishButton(page).click();
    await publishDialog(page).getByRole('button', { name: 'Publish tournament' }).click();
    await expect(stateBadge(page)).toHaveText('Published');
    expect((await page.request.get(publicPath)).status()).toBe(200);
  });
});
