import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { closeNavigationSheet } from './support/navigation-sheet';
import { screenshot } from './support/screenshot';
import { otherUser, signUp } from './support/session';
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

const LEAGUES: NonNullable<TenantSeed['leagues']> = [
  {
    name: 'Coed 7v7 Rec',
    sport: 'soccer',
    locations: ['Redfish Flats Fields'],
    division: { gender: 'coed', playersPerSide: 7, level: 'rec', ageGroup: 'adult' },
  },
  {
    name: 'Sand 2s',
    sport: 'beachVolleyball',
    locations: ['Pelican Shoals Sand Courts'],
    division: { gender: 'coed', playersPerSide: 2, level: 'b', ageGroup: 'adult' },
  },
  {
    name: 'Draft Softball',
    sport: 'softball',
    locations: ['Redfish Flats Fields'],
    status: 'draft',
    division: { gender: 'coed', playersPerSide: 10, level: 'rec', ageGroup: 'adult' },
  },
  {
    name: 'Raised Sand 6s',
    sport: 'beachVolleyball',
    locations: ['Pelican Shoals Sand Courts'],
    division: {
      gender: 'coed',
      playersPerSide: 6,
      level: 'bb',
      ageGroup: 'adult',
      minimumRosterSize: 8,
    },
  },
];

const COED = 'coed-7v7-rec';
const SAND = 'sand-2s';

type Role = 'orgAdmin' | 'leagueOrganizer' | null;

async function memberOf(
  page: Page,
  role: Role,
  assigned: string[] = [COED],
  organizationName = 'E2E Seasons',
) {
  const user = newUser(role === 'orgAdmin' ? 'Admin' : 'Organizer');
  await signUp(page, user);
  const tenant = await seedTenant({
    name: organizationName,
    locations: LOCATIONS,
    leagues: LEAGUES,
  });
  if (role === 'orgAdmin') {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  } else if (role === 'leagueOrganizer') {
    await convexRun('testing:addLeagueOrganizer', {
      organizationSlug: tenant.slug,
      email: user.email,
      leagueSlugs: assigned,
    });
  }
  return { user, tenant, base: `/app/organizations/${tenant.slug}` };
}

const main = (page: Page) => page.getByRole('main');
const createSeason = (page: Page) =>
  main(page).getByRole('button', { name: 'Create a season' }).first();
const form = (page: Page) => page.locator('#create-season form');
const submit = (page: Page) => form(page).getByRole('button', { name: /^Create draft season/ });
const rows = (page: Page) => page.locator('#seasons-list > li');
const fromLeague = (page: Page) => page.locator('section[aria-labelledby="from-league-heading"]');

async function fillFall2026(page: Page) {
  await page.locator('#name').fill('Fall 2026');
  await expect(page.locator('#slug')).toHaveValue('fall-2026');
  await page.locator('#start-date').fill('2026-09-01');
  await page.locator('#end-date').fill('2026-11-15');
  await page.locator('#registration-deadline').fill('2026-08-25');
}

test.describe('League management: an org admin', () => {
  test('creates Fall 2026 as a draft: listed as Draft with 7v7, the minimum, and the deadline', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/leagues/${COED}`);
    await expect(page).toHaveTitle(`Coed 7v7 Rec | ${tenant.name} | Omni League`);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Coed 7v7 Rec');
    await expect(page.getByText('No seasons yet')).toBeVisible();
    await screenshot(page, testInfo, '125-league-empty');
    await expectAccessible(page);

    await createSeason(page).click();
    await expect(page.locator('#create-season').getByRole('radio')).toHaveCount(0);
    await expect(page.locator('#minimum-roster-size')).toHaveCount(0);
    await expect(fromLeague(page).locator('[data-slot="season-division"]')).toHaveText(
      'Coed · 7v7 · Rec',
    );
    await expect(fromLeague(page).locator('[data-slot="season-minimum"]')).toHaveText(
      '7 players, set by the 7v7 format',
    );

    await fillFall2026(page);
    await screenshot(page, testInfo, '125-league-filled');
    await submit(page).click();

    const status = page.locator('[data-slot="created-status"]');
    await expect(status).toContainText('Fall 2026 created as a draft.');
    await expect(page.locator('#create-season')).toHaveCount(0);
    await expect(createSeason(page)).toBeFocused();

    await expect(rows(page)).toHaveCount(1);
    const row = rows(page).first();
    await expect(row.locator('h3')).toHaveText('Fall 2026');
    await expect(row.locator('[data-slot="badge"]')).toHaveText(['Draft']);
    await expect(row).toContainText('Sep 1 – Nov 15, 2026');
    await expect(row).toContainText('Registration deadline Aug 25, 2026');
    await expect(row).toContainText('7v7 · at least 7 players');
    await screenshot(page, testInfo, '125-league-created');
    await expectAccessible(page);
  });
});

test.describe('League management: an assigned league organizer', () => {
  test('creates a season of their league, with their sidebar; another league of the organization is no access', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'leagueOrganizer');
    await page.goto(`${base}/leagues/${COED}`);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Coed 7v7 Rec');
    const nav = page.getByRole('navigation', { name: `${tenant.name} leagues` });
    if (page.viewportSize()!.width < 1024) {
      await page.getByRole('button', { name: 'Open navigation' }).click();
    }
    await expect(nav.last().getByText('League organizer')).toBeVisible();
    await expect(nav.last().getByRole('link', { name: 'Coed 7v7 Rec' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    if (page.viewportSize()!.width < 1024) await closeNavigationSheet(page);
    await screenshot(page, testInfo, '125-league-organizer');

    await createSeason(page).click();
    await fillFall2026(page);
    await submit(page).click();
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().locator('h3')).toHaveText('Fall 2026');

    await page.goto(`${base}/leagues/${SAND}`);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'You can’t manage this league' }),
    ).toBeVisible();
    await expect(page).toHaveTitle('No access | Omni League');
    await expect(page.locator('#create-season')).toHaveCount(0);
    await screenshot(page, testInfo, '125-league-no-access');
    await expectAccessible(page);
  });
});

test.describe('League management: callers who may not open it', () => {
  test('an org admin of another organization gets no access to a published league', async ({
    page,
    browser,
  }) => {
    const { base } = await memberOf(page, 'orgAdmin');
    const intruder = await otherUser(browser, newUser('Intruder'));
    try {
      await intruder.goto(`${base}/leagues/${COED}`);
      await expect(
        intruder.getByRole('heading', { level: 1, name: 'You can’t manage this league' }),
      ).toBeVisible();
    } finally {
      await intruder.context().close();
    }
  });
});
