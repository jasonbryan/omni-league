import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { LIST_PAGE_SIZE } from '../src/app/core/list-page';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { HOME_HEADING } from './support/home';
import { seedBatch } from './support/seed-batch';
import { signUp } from './support/session';
import {
  dateFromToday,
  numberedLocations,
  newTenant,
  numberedSeasons,
  type SeasonSeed,
  seedSeasons,
  seedTenant,
  type Tenant,
  type TenantSeed,
} from './support/tenant';
import { newUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const TARGET = 44;
const DESKTOP_PROJECT = 'chromium-desktop';
const COARSE_POINTER = '(pointer: coarse)';

const ROWS = LIST_PAGE_SIZE + 1;
const LOCATIONS = numberedLocations(ROWS);
const LEAGUE_NAMES = Array.from(
  { length: ROWS },
  (_, i) => `League ${String(i + 1).padStart(2, '0')} Sand 2s`,
);
const LEAGUES: NonNullable<TenantSeed['leagues']> = LEAGUE_NAMES.map((name) => ({
  name,
  sport: 'beachVolleyball',
  locations: [LOCATIONS[0].name],
  status: 'published',
}));
const FIRST_LEAGUE = 'league-01-sand-2s';
const SEASONS = numberedSeasons(ROWS);
const PLACE_LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const PLACE_SEASON_SLUG = 'summer-open';

interface Measured {
  undersized: string[];
  count: number;
}

/**
 * Left out of the measure:
 * - inline links in running text (WCAG 2.5.8 exempts them); a link that is the whole of its block,
 *   such as a list row's title, is measured;
 * - breadcrumb links, which meet WCAG 2.5.8 (24 px) and are outside the touch-target scope;
 * - check boxes and radio buttons, whose hit area is the label row (`checkableRows`).
 */
async function undersizedControls(scope: Locator): Promise<Measured> {
  return scope.evaluate((root, target): Measured => {
    const SELECTOR =
      'a[href], button, input, select, textarea, summary, [role="button"], [data-slot="button"]';
    const undersized: string[] = [];
    let count = 0;
    const nodes = [...root.querySelectorAll<HTMLElement>(SELECTOR)];
    if (root.matches(SELECTOR)) nodes.unshift(root as HTMLElement);
    for (const el of nodes) {
      if (!el.checkVisibility({ visibilityProperty: true })) continue;
      if (el instanceof HTMLInputElement && ['hidden', 'radio', 'checkbox'].includes(el.type)) {
        continue;
      }
      if (el.getAttribute('role') === 'checkbox') continue;
      const parentText = (el.parentElement?.textContent ?? '').replace(/\s+/g, ' ').trim();
      const wholeBlock = parentText === (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (getComputedStyle(el).display === 'inline' && !wholeBlock) continue;
      if (el.closest('nav[aria-label="Breadcrumb"]')) continue;
      const stretched = getComputedStyle(el, '::after').position === 'absolute';
      const hitArea = stretched ? (el.offsetParent ?? el) : el;
      const box = hitArea.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      count++;
      if (box.width + 0.01 < target || box.height + 0.01 < target) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? '')
          .trim()
          .replace(/\s+/g, ' ')
          .slice(0, 30);
        undersized.push(
          `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${name}" ` +
            `${Math.round(box.width * 10) / 10}x${Math.round(box.height * 10) / 10}`,
        );
      }
    }
    return { undersized, count };
  }, TARGET);
}

const checkableRows = (page: Page) =>
  page.locator('[data-slot="field"][data-orientation="horizontal"]').filter({
    has: page.locator('[role="checkbox"], input[type="radio"]'),
  });

async function expectTargets(page: Page, scope: Locator = page.locator('body')): Promise<number> {
  const { undersized, count } = await undersizedControls(scope);
  expect.soft(undersized, `controls under ${TARGET}x${TARGET} CSS px`).toEqual([]);
  return count;
}

async function expectRows(page: Page): Promise<number> {
  const rows = checkableRows(page);
  const count = await rows.count();
  // Last row first: choosing a staff role shows or hides the league rows after it.
  for (let i = count - 1; i >= 0; i--) {
    const row = rows.nth(i);
    await row.scrollIntoViewIfNeeded();
    const box = await row.boundingBox();
    expect(box?.height ?? 0, `row ${i} height`).toBeGreaterThanOrEqual(TARGET);
    const control = row.locator('[role="checkbox"], input[type="radio"]');
    const isOn = () =>
      control.evaluate((el) =>
        el instanceof HTMLInputElement ? el.checked : el.getAttribute('aria-checked') === 'true',
      );
    const before = await isOn();
    const isRadio = await control.evaluate((el) => el instanceof HTMLInputElement);
    const rightEnd = { x: (box?.width ?? 0) - 4, y: (box?.height ?? 0) / 2 };
    await row.tap({ position: rightEnd });
    // Tapping a radio button can only turn it on.
    await expect
      .poll(isOn, { message: `tap on the right end of row ${i}` })
      .toBe(isRadio ? true : !before);
  }
  return count;
}

/** Every row of the open list is a tap target, so the list is opened, measured, and closed again. */
async function expectOptionRowsAtLeastTarget(page: Page, trigger: Locator): Promise<void> {
  await trigger.click();
  const rows = page.getByRole('option');
  const count = await rows.count();
  expect(count, 'options in the open list').toBeGreaterThan(0);
  for (let index = 0; index < count; index++) {
    const box = await rows.nth(index).boundingBox();
    expect(box?.height ?? 0, `option ${index} height`).toBeGreaterThanOrEqual(TARGET);
  }
  await page.keyboard.press('Escape');
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
}

async function expectSelectSize(select: Locator, height: number | 'touch'): Promise<void> {
  await select.scrollIntoViewIfNeeded();
  const box = await select.boundingBox();
  if (height === 'touch') {
    expect(box?.width ?? 0, 'select width').toBeGreaterThanOrEqual(TARGET);
    expect(box?.height ?? 0, 'select height').toBeGreaterThanOrEqual(TARGET);
  } else {
    expect(box?.height, 'select height').toBe(height);
  }
}

async function openSheet(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Open navigation' }).click();
  const dialog = page.getByRole('dialog', { name: 'Navigation' });
  await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();
  return dialog;
}

async function visit(page: Page, path: string, heading: string | RegExp): Promise<void> {
  await page.goto(path);
  await expect(
    page.getByRole('main').getByRole('heading', { level: 1, name: heading }),
  ).toBeVisible();
}

async function seedPublicTenant(): Promise<Tenant> {
  const tenant = await seedTenant({ name: 'E2E Touch', locations: LOCATIONS, leagues: LEAGUES });
  await seedSeasons(tenant, FIRST_LEAGUE, SEASONS);
  return tenant;
}

const ONE_LEAGUE_TENANT: TenantSeed = {
  name: 'E2E Touch',
  locations: LOCATIONS.slice(0, 1),
  leagues: LEAGUES.slice(0, 1),
};

async function measureRoute(
  page: Page,
  [path, heading]: [string, string | RegExp],
  ready?: () => Promise<void>,
): Promise<void> {
  await test.step(path, async () => {
    await visit(page, path, heading);
    await ready?.();
    expect(await expectTargets(page)).toBeGreaterThan(0);
    await expectAccessible(page);
  });
}

async function measureRoutes(page: Page, routes: [string, string | RegExp][]): Promise<void> {
  for (const route of routes) await measureRoute(page, route);
}

const addOrgAdmin = (tenant: Tenant, user: TestUser) =>
  convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });

async function signUpAsOrgAdmin(
  page: Page,
  seasons: SeasonSeed[] = [],
): Promise<{ tenant: Tenant; base: string }> {
  const user = newUser('Admin');
  const [, tenant] = await Promise.all([signUp(page, user), seedTenant(ONE_LEAGUE_TENANT)]);
  await Promise.all([
    addOrgAdmin(tenant, user),
    seasons.length > 0 ? seedSeasons(tenant, FIRST_LEAGUE, seasons) : undefined,
  ]);
  return { tenant, base: `/app/organizations/${tenant.slug}` };
}

test.describe('touch screens: every control is at least 44 by 44 CSS px', () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === DESKTOP_PROJECT, 'the touch projects measure touch sizes');
    await page.goto('/sign-in');
    // First, so a project that stops emulating touch fails here and not on sizes.
    expect(await page.evaluate((q) => matchMedia(q).matches, COARSE_POINTER)).toBe(true);
  });

  test('sign-up, sign-in, and the public organization, league, and season pages', async ({
    page,
  }) => {
    const tenant = await seedPublicTenant();
    const seasonPath = `${tenant.path}/leagues/${FIRST_LEAGUE}/seasons/${SEASONS[0].slug}`;
    const routes: [string, string | RegExp][] = [
      ['/sign-up', /Create your account/],
      ['/sign-in', /Sign in/],
      [`${tenant.path}`, tenant.name],
      [`${tenant.path}/leagues/${FIRST_LEAGUE}`, LEAGUE_NAMES[0]],
      [`${tenant.path}/leagues/${FIRST_LEAGUE}?page=2`, LEAGUE_NAMES[0]],
      [seasonPath, SEASONS[0].name],
    ];
    for (const [path, heading] of routes) {
      await test.step(path, async () => {
        await visit(page, path, heading);
        expect(await expectTargets(page)).toBeGreaterThan(0);
        await expectAccessible(page);
      });
    }
    await visit(page, '/sign-up', /Create your account/);
    expect(await expectRows(page)).toBe(1);

    const linkIsHit = await page.evaluate(() => {
      const description = document.querySelector(
        '[data-slot="field-description"]#adult-description',
      );
      const link = document.createElement('a');
      link.href = '#probe';
      link.textContent = 'probe link';
      description?.append(link);
      link.scrollIntoView();
      const box = link.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === link;
    });
    expect(linkIsHit, 'a link in a check box row description is not covered by the row').toBe(true);
  });

  test('the open seasons of the organization page: the cards, their Register links, and the hero button', async ({
    page,
  }) => {
    const tenant = await seedPublicTenant();
    await seedSeasons(tenant, FIRST_LEAGUE, [
      {
        name: 'Open Season',
        slug: 'open-season',
        startDate: dateFromToday(30),
        endDate: dateFromToday(90),
        registrationDeadline: dateFromToday(10),
      },
    ]);
    await visit(page, tenant.path, tenant.name);
    const section = page.locator('#registration-open');
    await expect(section.locator(':scope > ul > li')).toHaveCount(1);
    expect(await expectTargets(page, section)).toBeGreaterThan(1);
    expect(
      await expectTargets(page, page.getByRole('link', { name: 'Register for a season' })),
    ).toBe(1);
    await expectAccessible(page);
  });

  test('the account settings and create organization pages', async ({ page }) => {
    await signUp(page, newUser('Account'));
    await measureRoutes(page, [
      ['/app/account', 'Account settings'],
      ['/app/organizations/new', /Create an organization/],
    ]);
  });

  test('the home of a user with organizations and the Overview of an empty organization', async ({
    page,
  }) => {
    const user = newUser('Admin');
    // The empty organization's Overview shows the Get set up checklist.
    const [, admin, organizing, empty] = await Promise.all([
      signUp(page, user),
      seedTenant(ONE_LEAGUE_TENANT),
      seedTenant({ ...ONE_LEAGUE_TENANT, name: 'E2E Touch Organizing' }),
      seedTenant({ name: 'E2E Touch Empty' }),
    ]);
    await Promise.all([
      addOrgAdmin(admin, user),
      addOrgAdmin(empty, user),
      convexRun('testing:addLeagueOrganizer', {
        organizationSlug: organizing.slug,
        email: user.email,
        leagueSlugs: [FIRST_LEAGUE],
      }),
    ]);
    await measureRoute(page, ['/app', HOME_HEADING], async () => {
      await expect(
        page.getByRole('main').getByRole('link', { name: 'Find a program' }),
      ).toBeVisible();
    });
    await measureRoute(page, [`/app/organizations/${empty.slug}`, 'Overview']);
  });

  test('the home next step and team card links', async ({ page }) => {
    const user = newUser('Captain');
    const [, tenant] = await Promise.all([signUp(page, user), seedTenant(ONE_LEAGUE_TENANT)]);
    await seedSeasons(tenant, FIRST_LEAGUE, [
      {
        name: 'Summer 2099',
        slug: 'summer-2099',
        startDate: '2099-06-06',
        endDate: '2099-08-29',
        registrationDeadline: dateFromToday(10),
      },
    ]);
    await convexRun('testing:seedTeam', {
      organizationSlug: tenant.slug,
      leagueSlug: FIRST_LEAGUE,
      seasonSlug: 'summer-2099',
      name: 'Sand Sharks',
      captainEmail: user.email,
    });
    await measureRoute(page, ['/app', HOME_HEADING], async () => {
      const main = page.getByRole('main');
      await expect(main.getByRole('link', { name: 'Invite players to Sand Sharks' })).toBeVisible();
      await expect(main.getByRole('heading', { level: 3 }).getByRole('link')).toHaveText([
        'Sand Sharks',
      ]);
    });
  });

  test('the admin Overview, Locations, and Details pages and the menu sheet', async ({ page }) => {
    const { base } = await signUpAsOrgAdmin(page);
    await measureRoutes(page, [
      [base, 'Overview'],
      [`${base}/locations`, 'Locations'],
      [`${base}/details`, 'Details'],
    ]);
    await visit(page, base, 'Overview');
    const sheet = await openSheet(page);
    expect(await expectTargets(page, sheet)).toBeGreaterThan(0);
  });

  test('the admin Leagues and Staff pages and their rows of check boxes and radio buttons', async ({
    page,
  }) => {
    const { base } = await signUpAsOrgAdmin(page);
    await measureRoutes(page, [
      [`${base}/leagues`, 'Leagues'],
      [`${base}/staff`, 'Staff'],
    ]);
    await visit(page, `${base}/leagues`, 'Leagues');
    await expect(page.locator('#create-league form')).toBeVisible();
    await chooseChip(
      page.locator('#create-league form label').filter({
        has: page.getByRole('radio', { name: 'Beach volleyball', exact: true }),
      }),
    );
    await expectSelectSize(page.locator('#create-league #age-group'), 'touch');
    await expectOptionRowsAtLeastTarget(page, page.locator('#create-league #age-group'));
    expect(await expectTargets(page, page.locator('#create-league form'))).toBeGreaterThan(0);
    await expect(page.getByRole('checkbox', { name: LOCATIONS[0].name })).toBeVisible();
    expect(await expectRows(page)).toBeGreaterThan(0);
    await visit(page, `${base}/staff`, 'Staff');
    await expect(page.getByRole('radio')).toHaveCount(2);
    await expect(page.getByRole('checkbox', { name: LEAGUE_NAMES[0] })).toBeVisible();
    expect(await expectRows(page)).toBe(3);
  });

  test('the Team rows of the place free agent dialog', async ({ page }) => {
    const admin = newUser('Admin');
    const captains = [newUser('Captain'), newUser('Captain')];
    const waiting = newUser('Waiting');
    const league = { leagueSlug: PLACE_LEAGUE_SLUG, seasonSlug: PLACE_SEASON_SLUG };
    const { tenant, args } = newTenant({
      name: 'E2E Touch',
      locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
      leagues: [
        {
          name: 'Sunday Reverse Coed 4s',
          sport: 'beachVolleyball',
          locations: ['Alpha Beach'],
          division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
        },
      ],
    });
    await signUp(page, admin);
    await seedBatch({
      tenant: args,
      accounts: [...captains, waiting],
      memberships: [{ email: admin.email, role: 'orgAdmin' }],
      seasons: [
        {
          leagueSlug: PLACE_LEAGUE_SLUG,
          name: 'Summer Open',
          slug: PLACE_SEASON_SLUG,
          startDate: dateFromToday(40),
          endDate: dateFromToday(100),
          registrationDeadline: dateFromToday(20),
        },
      ],
      teams: ['Block Party', 'Dig Deep'].map((name, i) => ({
        ...league,
        name,
        captainEmail: captains[i].email,
      })),
      freeAgents: [{ ...league, email: waiting.email }],
    });
    await visit(
      page,
      `/app/organizations/${tenant.slug}/leagues/${PLACE_LEAGUE_SLUG}/seasons/${PLACE_SEASON_SLUG}`,
      'Summer Open',
    );
    await page.getByRole('button', { name: `Place on team: ${waiting.name}` }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('radio')).toHaveCount(2);
    expect(await expectRows(page)).toBe(2);
  });

  test('the admin league page and its menu sheet', async ({ page }) => {
    const { base } = await signUpAsOrgAdmin(page, SEASONS.slice(0, 2));
    const leaguePath = `${base}/leagues/${FIRST_LEAGUE}`;
    await measureRoutes(page, [[leaguePath, LEAGUE_NAMES[0]]]);
    await visit(page, leaguePath, LEAGUE_NAMES[0]);
    await expectSelectSize(page.locator('#details-age-group'), 'touch');
    await expectOptionRowsAtLeastTarget(page, page.locator('#details-age-group'));
    await page.getByRole('button', { name: 'Add a custom level' }).click();
    await expectSelectSize(page.locator('#custom-level-maps'), 'touch');
    await expectOptionRowsAtLeastTarget(page, page.locator('#custom-level-maps'));
    expect(await expectTargets(page, page.locator('#custom-level'))).toBeGreaterThan(0);
    const sheet = await openSheet(page);
    expect(await expectTargets(page, sheet)).toBeGreaterThan(0);
  });

  test('the accept-invite page', async ({ page }) => {
    const tenant = await seedTenant({
      name: 'E2E Touch Invite',
      locations: LOCATIONS.slice(0, 1),
      leagues: LEAGUES.slice(0, 1),
    });
    const user = newUser('Invitee');
    const token = `touch-targets-invite-${randomBytes(16).toString('hex')}`;
    await convexRun('testing:addInvite', {
      organizationSlug: tenant.slug,
      email: user.email,
      role: 'leagueOrganizer',
      leagueNames: [LEAGUE_NAMES[0]],
      expiresAt: Date.now() + 12 * 24 * 60 * 60 * 1000,
      token,
    });
    await page.goto(`/invites/accept#${token}`);
    await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(
      `Join ${tenant.name}`,
    );
    expect(await expectTargets(page)).toBeGreaterThan(0);
    await expectAccessible(page);

    await signUp(page, user);
    await page.goto(`/invites/accept#${token}`);
    await expect(page.getByRole('button', { name: 'Accept invite' })).toBeVisible();
    expect(await expectTargets(page)).toBeGreaterThan(0);
    await expectAccessible(page);
  });
});

test.describe('desktop: controls keep their sizes', () => {
  test.skip(({ hasTouch }) => hasTouch, 'only the desktop project has a mouse');

  test('buttons, fields, links, and the page control are not enlarged', async ({ page }) => {
    await page.goto('/sign-in');
    expect(await page.evaluate((q) => matchMedia(q).matches, COARSE_POINTER)).toBe(false);
    const heightOf = async (locator: Locator) => (await locator.boundingBox())?.height;
    await expect(page.locator('#email')).toBeVisible();
    expect(await heightOf(page.locator('#email'))).toBe(36);
    expect(await heightOf(page.getByRole('button', { name: 'Sign in' }))).toBe(36);

    const user = newUser('Admin');
    await signUp(page, user);
    const tenant = await seedPublicTenant();
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role: 'orgAdmin',
    });
    const base = `/app/organizations/${tenant.slug}`;
    await visit(page, `${base}/locations`, 'Locations');
    const nav = page.getByRole('navigation', { name: `${tenant.name} admin` });
    expect(await heightOf(nav.getByRole('link', { name: 'Locations' }))).toBe(36);
    expect(await heightOf(page.getByRole('button', { name: /^Add location/ }))).toBe(36);
    await visit(page, `${tenant.path}/leagues/${FIRST_LEAGUE}`, LEAGUE_NAMES[0]);
    expect(
      await heightOf(page.locator('app-page-control').getByRole('link', { name: 'Page 2' })),
    ).toBe(32);
    await visit(page, `${base}/leagues/${FIRST_LEAGUE}`, LEAGUE_NAMES[0]);
    await expectSelectSize(page.locator('#details-age-group'), 36);
    await page.getByRole('button', { name: 'Add a custom level' }).click();
    await expectSelectSize(page.locator('#custom-level-maps'), 36);
    await visit(page, '/app', HOME_HEADING);
    expect(
      await heightOf(
        page
          .getByRole('navigation', { name: 'Your account' })
          .getByRole('link', { name: tenant.name }),
      ),
    ).toBeLessThan(TARGET);
  });
});
