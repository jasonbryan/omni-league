import { randomBytes } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible, tabKey } from './support/a11y';
import { tokensSettled } from './support/auth-tokens';
import { seedCamp, seedCampSession, seedPublishedCamp, type CampSessionSeed } from './support/camp';
import {
  seedCampRegistration,
  seedCampRegistrations,
  seedCampWaitlistEntry,
} from './support/camp-registrations';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { routeConvexConnection } from './support/convex-connection';
import { MAX_CAMP_SESSION_NAME_LENGTH } from '../convex/lib/campSessionInput';
import { MAX_MINOR_NAME_LENGTH } from '../convex/lib/minorName';
import { MAX_USER_NAME_LENGTH } from '../convex/lib/userName';
import { baseURL, remoteBaseUrl } from './support/env';
import { failFirstAnswer } from './support/fail-first-answer';
import { failMutation } from './support/fail-mutation';
import { expect, test } from './support/fixtures';
import { holdMutations } from './support/hold-mutations';
import { holdQueries, holdSubscriptions } from './support/hold-queries';
import { closeNavigationSheet } from './support/navigation-sheet';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant, type TenantSeed } from './support/tenant';
import { seedTournament } from './support/tournament';
import { newUser, seedUser, type TestUser } from './support/users';
import { VIEWPORT_AGNOSTIC } from './support/viewport-agnostic';
import {
  ariaTableShape,
  DEMO_EMAIL_LENGTH,
  DEMO_GUARDIAN_NAME,
  detailRowAfter,
  ENTRY_ROWS,
  isCoarsePointer,
  isUncovered,
  LIMIT_EMAIL_LENGTH,
  LIMIT_MINOR_NAME,
  MAX_GUARDIAN_NAME,
  MAX_MINOR_NAME,
  PINNED_EDGE,
  pinnedEdge,
  scrollsInsideItsRegion,
  seedDemoWidthGuardian,
  seedLimitGuardian,
  seedMaxGuardian,
  showFromStart,
  waitlistEntryExtent,
  waitlistLineWidth,
} from './support/waitlist-limit';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PELICAN = 'Pelican Shoals Sand Courts';
const LOCATIONS = [{ name: PELICAN, address: '2150 Pelican Shoals Dr, Corpus Christi, TX 78418' }];
const LEAGUES: NonNullable<TenantSeed['leagues']> = [
  { name: 'Sand 4s', sport: 'beachVolleyball', locations: [PELICAN] },
];
const DAY = 24 * 60 * 60 * 1000;

type Role = 'orgAdmin' | 'leagueOrganizer';

async function memberOf(page: Page, role: Role | null, seed: TenantSeed = {}) {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Camps', locations: LOCATIONS, ...seed });
  if (role) {
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: user.email,
      role,
    });
  }
  return { user, tenant, base: `/app/organizations/${tenant.slug}` };
}

const main = (page: Page) => page.getByRole('main');
const form = (page: Page) => page.locator('#create-camp form');
const submit = (page: Page) => form(page).getByRole('button', { name: /^Create draft camp/ });
const rows = (page: Page) => page.locator('#camps-list > li');

async function fillValid(page: Page, name: string) {
  await page.locator('#name').fill(name);
  await chooseChip(chipLabel(page, 'Beach volleyball'));
  await page.locator('#minimum-age').fill('9');
  await page.locator('#maximum-age').fill('14');
}

test.describe('Camps: creating a draft', () => {
  test('an org admin creates a draft: it is listed as Draft with its ages, the status names it, and the form is cleared', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/camps`);
    await expect(page).toHaveTitle(`Camps | ${tenant.name} | Omni League`);
    await expect(page.getByText('No camps yet')).toBeVisible();
    await expect(page.getByText('Create a camp, then add its sessions.')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: PELICAN })).toBeChecked();
    await screenshot(page, testInfo, 'camps-empty');
    await expectAccessible(page);

    await fillValid(page, 'Junior Beach Volleyball Camp');
    await screenshot(page, testInfo, 'camps-filled');
    await submit(page).click();

    const status = form(page).getByRole('status').filter({ hasText: 'created' });
    await expect(status).toContainText('Junior Beach Volleyball Camp created.');
    await expect(status.getByRole('link', { name: 'Add sessions' })).toHaveAttribute(
      'href',
      `${base}/camps/junior-beach-volleyball-camp#add-session`,
    );
    await expect(page.locator('#name')).toHaveValue('');
    await expect(page.locator('#minimum-age')).toHaveValue('');
    await expect(submit(page)).toBeFocused();

    await expect(rows(page)).toHaveCount(1);
    const row = rows(page).first();
    await expect(row.locator('h3')).toHaveText('Junior Beach Volleyball Camp');
    await expect(row.locator('[data-slot="badge"]')).toHaveText('Draft');
    await expect(row).toContainText('Ages 9 to 14');
    await expect(row.locator('[data-slot="session-count"]')).toHaveText('No sessions yet');
    await screenshot(page, testInfo, 'camps-created');
    await expectAccessible(page);
  });

  test(
    'ages from 12 to 9, and 3, show under the field on leaving it, and the error clears once fixed',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const { base } = await memberOf(page, 'orgAdmin');
      await page.goto(`${base}/camps`);
      await page.locator('#minimum-age').fill('12');
      await page.locator('#maximum-age').fill('9');
      await page.locator('#maximum-age').blur();
      await expect(page.locator('#maximum-age-error')).toHaveText(
        'The oldest age must be no lower than the youngest age, 12.',
      );
      await page.locator('#maximum-age').fill('14');
      await expect(page.locator('#maximum-age-error')).toHaveCount(0);

      await page.locator('#minimum-age').fill('3');
      await page.locator('#minimum-age').blur();
      await expect(page.locator('#minimum-age-error')).toHaveText(
        'Enter a whole number of years from 4 to 99.',
      );
    },
  );

  test('an empty submit shows every message and sends nothing', async ({ page }, testInfo) => {
    const { base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/camps`);
    await submit(page).click();
    await expect(page.locator('#name-error')).toBeVisible();
    await expect(page.locator('#minimum-age-error')).toHaveText(
      'Enter the youngest age, from 4 to 99.',
    );
    await expect(page.locator('#maximum-age-error')).toHaveText(
      'Enter the oldest age, from 4 to 99.',
    );
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('#name')).toBeFocused();
    await screenshot(page, testInfo, 'camps-errors');
    await expectAccessible(page);
  });

  test('a web address held by a league, a tournament, or a camp of the organization shows "is already taken" under Web address', async ({
    page,
  }) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin', { leagues: LEAGUES });
    await seedTournament(tenant, {
      name: 'Winter Open',
      slug: 'winter-open',
      locations: [PELICAN],
      startDate: dateFromToday(40),
      endDate: dateFromToday(41),
      status: 'draft',
    });
    await page.goto(`${base}/camps`);
    for (const [name, slug] of [
      ['Sand 4s', 'sand-4s'],
      ['Winter Open', 'winter-open'],
    ]) {
      await page.locator('#name').fill(name);
      await expect(page.locator('#slug-error')).toHaveText(
        `${slug} is already taken. Choose another web address.`,
      );
    }

    await page.locator('#name').fill('Junior Beach Volleyball Camp');
    await expect(page.locator('#slug-error')).toHaveCount(0);
    await fillValid(page, 'Junior Beach Volleyball Camp');
    await submit(page).click();
    await expect(rows(page)).toHaveCount(1);

    await page.locator('#name').fill('Junior Beach Volleyball Camp');
    await expect(page.locator('#slug-error')).toHaveText(
      'junior-beach-volleyball-camp is already taken. Choose another web address.',
    );
  });
});

test.describe('Camps: loading', () => {
  test('the list and the form show skeletons while their answers are held, and the state passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { base } = await memberOf(page, 'orgAdmin');
    const held = await holdQueries(page, ['camps:listForOrganization', 'locations:listForAdmin']);
    await page.goto(`${base}/camps`);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(page.getByRole('status').filter({ hasText: 'Loading the camps.' })).toBeAttached();
    await expect(
      page.getByRole('status').filter({ hasText: 'Loading the locations.' }),
    ).toBeAttached();
    await expect(page.getByText('No camps yet')).toHaveCount(0);
    await expect(form(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'camps-loading');
    await expectAccessible(page);

    held.release();
    await expect(page.getByText('No camps yet')).toBeVisible();
    await expect(form(page)).toBeVisible();
  });
});

test.describe('Camps: the failure states', () => {
  test('a list that fails to load shows the alert and passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { base } = await memberOf(page, 'orgAdmin');
    await failFirstAnswer(page, 'camps:listForOrganization');
    await page.goto(`${base}/camps`);
    const alert = page.locator('section[aria-labelledby="camps-heading"] [role="alert"]');
    await expect(alert).toContainText('The camps could not be loaded.');
    await screenshot(page, testInfo, 'camps-load-error');
    await expectAccessible(page);
  });

  test('pressing Create offline shows the offline alert, keeps the input, and passes the axe helper', async ({
    page,
    context,
  }, testInfo) => {
    const { base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/camps`);
    await fillValid(page, 'Junior Beach Volleyball Camp');
    await context.setOffline(true);
    await expect(submit(page)).toHaveAttribute('aria-disabled', 'true');
    // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the press.
    await submit(page).click({ force: true });
    const alert = form(page).getByRole('alert');
    await expect(alert).toContainText("You're offline. Nothing was sent.");
    await expect(page.locator('#name')).toHaveValue('Junior Beach Volleyball Camp');
    await expect(page.locator('#maximum-age')).toHaveValue('14');
    await screenshot(page, testInfo, 'camps-offline');
    await expectAccessible(page);
    await context.setOffline(false);
  });
});

test.describe('Camps: a create the server fails', () => {
  test.use({ expectedConvexErrors: ['camps:create'] });

  test('a create the server fails keeps the input, and the alert passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { base } = await memberOf(page, 'orgAdmin');
    await failMutation(page, 'camps:create');
    await page.goto(`${base}/camps`);
    await fillValid(page, 'Junior Beach Volleyball Camp');
    await submit(page).click();
    const alert = form(page).getByRole('alert');
    await expect(alert).toContainText('The camp could not be created.');
    await expect(page.locator('#name')).toHaveValue('Junior Beach Volleyball Camp');
    await expect(page.locator('#minimum-age')).toHaveValue('9');
    await screenshot(page, testInfo, 'camps-create-error');
    await expectAccessible(page);
  });
});

test.describe('who may open Camps', () => {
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
    test(
      `${label} sees the no-access view, and no camp data is requested`,
      VIEWPORT_AGNOSTIC,
      async ({ page }) => {
        const { base } = await memberOf(page, role);
        const frames = sentFrames(page);
        await page.goto(`${base}/camps`);
        await expect(
          main(page).getByRole('heading', { level: 1, name: 'You can’t manage this organization' }),
        ).toBeVisible();
        expect(frames.join('\n')).toContain('organizations:getAdminContext');
        expect(frames.join('\n')).not.toContain('camps:listForOrganization');
      },
    );
  }

  test('the no-access view passes the axe helper', async ({ page }, testInfo) => {
    const { base } = await memberOf(page, null);
    await page.goto(`${base}/camps`);
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'You can’t manage this organization' }),
    ).toBeVisible();
    await screenshot(page, testInfo, 'camps-no-access');
    await expectAccessible(page);
  });
});

test.describe('the admin sidebar', () => {
  test('lists Camps under Programs, marked current on the Camps page', async ({
    page,
    isMobile,
  }) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/camps`);
    if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
    const nav = page.getByRole('navigation', { name: `${tenant.name} admin` });
    const programs = nav.getByRole('list', { name: 'Programs' });
    await expect(programs.getByRole('link', { name: /^Camps/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(programs.getByRole('link', { name: /^Tournaments/ })).toHaveAttribute(
      'href',
      `${base}/tournaments`,
    );
  });
});

const JUNIOR = { name: 'Junior Beach Volleyball Camp', slug: 'junior-beach-volleyball-camp' };
const FALL = { name: 'Fall Break Camp', slug: 'fall-break-camp' };

async function seedCamps(tenant: Parameters<typeof seedCamp>[0]) {
  for (const camp of [JUNIOR, FALL]) {
    await seedCamp(tenant, { ...camp, locations: [PELICAN], minimumAge: 9, maximumAge: 14 });
  }
}

test.describe('Camps: assigning a league organizer', () => {
  const invitePanel = (page: Page) => page.locator('#invite form');
  const pendingRows = (page: Page) => page.locator('#pending-list > li');

  test('the staff invite lists the camps under their own heading, and a camp alone is a valid choice', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin', { leagues: LEAGUES });
    await seedCamps(tenant);
    await page.goto(`${base}/staff`);
    await expect(main(page).getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible();
    await expect(
      invitePanel(page).locator('fieldset#leagues + fieldset#camps > legend'),
    ).toHaveText('Camps');
    const camps = page.getByRole('group', { name: 'Camps' });
    await expect(camps.getByRole('checkbox')).toHaveCount(2);
    await expect(camps.getByRole('checkbox').first()).toHaveAccessibleName(FALL.name);
    await screenshot(page, testInfo, 'staff-camps-picker');
    await expectAccessible(page);

    await page.locator('#email').fill('dana@example.com');
    await page.getByRole('checkbox', { name: FALL.name }).click();
    await invitePanel(page)
      .getByRole('button', { name: /^Create invite link/ })
      .click();
    await expect(page.getByRole('heading', { name: 'Invite link ready' })).toBeFocused();
    await expect(pendingRows(page).first()).toContainText(`League organizer for ${FALL.name}`);
  });

  test('choosing nothing says to choose a league or camp, and creates nothing', async ({
    page,
  }) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin', { leagues: LEAGUES });
    await seedCamps(tenant);
    await page.goto(`${base}/staff`);
    await page.locator('#email').fill('dana@example.com');
    await invitePanel(page)
      .getByRole('button', { name: /^Create invite link/ })
      .click();
    await expect(page.locator('#leagues-error')).toHaveText('Choose at least one league or camp.');
    await expect(pendingRows(page)).toHaveCount(0);
  });
});

async function signInWith(page: Page, user: TestUser) {
  const tokens = tokensSettled(page);
  await page.locator('#email').fill(user.email);
  await page.locator('#password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await tokens;
}

test.describe('Camps: an invited league organizer', () => {
  test('accepts an invite naming a league and a camp, and the camp is listed in the organizer sidebar', async ({
    page,
  }, testInfo) => {
    const tenant = await seedTenant({
      name: 'E2E Camp Invite',
      locations: LOCATIONS,
      leagues: LEAGUES,
    });
    await seedCamps(tenant);
    const user = await seedUser(newUser('Invitee'));
    const token = randomBytes(32).toString('base64url');
    await convexRun('testing:addInvite', {
      organizationSlug: tenant.slug,
      email: user.email,
      role: 'leagueOrganizer',
      leagueNames: ['Sand 4s'],
      campNames: [JUNIOR.name],
      expiresAt: Date.now() + 12 * DAY,
      token,
    });

    await page.goto(`/invites/accept#${token}`);
    await expect(page).toHaveURL(`${baseURL}/invites/accept`);
    await expect(
      main(page).getByText('You’re invited to run leagues and camps as a league organizer.'),
    ).toBeVisible();
    await expect(main(page).locator('dl dt')).toHaveText([
      'Organization',
      'Role',
      'League',
      'Camp',
      'Expires',
    ]);
    await screenshot(page, testInfo, 'camp-invite-signed-out');
    await expectAccessible(page);

    await main(page).getByRole('link', { name: 'Sign in' }).click();
    await signInWith(page, user);
    await expect(page).toHaveURL(`${baseURL}/invites/accept`);
    await main(page).getByRole('button', { name: 'Accept invite' }).click();
    await expect(main(page)).toContainText(
      `You’re a league organizer for Sand 4s and ${JUNIOR.name}.`,
    );
    await screenshot(page, testInfo, 'camp-invite-accepted');
    await expectAccessible(page);

    await page.goto(`/app/organizations/${tenant.slug}/leagues/sand-4s`);
    // The sidebar is the phone sheet's content below 1024px, so it is read hidden.
    const nav = page.getByRole('navigation', {
      name: `${tenant.name} leagues and camps`,
      includeHidden: true,
    });
    const camps = nav.getByRole('list', { name: 'Your camps', includeHidden: true });
    await expect(camps.getByRole('listitem', { includeHidden: true })).toHaveText([JUNIOR.name]);
    await expect(camps.getByRole('link', { includeHidden: true })).toHaveAttribute(
      'href',
      `/app/organizations/${tenant.slug}/camps/${JUNIOR.slug}`,
    );
  });

  test('the assigned camps are links with the tent icon that open their pages, and the sidebar passes the axe helper', async ({
    page,
    isMobile,
  }, testInfo) => {
    const tenant = await seedTenant({
      name: 'E2E Camp Rows',
      locations: LOCATIONS,
      leagues: LEAGUES,
    });
    await seedCamps(tenant);
    const user = await seedUser(newUser('Invitee'));
    const token = randomBytes(32).toString('base64url');
    await convexRun('testing:addInvite', {
      organizationSlug: tenant.slug,
      email: user.email,
      role: 'leagueOrganizer',
      leagueNames: ['Sand 4s'],
      campNames: [JUNIOR.name, FALL.name],
      expiresAt: Date.now() + 12 * DAY,
      token,
    });
    await page.goto(`/invites/accept#${token}`);
    await main(page).getByRole('link', { name: 'Sign in' }).click();
    await signInWith(page, user);
    await main(page).getByRole('button', { name: 'Accept invite' }).click();
    await expect(main(page)).toContainText('You’re a league organizer for');

    await page.goto(`/app/organizations/${tenant.slug}/leagues/sand-4s`);
    if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
    const nav = page.getByRole('navigation', { name: `${tenant.name} leagues and camps` });
    const camps = nav.getByRole('list', { name: 'Your camps' });
    await expect(camps).toBeVisible();
    await expect(camps.getByRole('listitem')).toHaveText([FALL.name, JUNIOR.name]);
    await expect(camps.getByRole('link')).toHaveText([FALL.name, JUNIOR.name]);
    await expect(camps.locator('ng-icon[name="lucideTent"]')).toHaveCount(2);
    await screenshot(page, testInfo, 'camp-sidebar-rows');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);

    await camps.getByRole('link', { name: JUNIOR.name }).click();
    await expect(page).toHaveURL(
      `${baseURL}/app/organizations/${tenant.slug}/camps/${JUNIOR.slug}`,
    );
    await expect(main(page).getByRole('heading', { level: 1, name: JUNIOR.name })).toBeVisible();
    if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
    await expect(
      page
        .getByRole('navigation', { name: `${tenant.name} leagues and camps` })
        .getByRole('link', { name: JUNIOR.name }),
    ).toHaveAttribute('aria-current', 'page');
  });
});

const campPage = (tenant: { slug: string }, slug = JUNIOR.slug) =>
  `/app/organizations/${tenant.slug}/camps/${slug}`;
const sessionsCard = (page: Page) => page.locator('#sessions');
const sessionRows = (page: Page) => page.locator('#sessions-list > li');
const addForm = (page: Page) => page.locator('#add-session form');
const addButton = (page: Page) => addForm(page).getByRole('button', { name: /^Add session/ });

async function fillSession(
  page: Page,
  session: { name: string; start: string; end: string; deadline: string },
) {
  await page.locator('#add-session #name').fill(session.name);
  await page.locator('#add-session #start-date').fill(session.start);
  await page.locator('#add-session #end-date').fill(session.end);
  await page.locator('#add-session #registration-deadline').fill(session.deadline);
}

const WEEK_1 = { name: 'Week 1', start: '2027-07-05', end: '2027-07-09', deadline: '2027-07-01' };
const WEEK_2 = { name: 'Week 2', start: '2027-07-12', end: '2027-07-16', deadline: '2027-07-08' };
const WEEK_3 = { name: 'Week 3', start: '2027-07-19', end: '2027-07-23', deadline: '2027-07-15' };

async function adminWithCamp(page: Page) {
  const admin = await memberOf(page, 'orgAdmin');
  await seedCamp(admin.tenant, { ...JUNIOR, locations: [PELICAN], minimumAge: 9, maximumAge: 14 });
  return { ...admin, camp: campPage(admin.tenant) };
}

test.describe('Camp sessions: opening the camp page', () => {
  test('Add sessions in the success status opens the camp page, and a new camp has no sessions', async ({
    page,
  }, testInfo) => {
    const { tenant, base } = await memberOf(page, 'orgAdmin');
    await page.goto(`${base}/camps`);
    await fillValid(page, JUNIOR.name);
    await submit(page).click();
    await form(page).getByRole('link', { name: 'Add sessions' }).click();

    await expect(page).toHaveURL(`${baseURL}${campPage(tenant)}#add-session`);
    await expect(page).toHaveTitle(`${JUNIOR.name} | ${tenant.name} | Omni League`);
    await expect(main(page).getByRole('heading', { level: 1, name: JUNIOR.name })).toBeVisible();
    await expect(page.locator('#add-session #name')).toBeFocused();
    await expect(page.locator('#add-session #name')).toBeInViewport();
    await expect(main(page).locator('h1 + div [data-slot="badge"]').first()).toHaveText('Draft');
    await expect(main(page).locator('#details')).toContainText('Ages 9 to 14');
    await expect(main(page).locator('#details')).toContainText(PELICAN);
    await expect(sessionsCard(page)).toContainText('No sessions yet');
    await screenshot(page, testInfo, 'camp-empty');
    await expectAccessible(page);
  });

  test('a camp page opened with #add-session lands on the form, and the empty state’s Add a session link does the same', async ({
    page,
  }) => {
    const { camp } = await adminWithCamp(page);
    await page.goto(`${camp}#add-session`);
    await expect(main(page).getByRole('heading', { level: 1, name: JUNIOR.name })).toBeVisible();
    await expect(page.locator('#add-session #name')).toBeFocused();
    await expect(page.locator('#add-session #name')).toBeInViewport();

    await page.goto(camp);
    await expect(sessionsCard(page)).toContainText('No sessions yet');
    const link = sessionsCard(page).getByRole('link', { name: 'Add a session' });
    await expect(link).toHaveAttribute('href', `${camp}#add-session`);
    await link.click();
    await expect(page.locator('#add-session #name')).toBeFocused();
    await expect(page.locator('#add-session #name')).toBeInViewport();
  });

  test('the camp’s name in the Camps list opens its page, and the breadcrumb leads back', async ({
    page,
  }) => {
    const { tenant, base } = await adminWithCamp(page);
    await page.goto(`${base}/camps`);
    await rows(page).first().getByRole('link', { name: JUNIOR.name }).click();
    await expect(page).toHaveURL(`${baseURL}${campPage(tenant)}`);
    const crumbs = main(page).getByRole('navigation', { name: 'Breadcrumb' });
    await expect(crumbs.getByRole('link', { name: 'Camps', exact: true })).toHaveAttribute(
      'href',
      `${base}/camps`,
    );
    await expect(crumbs.getByRole('link', { name: JUNIOR.name })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await crumbs.getByRole('link', { name: 'Camps', exact: true }).click();
    await expect(page).toHaveURL(`${baseURL}${base}/camps`);
  });
});

test.describe('Camp sessions: adding', () => {
  test('a session added shows in date order with its places, and the form keeps the times and places', async ({
    page,
  }, testInfo) => {
    const { camp, base } = await adminWithCamp(page);
    await page.goto(camp);
    await page.locator('#add-session #daily-start-time').fill('09:00');
    await page.locator('#add-session #daily-end-time').fill('12:00');
    await page.locator('#add-session #places').fill('20');

    for (const week of [WEEK_3, WEEK_1, WEEK_2]) {
      await fillSession(page, week);
      await addButton(page).click();
      await expect(
        addForm(page).getByRole('status').filter({ hasText: 'Session added.' }),
      ).toBeVisible();
      await expect(page.locator('#add-session #name')).toHaveValue('');
      await expect(page.locator('#add-session #places')).toHaveValue('20');
      await expect(addButton(page)).toBeFocused();
    }

    await expect(sessionRows(page).locator('h3')).toHaveText(['Week 1', 'Week 2', 'Week 3']);
    const first = sessionRows(page).first();
    await expect(first.locator('[data-slot="session-places"]')).toHaveText('20 places');
    await expect(first.locator('[data-slot="session-dates"]')).toHaveText('Jul 5 – Jul 9, 2027');
    await expect(first.locator('[data-slot="session-times"]')).toHaveText('9 AM to 12 PM');
    await expect(first.locator('[data-slot="session-deadline"]')).toHaveText(
      'Registration closes Jul 1, 2027',
    );
    await screenshot(page, testInfo, 'camp-sessions');
    await expectAccessible(page);

    await page.goto(`${base}/camps`);
    await expect(rows(page).first().locator('[data-slot="session-count"]')).toHaveText(
      '3 sessions',
    );
  });

  test('a session with no times shows none, and one place is "1 place"', async ({ page }) => {
    const { camp } = await adminWithCamp(page);
    await page.goto(camp);
    await fillSession(page, WEEK_1);
    await page.locator('#add-session #places').fill('1');
    await addButton(page).click();
    const row = sessionRows(page).first();
    await expect(row.locator('[data-slot="session-places"]')).toHaveText('1 place');
    await expect(row.locator('[data-slot="session-times"]')).toHaveCount(0);
  });

  test(
    'an end before the start, and a deadline after it, show under the field on leaving it, and the server is not asked',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const { camp } = await adminWithCamp(page);
      await page.goto(camp);
      await page.locator('#add-session #start-date').fill('2027-07-05');
      await page.locator('#add-session #end-date').fill('2027-07-04');
      await page.locator('#add-session #end-date').blur();
      await expect(page.locator('#add-session #end-date-error')).toHaveText(
        'The end date must be on or after the start date.',
      );
      await page.locator('#add-session #end-date').fill('2027-07-09');
      await expect(page.locator('#add-session #end-date-error')).toHaveCount(0);

      await page.locator('#add-session #registration-deadline').fill('2027-07-06');
      await page.locator('#add-session #registration-deadline').blur();
      await expect(page.locator('#add-session #registration-deadline-error')).toHaveText(
        'The registration deadline must be on or before the start date, Jul 5, 2027.',
      );
    },
  );

  test('an empty submit shows every message, focuses Name, and adds nothing', async ({
    page,
  }, testInfo) => {
    const { camp } = await adminWithCamp(page);
    await page.goto(camp);
    await addButton(page).click();
    await expect(page.locator('#add-session #name-error')).toBeVisible();
    await expect(page.locator('#add-session #places-error')).toHaveText(
      'Enter the number of places, from 1 to 500.',
    );
    await expect(page.locator('#add-session #name')).toBeFocused();
    await expect(sessionRows(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'camp-session-errors');
    await expectAccessible(page);
  });

  test('a session starting before its end time is refused by the form, and one time alone asks for the other', async ({
    page,
  }) => {
    const { camp } = await adminWithCamp(page);
    await page.goto(camp);
    await fillSession(page, WEEK_1);
    await page.locator('#add-session #places').fill('20');
    await page.locator('#add-session #daily-start-time').fill('09:00');
    await addButton(page).click();
    await expect(page.locator('#add-session #daily-end-time-error')).toHaveText(
      'Enter the end time, or clear the start time.',
    );
    await page.locator('#add-session #daily-end-time').fill('08:00');
    await page.locator('#add-session #daily-end-time').blur();
    await expect(page.locator('#add-session #daily-end-time-error')).toContainText(
      'The end time must be after the start time, 9 AM.',
    );
  });
});

test.describe('Camp sessions: Delete and Undo', () => {
  test('Delete removes a session at once, and Undo brings it back unchanged', async ({
    page,
  }, testInfo) => {
    const { tenant } = await adminWithCamp(page);
    await seedCampSession(tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
      dailyStartTime: '09:00',
      dailyEndTime: '12:00',
      places: 20,
      registrationDeadline: WEEK_1.deadline,
    });
    await seedCampSession(tenant, JUNIOR.slug, {
      name: 'Week 2',
      startDate: WEEK_2.start,
      endDate: WEEK_2.end,
    });
    await page.goto(campPage(tenant));
    const first = sessionRows(page).first();
    const before = await first.innerText();
    await first.getByRole('button', { name: 'Delete Week 1' }).click();

    const status = sessionsCard(page).locator('[data-slot="session-status"]');
    await expect(status).toContainText('Week 1 deleted.');
    await expect(sessionRows(page).locator('h3')).toHaveText(['Week 2']);
    await expect(status.locator('[tabindex="-1"]')).toBeFocused();
    await screenshot(page, testInfo, 'camp-session-deleted');
    await expectAccessible(page);

    await status.getByRole('button', { name: 'Undo' }).click();
    await expect(status).toContainText('Week 1 restored.');
    await expect(sessionRows(page).locator('h3')).toHaveText(['Week 1', 'Week 2']);
    expect(await sessionRows(page).first().innerText()).toBe(before);
  });

  test('the Camps list follows each delete, and Undo brings the count back', async ({ page }) => {
    const { tenant, base } = await adminWithCamp(page);
    for (const week of [WEEK_1, WEEK_2]) {
      await seedCampSession(tenant, JUNIOR.slug, {
        name: week.name,
        startDate: week.start,
        endDate: week.end,
      });
    }
    const count = () => rows(page).first().locator('[data-slot="session-count"]');
    const status = sessionsCard(page).locator('[data-slot="session-status"]');
    await page.goto(`${base}/camps`);
    await expect(count()).toHaveText('2 sessions');

    await page.goto(campPage(tenant));
    await sessionRows(page).first().getByRole('button', { name: 'Delete Week 1' }).click();
    await expect(status).toContainText('Week 1 deleted.');
    await status.getByRole('button', { name: 'Undo' }).click();
    await expect(status).toContainText('Week 1 restored.');
    await page.goto(`${base}/camps`);
    await expect(count()).toHaveText('2 sessions');

    await page.goto(campPage(tenant));
    await sessionRows(page).first().getByRole('button', { name: 'Delete Week 1' }).click();
    await expect(status).toContainText('Week 1 deleted.');
    await page.goto(`${base}/camps`);
    await expect(count()).toHaveText('1 session');

    await page.goto(campPage(tenant));
    await sessionRows(page).first().getByRole('button', { name: 'Delete Week 2' }).click();
    await expect(sessionsCard(page)).toContainText('No sessions yet');
    await page.goto(`${base}/camps`);
    await expect(count()).toHaveText('No sessions yet');
  });

  test('a session with registrations shows its count and has no Delete', async ({
    page,
  }, testInfo) => {
    const { tenant } = await adminWithCamp(page);
    await seedCampSession(tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
      registeredCount: 4,
    });
    await seedCampSession(tenant, JUNIOR.slug, {
      name: 'Week 2',
      startDate: WEEK_2.start,
      endDate: WEEK_2.end,
    });
    await page.goto(campPage(tenant));
    const first = sessionRows(page).first();
    await expect(first.locator('[data-slot="session-registered"]')).toHaveText(
      '4 of 20 registered',
    );
    await expect(first.getByRole('button', { name: /^Delete/ })).toHaveCount(0);
    await expect(
      sessionRows(page).nth(1).getByRole('button', { name: 'Delete Week 2' }),
    ).toBeVisible();
    await screenshot(page, testInfo, 'camp-session-registered');
    await expectAccessible(page);
  });
});

test.describe('Camp sessions: changing the places', () => {
  const placesField = (row: Locator) => row.getByLabel('Places for Week 1');
  const savePlaces = (row: Locator) => row.getByRole('button', { name: 'Save places for Week 1' });
  const placesStatus = (row: Locator) => row.locator('[data-slot="places-status"]');
  const fieldError = (row: Locator) => row.locator('[data-slot="field-error"]');

  async function fullSession(page: Page) {
    const { tenant } = await memberOf(page, 'orgAdmin');
    const publicPage = await seedPublishedCamp(tenant, {
      ...JUNIOR,
      locations: [PELICAN],
      minimumAge: 9,
      maximumAge: 14,
      sessions: [
        {
          name: 'Week 1',
          startDate: dateFromToday(14),
          endDate: dateFromToday(18),
          places: 20,
          registrationDeadline: dateFromToday(11),
          registeredCount: 20,
        },
      ],
    });
    return { tenant, publicPage, camp: campPage(tenant) };
  }

  test('raising a full session from 20 to 22 says "Places saved." and shows "2 places left" on the public page, and Undo makes it full again', async ({
    page,
  }, testInfo) => {
    const { camp, publicPage } = await fullSession(page);
    await page.goto(publicPage);
    await expect(page.locator('[data-slot="session-places"]')).toHaveText('Full');

    await page.goto(camp);
    const row = sessionRows(page).first();
    await expect(row.locator('[data-slot="session-registered"]')).toHaveText('20 of 20 registered');
    await expect(placesField(row)).toHaveValue('20');
    await placesField(row).fill('22');
    await screenshot(page, testInfo, 'camp-places-edited');
    await savePlaces(row).click();

    await expect(placesStatus(row)).toContainText('Places saved.');
    await expect(row.locator('[data-slot="session-registered"]')).toHaveText('20 of 22 registered');
    await expect(row.locator('[data-slot="session-places"]')).toHaveText('22 places');
    await expect(savePlaces(row)).toBeFocused();
    await screenshot(page, testInfo, 'camp-places-saved');
    await expectAccessible(page);

    await page.goto(publicPage);
    await expect(page.locator('[data-slot="session-places"]')).toHaveText('2 places left');

    await page.goto(camp);
    await placesField(sessionRows(page).first()).fill('21');
    await savePlaces(sessionRows(page).first()).click();
    await placesStatus(sessionRows(page).first()).getByRole('button', { name: 'Undo' }).click();
    await expect(placesStatus(sessionRows(page).first())).toContainText('Places restored.');
    await expect(placesField(sessionRows(page).first())).toHaveValue('22');
    await page.goto(publicPage);
    await expect(page.locator('[data-slot="session-places"]')).toHaveText('2 places left');
  });

  test('places below the registered count show under the field on leaving it, keep the text, and are not saved', async ({
    page,
  }, testInfo) => {
    const { camp } = await fullSession(page);
    await page.goto(camp);
    const row = sessionRows(page).first();
    await placesField(row).fill('19');
    await placesField(row).blur();
    await expect(fieldError(row)).toHaveText('Use at least 20 places. 20 are registered.');
    await expect(placesField(row)).toHaveAttribute('aria-invalid', 'true');
    await expect(placesField(row)).toHaveValue('19');
    await screenshot(page, testInfo, 'camp-places-error');
    await expectAccessible(page);

    await savePlaces(row).click();
    await expect(placesField(row)).toBeFocused();
    await expect(row.locator('[data-slot="session-registered"]')).toHaveText('20 of 20 registered');

    await placesField(row).fill('20');
    await expect(fieldError(row)).toHaveCount(0);
    await page.reload();
    await expect(placesField(sessionRows(page).first())).toHaveValue('20');
  });

  test('a session with no registrations takes any places from 1 to 500, and refuses 501 under the field', async ({
    page,
  }) => {
    const { tenant } = await adminWithCamp(page);
    await seedCampSession(tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
    });
    await page.goto(campPage(tenant));
    const row = sessionRows(page).first();
    await placesField(row).fill('501');
    await placesField(row).blur();
    await expect(fieldError(row)).toHaveText('Enter a whole number of places from 1 to 500.');
    await placesField(row).fill('1');
    await savePlaces(row).click();
    await expect(placesStatus(row)).toContainText('Places saved.');
    await expect(row.locator('[data-slot="session-places"]')).toHaveText('1 place');
  });

  test('the field is reached, filled, and saved by keyboard, and its hint and error are linked to it', async ({
    page,
  }) => {
    const { camp } = await fullSession(page);
    await page.goto(camp);
    const row = sessionRows(page).first();
    await placesField(row).focus();
    await expect(placesField(row)).toHaveAttribute('aria-describedby', /^places-.+-description$/);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('19');
    await page.keyboard.press(tabKey(page));
    await expect(savePlaces(row)).toBeFocused();
    await expect(placesField(row)).toHaveAttribute('aria-describedby', /description .+-error$/);
    await expect(fieldError(row)).toHaveText('Use at least 20 places. 20 are registered.');

    await page.keyboard.press(`Shift+${tabKey(page)}`);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('21');
    await page.keyboard.press('Enter');
    await expect(placesStatus(row)).toContainText('Places saved.');
    await expect(row.locator('[data-slot="session-places"]')).toHaveText('21 places');
  });

  test('a session name of 100 letters with no break wraps, and its places field, error, and status fit at 320px', async ({
    page,
  }, testInfo) => {
    const unbroken = 'Wolfeschlegelsteinhausenbergerdorff'
      .repeat(3)
      .slice(0, MAX_CAMP_SESSION_NAME_LENGTH);
    const { tenant } = await memberOf(page, 'orgAdmin');
    await seedPublishedCamp(tenant, {
      ...JUNIOR,
      locations: [PELICAN],
      minimumAge: 9,
      maximumAge: 14,
      sessions: [
        {
          name: unbroken,
          startDate: dateFromToday(14),
          endDate: dateFromToday(18),
          places: 20,
          registrationDeadline: dateFromToday(11),
          registeredCount: 20,
        },
      ],
    });
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(campPage(tenant));
    const row = sessionRows(page).first();
    const field = row.getByLabel(`Places for ${unbroken}`);
    await expect(field).toHaveValue('20');
    await field.fill('19');
    await field.blur();
    await expect(fieldError(row)).toHaveText('Use at least 20 places. 20 are registered.');
    await screenshot(page, testInfo, 'camp-places-long-name-error');
    await expectAccessible(page);

    await field.fill('21');
    await row.getByRole('button', { name: `Save places for ${unbroken}` }).click();
    await expect(placesStatus(row)).toContainText('Places saved.');
    await screenshot(page, testInfo, 'camp-places-long-name-saved');
    await expectAccessible(page);
  });

  test('pressing Save places offline shows the offline alert and keeps the text', async ({
    page,
    context,
  }, testInfo) => {
    const { camp } = await fullSession(page);
    await page.goto(camp);
    const row = sessionRows(page).first();
    await placesField(row).fill('22');
    await context.setOffline(true);
    await expect(savePlaces(row)).toHaveAttribute('aria-disabled', 'true');
    await savePlaces(row).click({ force: true });
    await expect(row.getByRole('alert')).toContainText("You're offline. Nothing was sent.");
    await expect(placesField(row)).toHaveValue('22');
    await screenshot(page, testInfo, 'camp-places-offline');
    await expectAccessible(page);
    await context.setOffline(false);
  });

  test.describe('a save the server fails', () => {
    test.use({ expectedConvexErrors: ['campSessions:updatePlaces'] });

    test('keeps the text, and the alert says what to do', async ({ page }, testInfo) => {
      const { camp } = await fullSession(page);
      await failMutation(page, 'campSessions:updatePlaces');
      await page.goto(camp);
      const row = sessionRows(page).first();
      await placesField(row).fill('22');
      await savePlaces(row).click();
      await expect(row.getByRole('alert')).toContainText('The places could not be saved.');
      await expect(placesField(row)).toHaveValue('22');
      await screenshot(page, testInfo, 'camp-places-failed');
      await expectAccessible(page);
    });
  });
});

const ADULT_CAMP = { name: 'Adult Beach Skills Camp', slug: 'adult-beach-skills-camp' };
const MAYA = { kind: 'minor', minorName: 'Maya R.' } as const;
const registered = (name: string) => ({ name: new RegExp(`registered in ${name}$`) });
const DAY_TEXT = /[A-Z][a-z]{2} \d{1,2}, \d{4}/;
const REGISTRANTS_LINE = "The registrants show when you're connected.";
const WAITLIST_LINE = "The waitlist shows when you're connected.";

test.describe('Camp sessions: who registered', () => {
  const registrantsOf = (page: Page) => sessionRows(page).first().locator('app-camp-registrants');
  // Against the page, not the viewport, which the scrolling that a check does moves.
  const boxOf = (locator: Locator) =>
    locator.evaluate((element) => {
      const { y, height } = element.getBoundingClientRect();
      return { y: y + window.scrollY, height };
    });

  async function sessionWith(page: Page, places = 20) {
    const admin = await adminWithCamp(page);
    await seedCampSession(admin.tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
      places,
    });
    return admin;
  }

  async function openList(page: Page) {
    await sessionRows(page).first().getByRole('button', registered('Week 1')).click();
  }

  test('a minor shows with the guardian’s name and email and the date, and the list passes the axe helper', async ({
    page,
  }, testInfo) => {
    const { tenant, camp } = await sessionWith(page);
    const guardian = await seedUser(newUser('Guardian'));
    await seedCampRegistration(tenant, JUNIOR.slug, 'Week 1', guardian, MAYA);
    await page.goto(camp);
    const toggle = sessionRows(page).first().getByRole('button', registered('Week 1'));
    await expect(toggle).toHaveText('1 of 20 registered in Week 1');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const row = registrantsOf(page).getByRole('row', { name: /Maya R\./ });
    await expect(row.getByRole('rowheader')).toContainText('Maya R.');
    await expect(row.getByRole('rowheader')).toContainText(
      `Guardian: ${guardian.name}, ${guardian.email}`,
    );
    await expect(row.getByRole('cell')).toHaveText(DAY_TEXT);
    await screenshot(page, testInfo, 'camp-registrants');
    await expectAccessible(page);
    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await expect(registrantsOf(page)).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(row).toBeVisible();
  });

  test('an adult shows with no guardian line, beside a minor, sorted by name', async ({
    page,
  }, testInfo) => {
    const admin = await memberOf(page, 'orgAdmin');
    await seedCamp(admin.tenant, {
      ...ADULT_CAMP,
      locations: [PELICAN],
      minimumAge: 14,
      maximumAge: 99,
    });
    await seedCampSession(admin.tenant, ADULT_CAMP.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
    });
    const player = await seedUser(newUser('Player'));
    const guardian = await seedUser(newUser('Guardian'));
    await seedCampRegistration(admin.tenant, ADULT_CAMP.slug, 'Week 1', player, { kind: 'self' });
    await seedCampRegistration(admin.tenant, ADULT_CAMP.slug, 'Week 1', guardian, MAYA);
    await page.goto(campPage(admin.tenant, ADULT_CAMP.slug));
    await expect(registrantsOf(page)).toBeVisible();
    const rows = registrantsOf(page).locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).getByRole('rowheader')).toHaveText(player.name);
    await expect(rows.nth(0)).not.toContainText('Guardian');
    await expect(rows.nth(1).getByRole('rowheader')).toContainText('Maya R.');
    await expect(rows.nth(1).getByRole('rowheader')).toContainText(guardian.email);
    await screenshot(page, testInfo, 'camp-registrants-adult');
    await expectAccessible(page);
  });

  test('a long guardian email scrolls inside the list, not the page', async ({
    page,
  }, testInfo) => {
    const { tenant, camp } = await sessionWith(page);
    const base = newUser('Guardian');
    const guardian = await seedUser({
      ...base,
      email: `e2e-a-very-long-guardian-address-${base.email}`,
    });
    await seedCampRegistration(tenant, JUNIOR.slug, 'Week 1', guardian, MAYA);
    await page.goto(camp);
    await expect(registrantsOf(page)).toBeVisible();
    await expect(registrantsOf(page)).toContainText(guardian.email);
    await page.setViewportSize({ width: 320, height: 800 });
    const page320 = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(page320.scroll).toBeLessThanOrEqual(page320.client);
    await screenshot(page, testInfo, 'camp-registrants-long-email');
    await expectAccessible(page);
  });

  test('a name with no break scrolls the table inside its region, not the page, at 320px', async ({
    page,
  }, testInfo) => {
    const { tenant, camp } = await sessionWith(page);
    const guardian = await seedUser(newUser('Guardian'));
    const unbroken = 'Wolfeschlegelsteinhausenbergerdorff'.repeat(2).slice(0, 60);
    await seedCampRegistration(tenant, JUNIOR.slug, 'Week 1', guardian, {
      kind: 'minor',
      minorName: unbroken,
    });
    await page.goto(camp);
    await expect(registrantsOf(page)).toBeVisible();
    await page.setViewportSize({ width: 320, height: 800 });
    const region = registrantsOf(page).getByRole('region', { name: 'Registrants of Week 1' });
    await expect(region).toContainText(unbroken);
    const sizes = await region.evaluate((element) => ({
      regionScroll: element.scrollWidth,
      regionClient: element.clientWidth,
      pageScroll: document.documentElement.scrollWidth,
      pageClient: document.documentElement.clientWidth,
    }));
    expect(sizes.regionScroll).toBeGreaterThan(sizes.regionClient);
    expect(sizes.pageScroll).toBeLessThanOrEqual(sizes.pageClient);
    await screenshot(page, testInfo, 'camp-registrants-unbroken-name');
    await expectAccessible(page);
  });

  test('a session no one registered for says so', async ({ page }, testInfo) => {
    const { camp } = await sessionWith(page);
    await page.goto(camp);
    await openList(page);
    await expect(registrantsOf(page)).toHaveText('No one has registered yet.');
    await screenshot(page, testInfo, 'camp-registrants-empty');
    await expectAccessible(page);
  });

  test('the list shows a skeleton while its answer is held', async ({ page }, testInfo) => {
    const { camp } = await sessionWith(page);
    const held = await holdQueries(page, ['campRegistrations:listForSession'], {
      watchFromStart: false,
    });
    await page.goto(camp);
    await expect(sessionRows(page)).toHaveCount(1);
    held.watchNewSubscriptions();
    await openList(page);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(
      registrantsOf(page).getByRole('status').filter({ hasText: 'Loading the registrants.' }),
    ).toBeAttached();
    await screenshot(page, testInfo, 'camp-registrants-loading');
    await expectAccessible(page);
    held.release();
    await expect(registrantsOf(page)).toHaveText('No one has registered yet.');
  });

  test('the list takes the room of its skeleton for adults: the panel and the waitlist below it stay put', async ({
    page,
  }) => {
    const admin = await memberOf(page, 'orgAdmin');
    await seedCamp(admin.tenant, {
      ...ADULT_CAMP,
      locations: [PELICAN],
      minimumAge: 14,
      maximumAge: 99,
    });
    await seedCampSession(admin.tenant, ADULT_CAMP.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
    });
    for (const label of ['Player', 'Player']) {
      await seedCampRegistration(
        admin.tenant,
        ADULT_CAMP.slug,
        'Week 1',
        await seedUser(newUser(label)),
        { kind: 'self' },
      );
    }
    const held = await holdQueries(page, [
      'campRegistrations:listForSession',
      'campWaitlist:listForSession',
    ]);
    await page.goto(campPage(admin.tenant, ADULT_CAMP.slug));
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(registrantsOf(page).locator('tbody tr')).toHaveCount(2);
    const waitlist = sessionRows(page).first().locator('app-camp-waitlist');
    const loading = { panel: await boxOf(registrantsOf(page)), waitlist: await boxOf(waitlist) };
    held.release();
    await expect(registrantsOf(page).getByRole('region')).toBeVisible();
    await expect(waitlist).toContainText('No one is waiting.');
    const loaded = { panel: await boxOf(registrantsOf(page)), waitlist: await boxOf(waitlist) };
    expect(loaded.panel.y).toBe(loading.panel.y);
    expect(Math.abs(loaded.panel.height - loading.panel.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(loaded.waitlist.y - loading.waitlist.y)).toBeLessThanOrEqual(1);
  });

  for (const { places, case: label } of [
    { places: 1, case: 'no place free' },
    { places: 3, case: 'a place free for the first person waiting' },
  ]) {
    test(`the lists opened on load take the room of their skeletons with ${label}: the session below does not move`, async ({
      page,
    }) => {
      const admin = await memberOf(page, 'orgAdmin');
      await seedCamp(admin.tenant, {
        ...ADULT_CAMP,
        locations: [PELICAN],
        minimumAge: 14,
        maximumAge: 99,
      });
      await seedCampSession(admin.tenant, ADULT_CAMP.slug, {
        name: 'Week 1',
        startDate: WEEK_1.start,
        endDate: WEEK_1.end,
        places,
      });
      await seedCampSession(admin.tenant, ADULT_CAMP.slug, {
        name: 'Week 2',
        startDate: WEEK_2.start,
        endDate: WEEK_2.end,
      });
      const names = ['Player', 'Waiting', 'Waiting'];
      const [registered, ...waiting] = await Promise.all(names.map((n) => seedUser(newUser(n))));
      await seedCampRegistration(admin.tenant, ADULT_CAMP.slug, 'Week 1', registered, {
        kind: 'self',
      });
      for (const user of waiting) {
        await seedCampWaitlistEntry(admin.tenant, ADULT_CAMP.slug, 'Week 1', user, {
          kind: 'self',
        });
      }
      const held = await holdQueries(page, [
        'campRegistrations:listForSession',
        'campWaitlist:listForSession',
      ]);
      await page.goto(campPage(admin.tenant, ADULT_CAMP.slug));
      await expect(sessionRows(page)).toHaveCount(2);
      await expect.poll(() => held.isHolding()).toBe(true);
      const below = sessionRows(page).nth(1);
      const loading = await boxOf(below);
      held.release();
      await expect(registrantsOf(page).getByRole('region')).toBeVisible();
      await expect(
        sessionRows(page)
          .first()
          .locator('app-camp-waitlist')
          .getByRole('region')
          .locator('tbody tr'),
      ).toHaveCount(2);
      const loaded = await boxOf(below);
      expect(Math.abs(loaded.y - loading.y)).toBeLessThanOrEqual(1);
    });
  }

  const LONG_EMAIL_PREFIX = 'e2e-a-very-long-guardian-address-for-a-camp-waitlist-row-';
  const UNBROKEN_NAME = 'Wolfeschlegelsteinhausenbergerdorff'.repeat(2).slice(0, 60);
  const WIDTHS = [320, 360, 1280];
  const waitlistRegion = (page: Page) =>
    sessionRows(page).first().locator('app-camp-waitlist').getByRole('region');

  async function longEmailGuardian(label: string) {
    const base = newUser(label);
    const guardian = await seedUser({ ...base, email: `${LONG_EMAIL_PREFIX}${base.email}` });
    expect(guardian.email.length).toBeGreaterThanOrEqual(60);
    return guardian;
  }

  type Waiting = { kind: 'adult' } | { kind: 'minor'; name: string };

  for (const width of WIDTHS) {
    test(`an adult’s row and a minor’s row with a long guardian email take the room of the skeleton rows at ${width}px, and the held list passes the axe helper`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      const { tenant, camp } = await sessionWith(page);
      const adult = await seedUser(newUser('Player'));
      const guardian = await longEmailGuardian('Guardian');
      await seedCampRegistration(tenant, JUNIOR.slug, 'Week 1', adult, { kind: 'self' });
      await seedCampRegistration(tenant, JUNIOR.slug, 'Week 1', guardian, MAYA);
      const held = await holdQueries(page, ['campRegistrations:listForSession']);
      await page.goto(camp);
      await expect.poll(() => held.isHolding()).toBe(true);
      await expect(registrantsOf(page).locator('tbody tr')).toHaveCount(2);
      await expectAccessible(page);
      const loading = await boxOf(registrantsOf(page));
      held.release();
      await expect(registrantsOf(page).getByRole('region')).toContainText(guardian.email);
      const loaded = await boxOf(registrantsOf(page));
      expect(Math.abs(loaded.height - loading.height)).toBeLessThanOrEqual(0.5);
    });
  }

  const PLACES_WHEN_FULL = 1;
  const PLACES_WHEN_FREE = 3;

  async function waitlistedSession(page: Page, full: boolean, waiting: readonly Waiting[]) {
    const admin = await adminWithCamp(page);
    for (const week of [WEEK_1, WEEK_2]) {
      await seedCampSession(admin.tenant, JUNIOR.slug, {
        name: week.name,
        startDate: week.start,
        endDate: week.end,
        ...(week === WEEK_1 ? { places: full ? PLACES_WHEN_FULL : PLACES_WHEN_FREE } : {}),
      });
    }
    await seedCampRegistration(
      admin.tenant,
      JUNIOR.slug,
      'Week 1',
      await seedUser(newUser('Player')),
      { kind: 'self' },
    );
    for (const entry of waiting) {
      if (entry.kind === 'adult') {
        await seedCampWaitlistEntry(
          admin.tenant,
          JUNIOR.slug,
          'Week 1',
          await seedUser(newUser('Waiting')),
          { kind: 'self' },
        );
      } else {
        await seedCampWaitlistEntry(
          admin.tenant,
          JUNIOR.slug,
          'Week 1',
          await longEmailGuardian('Guardian'),
          { kind: 'minor', minorName: entry.name },
        );
      }
    }
    return admin;
  }

  const WAITLIST_CASES: readonly {
    name: string;
    full: boolean;
    waiting: readonly Waiting[];
  }[] = [
    {
      name: 'mixed, full',
      full: true,
      waiting: [{ kind: 'adult' }, { kind: 'minor', name: UNBROKEN_NAME }],
    },
    {
      name: 'mixed, a place free',
      full: false,
      waiting: [{ kind: 'minor', name: UNBROKEN_NAME }, { kind: 'adult' }],
    },
    { name: 'adults only, full', full: true, waiting: [{ kind: 'adult' }, { kind: 'adult' }] },
    {
      name: 'adults only, a place free',
      full: false,
      waiting: [{ kind: 'adult' }, { kind: 'adult' }],
    },
    {
      name: 'minors only, a place free',
      full: false,
      waiting: [
        { kind: 'minor', name: 'Maya R.' },
        { kind: 'minor', name: 'Jordan R.' },
      ],
    },
  ];

  for (const { name, full, waiting } of WAITLIST_CASES) {
    for (const width of WIDTHS) {
      test(`the waitlist takes the room of its skeleton, ${name}, at ${width}px: the waitlist and the session below hold still`, async ({
        page,
      }) => {
        const admin = await waitlistedSession(page, full, waiting);
        const held = await holdQueries(page, ['campWaitlist:listForSession'], {
          splitHeldAnswers: true,
        });
        await page.setViewportSize({ width, height: 800 });
        await page.goto(campPage(admin.tenant));
        await expect(sessionRows(page)).toHaveCount(2);
        await expect.poll(() => held.isHolding()).toBe(true);
        await expect(registrantsOf(page).getByRole('region')).toBeVisible();
        const waitlist = sessionRows(page).first().locator('app-camp-waitlist');
        await expect(waitlist.locator('tbody tr')).toHaveCount(waiting.length);
        await expect(waitlistRegion(page)).toHaveCount(0);
        const below = sessionRows(page).nth(1);
        const loading = { waitlist: await boxOf(waitlist), below: await boxOf(below) };
        held.release();
        await expect(waitlistRegion(page)).toBeVisible();
        const loaded = { waitlist: await boxOf(waitlist), below: await boxOf(below) };
        expect(Math.abs(loaded.waitlist.height - loading.waitlist.height)).toBeLessThanOrEqual(1);
        expect(Math.abs(loaded.below.y - loading.below.y)).toBeLessThanOrEqual(1);
        if (full) {
          const heights = await waitlistRegion(page)
            .locator('tbody tr')
            .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
          for (const height of heights)
            expect(Math.abs(height - heights[0])).toBeLessThanOrEqual(0.5);
        }
      });
    }
  }

  test('with a place free, the waitlist scrolls inside its region at 320px and shows all it holds', async ({
    page,
  }, testInfo) => {
    const admin = await waitlistedSession(page, false, [
      { kind: 'minor', name: UNBROKEN_NAME },
      { kind: 'adult' },
    ]);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(campPage(admin.tenant));
    const region = waitlistRegion(page);
    await expect(region.locator(ENTRY_ROWS)).toHaveCount(2);
    const promote = region.getByRole('button', { name: /^Promote/ });
    const box = (await promote.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);

    const sizes = await region.evaluate((element) => ({
      regionScroll: element.scrollWidth,
      regionClient: element.clientWidth,
      pageScroll: document.documentElement.scrollWidth,
      pageClient: document.documentElement.clientWidth,
    }));
    expect(sizes.regionScroll).toBeGreaterThan(sizes.regionClient);
    expect(sizes.pageScroll).toBeLessThanOrEqual(sizes.pageClient);
    await screenshot(page, testInfo, 'camp-waitlist-minor-320');
    await expectAccessible(page);

    await region.scrollIntoViewIfNeeded();
    await region.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
    const joined = region.locator('tbody tr td:nth-child(3)');
    const guardian = region.locator('[data-slot="waitlist-guardian"]').filter({ visible: true });
    await expect(joined).toHaveCount(2);
    await expect(guardian).toHaveCount(1);
    for (const [target, edge] of [
      [joined.nth(0), 'whole'],
      [joined.nth(1), 'whole'],
      [guardian, 'end'],
    ] as const) {
      const seen = await target.evaluate((element, which) => {
        const rect = element.getBoundingClientRect();
        const bounds = element.closest('[role="region"]')!.getBoundingClientRect();
        const cell = element.closest('td, th')!;
        const covered = [rect.right - 2, ...(which === 'whole' ? [rect.left + 2] : [])].some(
          (x) => {
            const hit = document.elementFromPoint(x, rect.top + rect.height / 2);
            return !hit || !cell.contains(hit);
          },
        );
        const inside = rect.right <= bounds.right && (which === 'end' || rect.left >= bounds.left);
        return { inside, covered };
      }, edge);
      expect(seen, 'in the region and not covered by the pinned Promote').toEqual({
        inside: true,
        covered: false,
      });
    }
  });

  const MANY = 201;

  test(`a session with ${MANY} registered shows a skeleton row for each, and the list takes their room`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const { tenant, camp } = await sessionWith(page, 500);
    const guardian = await seedUser(newUser('Guardian'));
    const participants = Array.from({ length: MANY }, (_, index) => ({
      kind: 'minor' as const,
      minorName: `Child ${String(index).padStart(3, '0')}`,
    }));
    await seedCampRegistrations(tenant, JUNIOR.slug, 'Week 1', guardian, participants);
    const held = await holdQueries(page, ['campRegistrations:listForSession']);
    await page.goto(camp);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(registrantsOf(page).locator('tbody tr')).toHaveCount(MANY);
    const waitlist = sessionRows(page).first().locator('app-camp-waitlist');
    const loading = { panel: await boxOf(registrantsOf(page)), waitlist: await boxOf(waitlist) };
    held.release();
    await expect(registrantsOf(page).getByRole('region')).toBeVisible();
    await expect(registrantsOf(page).locator('tbody tr')).toHaveCount(MANY);
    const loaded = { panel: await boxOf(registrantsOf(page)), waitlist: await boxOf(waitlist) };
    expect(loaded.panel.y).toBe(loading.panel.y);
    expect(Math.abs(loaded.panel.height - loading.panel.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(loaded.waitlist.y - loading.waitlist.y)).toBeLessThanOrEqual(1);
  });

  test('a list the server fails shows the alert with Try again and the rest of the page stays', async ({
    page,
  }, testInfo) => {
    const { camp } = await sessionWith(page);
    await failFirstAnswer(page, 'campRegistrations:listForSession');
    await page.goto(camp);
    await openList(page);
    await expect(registrantsOf(page).getByRole('alert')).toContainText(
      'The registrants could not be loaded.',
    );
    await expect(registrantsOf(page).getByRole('link', { name: 'Try again' })).toBeVisible();
    await expect(addForm(page)).toBeVisible();
    await screenshot(page, testInfo, 'camp-registrants-error');
    await expectAccessible(page);
  });

  test('a session row opened offline shows both lines, with no status, and keeps the row open', async ({
    page,
    context,
  }, testInfo) => {
    const { camp } = await sessionWith(page);
    const setConnected = await routeConvexConnection(context);
    await page.goto(camp);
    await expect(sessionRows(page)).toHaveCount(1);
    await setConnected(false);
    await openList(page);
    const waitlist = sessionRows(page).first().locator('app-camp-waitlist');
    await expect(registrantsOf(page).locator('[data-slot="offline-line"]')).toHaveText(
      REGISTRANTS_LINE,
    );
    await expect(waitlist.getByRole('heading', { level: 4, name: 'Waitlist' })).toBeVisible();
    await expect(waitlist.locator('[data-slot="offline-line"]')).toHaveText(WAITLIST_LINE);
    await expect(registrantsOf(page).getByRole('status')).toHaveCount(0);
    await expect(waitlist.getByRole('status').filter({ hasText: /\S/ })).toHaveCount(0);
    await expect(
      sessionRows(page).first().getByRole('button', registered('Week 1')),
    ).toHaveAttribute('aria-expanded', 'true');
    await screenshot(page, testInfo, 'camp-registrants-offline');
    await expectAccessible(page);
    await setConnected(true);
  });

  test('a session row whose lists have not answered shows both lines when the connection drops, then both lists when it returns', async ({
    page,
    context,
  }, testInfo) => {
    const { tenant, camp } = await sessionWith(page, 1);
    const guardian = await seedUser(newUser('Guardian'));
    const player = await seedUser(newUser('Player'));
    await seedCampRegistration(tenant, JUNIOR.slug, 'Week 1', guardian, MAYA);
    await seedCampWaitlistEntry(tenant, JUNIOR.slug, 'Week 1', player, { kind: 'self' });
    const held = await holdSubscriptions(page, [
      'campRegistrations:listForSession',
      'campWaitlist:listForSession',
    ]);
    await page.goto(camp);
    const toggle = sessionRows(page)
      .first()
      .getByRole('button', { name: /registered( \(\d+ waiting\))? in Week 1$/ });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(() => held.isHolding()).toBe(true);
    const waitlist = sessionRows(page).first().locator('app-camp-waitlist');
    await expect(registrantsOf(page).getByRole('status')).toHaveText('Loading the registrants.');
    await expect(waitlist.getByRole('status').filter({ hasText: /\S/ })).toHaveText(
      'Loading the waitlist.',
    );

    await context.setOffline(true);
    await expect(registrantsOf(page).locator('[data-slot="offline-line"]')).toHaveText(
      REGISTRANTS_LINE,
    );
    await expect(waitlist.getByRole('heading', { level: 4, name: 'Waitlist' })).toBeVisible();
    await expect(waitlist.locator('[data-slot="offline-line"]')).toHaveText(WAITLIST_LINE);
    await expect(registrantsOf(page).getByRole('status')).toHaveCount(0);
    await expect(waitlist.getByRole('status').filter({ hasText: /\S/ })).toHaveCount(0);
    await expect(sessionRows(page).first().locator('[data-slot="skeleton"]')).toHaveCount(0);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await screenshot(page, testInfo, 'camp-lists-offline-lines');
    await expectAccessible(page);

    await context.setOffline(false);
    held.release();
    await expect(registrantsOf(page).locator('tbody tr')).toHaveCount(1);
    await expect(waitlist.getByRole('region').locator('tbody tr')).toHaveCount(1);
    await expect(sessionRows(page).first().locator('[data-slot="offline-line"]')).toHaveCount(0);
  });
});

test.describe('Camp sessions: loading and failure states', () => {
  test('the camp and the sessions show skeletons while their answers are held', async ({
    page,
  }, testInfo) => {
    const { camp } = await adminWithCamp(page);
    const held = await holdQueries(page, ['camps:getForManagement']);
    await page.goto(camp);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(page.getByRole('status').filter({ hasText: 'Loading the camp.' })).toBeAttached();
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveCount(0);
    await screenshot(page, testInfo, 'camp-loading');
    await expectAccessible(page);
    held.release();
    await expect(main(page).getByRole('heading', { level: 1, name: JUNIOR.name })).toBeVisible();
  });

  test('the sessions held back show their own skeleton inside the card, and the add card waits for them', async ({
    page,
  }, testInfo) => {
    const { camp } = await adminWithCamp(page);
    const held = await holdQueries(page, ['campSessions:listForCamp']);
    await page.goto(camp);
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(main(page).getByRole('heading', { level: 1, name: JUNIOR.name })).toBeVisible();
    await expect(page.locator('#details')).toBeVisible();
    await expect(
      sessionsCard(page).getByRole('status').filter({ hasText: 'Loading the sessions.' }),
    ).toBeAttached();
    await expect(
      sessionsCard(page).locator('[data-slot="sessions-empty-placeholder"]'),
    ).toBeVisible();
    await expect(page.locator('#add-session')).toHaveCount(0);
    await screenshot(page, testInfo, 'camp-sessions-loading');
    await expectAccessible(page);
    held.release();
    await expect(sessionsCard(page)).toContainText('No sessions yet');
    await expect(addForm(page)).toBeVisible();
  });

  test('a sessions list that fails to load shows the alert, and the form stays', async ({
    page,
  }, testInfo) => {
    const { camp } = await adminWithCamp(page);
    await failFirstAnswer(page, 'campSessions:listForCamp');
    await page.goto(camp);
    await expect(sessionsCard(page).getByRole('alert')).toContainText(
      'The sessions could not be loaded.',
    );
    await expect(addForm(page)).toBeVisible();
    await screenshot(page, testInfo, 'camp-sessions-load-error');
    await expectAccessible(page);
  });

  test('a camp page opened at #add-session lands on the form when the sessions fail to load', async ({
    page,
  }) => {
    const { camp } = await adminWithCamp(page);
    await failFirstAnswer(page, 'campSessions:listForCamp');
    await page.goto(`${camp}#add-session`);
    await expect(sessionsCard(page).getByRole('alert')).toContainText(
      'The sessions could not be loaded.',
    );
    await expect(page.locator('#add-session #name')).toBeFocused();
    await expect(page.locator('#add-session #name')).toBeInViewport();
  });

  test('moving from one camp to another keeps the add card out until the second camp’s sessions answer', async ({
    page,
  }) => {
    const { tenant, camp } = await adminWithCamp(page);
    const fall = { name: 'Fall Break Camp', slug: 'fall-break-camp' };
    await seedCamp(tenant, { ...fall, locations: [PELICAN], minimumAge: 9, maximumAge: 14 });
    const held = await holdQueries(page, ['campSessions:listForCamp'], { holdFromStart: false });
    await page.goto(camp);
    await expect(sessionsCard(page)).toContainText('No sessions yet');
    await expect(addForm(page)).toBeVisible();

    held.holdNextAnswer();
    // A popstate makes the router reuse this page for the other camp, as an in-app link does.
    await page.evaluate(
      (path) => {
        history.pushState(null, '', path);
        window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      },
      campPage(tenant, fall.slug),
    );
    await expect(main(page).getByRole('heading', { level: 1, name: fall.name })).toBeVisible();
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(
      sessionsCard(page).getByRole('status').filter({ hasText: 'Loading the sessions.' }),
    ).toBeAttached();
    await expect(page.locator('#add-session')).toHaveCount(0);
    held.release();
    await expect(sessionsCard(page)).toContainText('No sessions yet');
    await expect(addForm(page)).toBeVisible();
  });

  test('pressing Add session offline shows the offline alert and keeps every field', async ({
    page,
    context,
  }, testInfo) => {
    const { camp } = await adminWithCamp(page);
    await page.goto(camp);
    await fillSession(page, WEEK_1);
    await page.locator('#add-session #places').fill('20');
    await context.setOffline(true);
    await expect(addButton(page)).toHaveAttribute('aria-disabled', 'true');
    // `force`: Playwright treats aria-disabled as not actionable, and the page must answer the press.
    await addButton(page).click({ force: true });
    await expect(addForm(page).getByRole('alert')).toContainText(
      "You're offline. Nothing was sent.",
    );
    await expect(page.locator('#add-session #name')).toHaveValue('Week 1');
    await expect(page.locator('#add-session #places')).toHaveValue('20');
    await screenshot(page, testInfo, 'camp-session-offline');
    await expectAccessible(page);
    await context.setOffline(false);
  });

  test.describe('an add the server fails', () => {
    test.use({ expectedConvexErrors: ['campSessions:add'] });

    test('keeps every field and the alert says what to do', async ({ page }, testInfo) => {
      const { camp } = await adminWithCamp(page);
      await failMutation(page, 'campSessions:add');
      await page.goto(camp);
      await fillSession(page, WEEK_1);
      await page.locator('#add-session #places').fill('20');
      await addButton(page).click();
      await expect(addForm(page).getByRole('alert')).toContainText(
        'The session could not be added.',
      );
      await expect(page.locator('#add-session #name')).toHaveValue('Week 1');
      await expect(page.locator('#add-session #start-date')).toHaveValue(WEEK_1.start);
      await expect(page.locator('#add-session #end-date')).toHaveValue(WEEK_1.end);
      await expect(page.locator('#add-session #registration-deadline')).toHaveValue(
        WEEK_1.deadline,
      );
      await expect(page.locator('#add-session #places')).toHaveValue('20');
      await screenshot(page, testInfo, 'camp-session-add-error');
      await expectAccessible(page);
    });
  });
});

test.describe('Camp sessions: the page holds still on load', () => {
  const DAILY = { dailyStartTime: '09:00', dailyEndTime: '12:00' };
  const WEEK_4 = { name: 'Week 4', start: '2027-07-26', end: '2027-07-30' };
  const SETTLE_AFTER_LISTS_MS = 1_000;
  const GOOD_SHIFT = 0.01;
  const placeholderRows = (page: Page) =>
    sessionsCard(page).locator('[data-slot="session-placeholder"]');
  const emptyPlaceholder = (page: Page) =>
    sessionsCard(page).locator('[data-slot="sessions-empty-placeholder"]');
  const pageHeader = (page: Page) => main(page).locator('div:has(> div > h1)');
  const addCard = (page: Page) => page.locator('#add-session');
  // Against the page, not the viewport, which the scrolling that a check does moves.
  const boxOf = (locator: Locator) =>
    locator.evaluate((element) => {
      const { y, height } = element.getBoundingClientRect();
      return { y: y + window.scrollY, height };
    });

  interface AddCardWatch {
    e2eAddCardFirstTop?: number;
  }
  // A mutation callback runs before the frame that first paints the card, and before any list it renders with can answer.
  async function recordAddCardFirstPaint(page: Page) {
    await page.addInitScript(() => {
      new MutationObserver((_, observer) => {
        const card = document.getElementById('add-session');
        if (!card) return;
        (window as Window & AddCardWatch).e2eAddCardFirstTop =
          card.getBoundingClientRect().top + window.scrollY;
        observer.disconnect();
      }).observe(document, { childList: true, subtree: true });
    });
  }

  async function expectAddCardWhereItFirstPainted(page: Page) {
    const first = await page.evaluate(() => (window as Window & AddCardWatch).e2eAddCardFirstTop);
    expect(first, 'the add card was recorded when it appeared').toBeDefined();
    const { y } = await boxOf(addCard(page));
    expect(Math.abs(y - first!)).toBeLessThanOrEqual(1);
  }

  interface ShiftWatch {
    e2eCampPageShift?: number;
  }
  async function watchCampPageShift(page: Page) {
    await page.addInitScript(() => {
      const watch = window as Window & ShiftWatch;
      watch.e2eCampPageShift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as (PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
        })[]) {
          if (!entry.hadRecentInput) {
            watch.e2eCampPageShift = (watch.e2eCampPageShift ?? 0) + entry.value;
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
  }

  const campPageShift = (page: Page) =>
    page.evaluate(() => (window as Window & ShiftWatch).e2eCampPageShift);

  async function campWithSessions(page: Page, width: number, sessions: CampSessionSeed[]) {
    await page.setViewportSize({ width, height: 800 });
    const admin = await adminWithCamp(page);
    for (const session of sessions) await seedCampSession(admin.tenant, JUNIOR.slug, session);
    return admin;
  }

  async function openWithSessionsHeld(page: Page, camp: string) {
    await recordAddCardFirstPaint(page);
    const held = await holdQueries(page, ['campSessions:listForCamp']);
    await page.goto(camp);
    await expect(main(page).getByRole('heading', { level: 1, name: JUNIOR.name })).toBeVisible();
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(addCard(page)).toHaveCount(0);
    const sessionBoxes = async () => ({
      header: await boxOf(pageHeader(page)),
      sessions: await boxOf(sessionsCard(page)),
    });
    return { held, sessionBoxes };
  }

  async function heldSessions(page: Page, width: number, sessions: CampSessionSeed[]) {
    const admin = await campWithSessions(page, width, sessions);
    return openWithSessionsHeld(page, admin.camp);
  }

  const upcoming = (weeks: (typeof WEEK_1)[], change: Partial<CampSessionSeed> = DAILY) =>
    weeks.map((week) => ({ name: week.name, startDate: week.start, endDate: week.end, ...change }));

  const endedWeek = (week: number, times: Partial<CampSessionSeed> = DAILY): CampSessionSeed => ({
    name: `Week ${week}`,
    startDate: dateFromToday(-7 * (5 - week) - 4),
    endDate: dateFromToday(-7 * (5 - week)),
    ...times,
    registeredCount: 2,
  });
  const ENDED = [1, 2, 3].map((week) => endedWeek(week));

  for (const width of [320, 360, 1280]) {
    test(`ended sessions with registrations take the room of their placeholders, and the add card appears with them and stays put at ${width}px`, async ({
      page,
    }) => {
      const { held, sessionBoxes } = await heldSessions(page, width, ENDED);
      await expect(placeholderRows(page)).toHaveCount(3);
      const loading = await sessionBoxes();
      held.release();
      await expect(sessionRows(page)).toHaveCount(3);
      await expect(sessionRows(page).getByRole('button', { name: /^Delete/ })).toHaveCount(0);
      await expect(sessionRows(page).locator('app-camp-registrants')).toHaveCount(0);
      const loaded = await sessionBoxes();
      expect(Math.abs(loaded.sessions.height - loading.sessions.height)).toBeLessThanOrEqual(1);
      await expectAddCardWhereItFirstPainted(page);
    });
  }

  for (const width of [360, 1280]) {
    test(`upcoming sessions with Delete take the room of their placeholders, and the add card appears with them and stays put at ${width}px`, async ({
      page,
    }) => {
      const { held, sessionBoxes } = await heldSessions(
        page,
        width,
        upcoming([WEEK_1, WEEK_2, WEEK_3]),
      );
      await expect(placeholderRows(page)).toHaveCount(3);
      const loading = await sessionBoxes();
      held.release();
      await expect(sessionRows(page)).toHaveCount(3);
      await expect(sessionRows(page).getByRole('button', { name: /^Delete/ })).toHaveCount(3);
      const loaded = await sessionBoxes();
      expect(Math.abs(loaded.sessions.height - loading.sessions.height)).toBeLessThanOrEqual(1);
      await expectAddCardWhereItFirstPainted(page);
    });
  }

  for (const width of [320, 360, 1280]) {
    test(`a draft with no session says to add one first from the start, "No sessions yet" takes the room of its placeholder, and the add card appears with it at ${width}px`, async ({
      page,
    }) => {
      const { held, sessionBoxes } = await heldSessions(page, width, []);
      await expect(emptyPlaceholder(page)).toHaveCount(1);
      const publish = main(page).getByRole('button', { name: 'Publish' });
      await expect(publish).toHaveAttribute('aria-disabled', 'true');
      await expect(main(page).getByText('Add a session first.')).toBeVisible();
      const loading = await sessionBoxes();
      held.release();
      await expect(sessionsCard(page)).toContainText('No sessions yet');
      const loaded = await sessionBoxes();
      expect(Math.abs(loaded.header.height - loading.header.height)).toBeLessThanOrEqual(1);
      await expectAddCardWhereItFirstPainted(page);
    });
  }

  const SHAPES: {
    label: string;
    sessions: CampSessionSeed[];
    published?: boolean;
    adultIn?: string;
    answered: (page: Page) => Promise<void>;
  }[] = [
    {
      label: 'ended sessions with registrations, the second with no daily times',
      sessions: [endedWeek(1), endedWeek(2, {}), endedWeek(3)],
      answered: async (page) => {
        await expect(sessionRows(page)).toHaveCount(3);
        await expect(sessionRows(page).nth(1).locator('[data-slot="session-times"]')).toHaveCount(
          0,
        );
      },
    },
    {
      label: 'a draft’s upcoming sessions with no one registered, each with Delete',
      sessions: upcoming([WEEK_1, WEEK_2, WEEK_3]),
      answered: async (page) => {
        await expect(sessionRows(page).getByRole('button', { name: /^Delete/ })).toHaveCount(3);
      },
    },
    {
      label: 'a published camp’s only session with no one registered, required while published',
      sessions: upcoming([WEEK_1]),
      published: true,
      answered: async (page) => {
        await expect(sessionRows(page).locator('[data-slot="session-required"]')).toHaveText(
          'Required while published',
        );
      },
    },
    {
      label: 'an upcoming session with an adult registered, whose lists open on load',
      sessions: upcoming([WEEK_1]),
      adultIn: WEEK_1.name,
      answered: async (page) => {
        const row = sessionRows(page).first();
        await expect(row.locator('app-camp-registrants').getByRole('region')).toBeVisible();
        await expect(row.locator('app-camp-waitlist')).toContainText('No one is waiting.');
      },
    },
  ];

  for (const shape of SHAPES) {
    for (const width of [320, 360, 1280]) {
      test(`the add card appears where it stays once the sessions and then their lists answer: ${shape.label}, at ${width}px`, async ({
        page,
      }) => {
        const admin = await campWithSessions(page, width, shape.sessions);
        if (shape.published) {
          await convexRun('testing:publishSeededCamp', {
            organizationSlug: admin.tenant.slug,
            campSlug: JUNIOR.slug,
          });
        }
        if (shape.adultIn) {
          const adult = await seedUser(newUser('Player'));
          await seedCampRegistration(admin.tenant, JUNIOR.slug, shape.adultIn, adult, {
            kind: 'self',
          });
        }
        const { held } = await openWithSessionsHeld(page, admin.camp);
        await expect(placeholderRows(page)).toHaveCount(shape.sessions.length);
        held.release();
        await expect(addCard(page)).toBeVisible();
        await shape.answered(page);
        await expectAddCardWhereItFirstPainted(page);
      });
    }
  }

  for (const [label, sessions, adultIn] of [
    ['an upcoming session with an adult registered', upcoming([WEEK_1]), WEEK_1.name],
    ['an upcoming session with no daily times', upcoming([WEEK_1], {}), null],
  ] as const) {
    test(`a camp with ${label} loads with a layout shift of ${GOOD_SHIFT} or less at 1280×1000`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'WebKit records no layout-shift entries');
      const admin = await campWithSessions(page, 1280, sessions);
      await page.setViewportSize({ width: 1280, height: 1000 });
      if (adultIn) {
        const adult = await seedUser(newUser('Player'));
        await seedCampRegistration(admin.tenant, JUNIOR.slug, adultIn, adult, { kind: 'self' });
      }
      await watchCampPageShift(page);
      await page.goto(admin.camp);
      await expect(sessionRows(page)).toHaveCount(1);
      await expect(addCard(page)).toBeVisible();
      if (adultIn) {
        await expect(
          sessionRows(page).first().locator('app-camp-registrants').getByRole('region'),
        ).toBeVisible();
      }
      await page.waitForTimeout(SETTLE_AFTER_LISTS_MS);
      expect(await campPageShift(page)).toBeLessThanOrEqual(GOOD_SHIFT);
    });
  }

  test('Publish and its hint follow the camp’s session count: a session added enables Publish, deleting the last dims it again, and Undo enables it', async ({
    page,
  }) => {
    const { camp } = await adminWithCamp(page);
    await page.goto(camp);
    const publish = main(page).getByRole('button', { name: 'Publish' });
    const hint = main(page).getByText('Add a session first.');
    await expect(sessionsCard(page)).toContainText('No sessions yet');
    await expect(publish).toHaveAttribute('aria-disabled', 'true');
    await expect(hint).toBeVisible();

    await page.locator('#add-session #places').fill('20');
    await fillSession(page, WEEK_1);
    await addButton(page).click();
    await expect(sessionRows(page)).toHaveCount(1);
    await expect(publish).not.toHaveAttribute('aria-disabled');
    await expect(publish).not.toHaveAttribute('aria-describedby');
    await expect(hint).toHaveCount(0);

    await sessionRows(page).first().getByRole('button', { name: 'Delete Week 1' }).click();
    const status = sessionsCard(page).locator('[data-slot="session-status"]');
    await expect(status).toContainText('Week 1 deleted.');
    await expect(publish).toHaveAttribute('aria-disabled', 'true');
    await expect(publish).toHaveAttribute('aria-describedby', 'publish-hint');
    await expect(hint).toBeVisible();

    await status.getByRole('button', { name: 'Undo' }).click();
    await expect(status).toContainText('Week 1 restored.');
    await expect(publish).not.toHaveAttribute('aria-disabled');
    await expect(hint).toHaveCount(0);
  });

  for (const width of [1280, 360]) {
    test(`a camp shaped like the demo camp loads with a layout shift of ${GOOD_SHIFT} or less at ${width}×800`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'WebKit records no layout-shift entries');
      await page.setViewportSize({ width, height: 800 });
      const admin = await adminWithCamp(page);
      for (const [week, places] of [
        [WEEK_1, 20],
        [WEEK_2, 20],
        [WEEK_3, 20],
        [WEEK_4, 1],
      ] as const) {
        await seedCampSession(admin.tenant, JUNIOR.slug, {
          name: week.name,
          startDate: week.start,
          endDate: week.end,
          ...DAILY,
          places,
        });
      }
      await convexRun('testing:publishSeededCamp', {
        organizationSlug: admin.tenant.slug,
        campSlug: JUNIOR.slug,
      });
      const [adult, guardian, holder, waiting] = await Promise.all(
        ['Player', 'Guardian', 'Holder', 'Waiting'].map((label) => seedUser(newUser(label))),
      );
      await seedCampRegistration(admin.tenant, JUNIOR.slug, 'Week 1', adult, { kind: 'self' });
      await seedCampRegistration(admin.tenant, JUNIOR.slug, 'Week 1', guardian, MAYA);
      await seedCampRegistration(admin.tenant, JUNIOR.slug, 'Week 4', holder, {
        kind: 'minor',
        minorName: 'Sam R.',
      });
      await seedCampWaitlistEntry(admin.tenant, JUNIOR.slug, 'Week 4', waiting, { kind: 'self' });
      await watchCampPageShift(page);
      await page.goto(admin.camp);
      await expect(sessionRows(page)).toHaveCount(4);
      const [week1, week4] = [sessionRows(page).nth(0), sessionRows(page).nth(3)];
      await expect(week1.locator('app-camp-registrants').getByRole('region')).toBeVisible();
      await expect(week1.locator('app-camp-waitlist')).toContainText('No one is waiting.');
      await expect(week4.locator('app-camp-registrants').getByRole('region')).toBeVisible();
      await expect(week4.locator('app-camp-waitlist').getByRole('region')).toBeVisible();
      await page.waitForTimeout(SETTLE_AFTER_LISTS_MS);
      expect(await campPageShift(page)).toBeLessThanOrEqual(GOOD_SHIFT);
    });
  }
});

test.describe('who may open a camp’s page', () => {
  function sentFrames(page: Page): string[] {
    const frames: string[] = [];
    page.on('websocket', (socket) => {
      socket.on('framesent', (frame) => {
        frames.push(String(frame.payload));
      });
    });
    return frames;
  }

  const noAccess = (page: Page) =>
    main(page).getByRole('heading', { level: 1, name: 'You can’t manage this camp' });

  async function organizerOf(page: Page, campSlugs: string[]) {
    const { user, tenant } = await memberOf(page, null);
    await seedCamps(tenant);
    await convexRun('testing:addLeagueOrganizer', {
      organizationSlug: tenant.slug,
      email: user.email,
      leagueSlugs: [],
      campSlugs,
    });
    return tenant;
  }

  test('a league organizer assigned to the camp opens it with the organizer sidebar, and adds a session', async ({
    page,
    isMobile,
  }, testInfo) => {
    const tenant = await organizerOf(page, [JUNIOR.slug]);
    await page.goto(campPage(tenant));
    await expect(main(page).getByRole('heading', { level: 1, name: JUNIOR.name })).toBeVisible();
    const crumbs = main(page).getByRole('navigation', { name: 'Breadcrumb' });
    await expect(crumbs.getByRole('link', { name: 'Your organizations' })).toHaveAttribute(
      'href',
      '/app',
    );
    if (isMobile) await page.getByRole('button', { name: 'Open navigation' }).click();
    const nav = page.getByRole('navigation', { name: `${tenant.name} camps` });
    await expect(nav.getByRole('link', { name: JUNIOR.name })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(nav.getByRole('link', { name: FALL.name })).toHaveCount(0);
    if (isMobile) await closeNavigationSheet(page);
    await screenshot(page, testInfo, 'camp-organizer');
    await expectAccessible(page);

    await fillSession(page, WEEK_1);
    await page.locator('#add-session #places').fill('20');
    await addButton(page).click();
    await expect(sessionRows(page).locator('h3')).toHaveText(['Week 1']);
  });

  for (const [label, role] of [
    ['a league organizer assigned another camp', 'organizer'],
    ['a signed-in user with no membership', null],
  ] as const) {
    test(
      `${label} sees the no-access view, and no camp data is requested`,
      VIEWPORT_AGNOSTIC,
      async ({ page }) => {
        const tenant =
          role === 'organizer'
            ? await organizerOf(page, [FALL.slug])
            : await memberOf(page, null).then(async (member) => {
                await seedCamps(member.tenant);
                return member.tenant;
              });
        const frames = sentFrames(page);
        await page.goto(campPage(tenant));
        await expect(noAccess(page)).toBeVisible();
        expect(frames.join('\n')).toContain('camps:getForManagement');
        expect(frames.join('\n')).not.toContain('campSessions:listForCamp');
      },
    );
  }

  test('the no-access view passes the axe helper', async ({ page }, testInfo) => {
    const { tenant } = await memberOf(page, null);
    await seedCamps(tenant);
    await page.goto(campPage(tenant));
    await expect(noAccess(page)).toBeVisible();
    await screenshot(page, testInfo, 'camp-no-access');
    await expectAccessible(page);
  });

  test('an org admin of another organization sees the no-access view', async ({ page }) => {
    await memberOf(page, 'orgAdmin');
    const other = await seedTenant({ name: 'E2E Other Camps', locations: LOCATIONS });
    await seedCamps(other);
    await page.goto(campPage(other));
    await expect(noAccess(page)).toBeVisible();
  });

  test(
    'a signed-out visitor is sent to sign in, with the camp page as returnTo',
    VIEWPORT_AGNOSTIC,
    async ({ page }) => {
      const tenant = await seedTenant({ name: 'E2E Camps Signed Out', locations: LOCATIONS });
      await seedCamps(tenant);
      await page.goto(campPage(tenant));
      await expect(page).toHaveURL(/\/sign-in\?/);
      expect(new URL(page.url()).searchParams.get('returnTo')).toBe(campPage(tenant));
    },
  );

  test('another organization’s camp slug under this organization is not found', async ({
    page,
  }, testInfo) => {
    const { tenant } = await memberOf(page, 'orgAdmin');
    const other = await seedTenant({ name: 'E2E Other Camps', locations: LOCATIONS });
    await seedCamp(other, { ...FALL, locations: [PELICAN], minimumAge: 9, maximumAge: 14 });
    await page.goto(campPage(tenant, FALL.slug));
    await expect(
      main(page).getByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeVisible();
    await screenshot(page, testInfo, 'camp-not-found');
    await expectAccessible(page);
  });
});

test.describe('Camp sessions: the waitlist', () => {
  const waitlistOf = (page: Page) => sessionRows(page).first().locator('app-camp-waitlist');
  const waitingToggle = (page: Page) =>
    sessionRows(page)
      .first()
      .getByRole('button', { name: /registered( \(\d+ waiting\))? in Week 1$/ });
  const placesField = (page: Page) => sessionRows(page).first().getByLabel('Places for Week 1');
  const savePlaces = (page: Page) =>
    sessionRows(page).first().getByRole('button', { name: 'Save places for Week 1' });

  async function fullWithTwoWaiting(page: Page) {
    const admin = await adminWithCamp(page);
    await seedCampSession(admin.tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
      places: 1,
      registeredCount: 1,
    });
    const guardian = await seedUser(newUser('Guardian'));
    const player = await seedUser(newUser('Player'));
    await seedCampWaitlistEntry(admin.tenant, JUNIOR.slug, 'Week 1', guardian, MAYA);
    await seedCampWaitlistEntry(admin.tenant, JUNIOR.slug, 'Week 1', player, { kind: 'self' });
    return { ...admin, guardian, player };
  }

  test('lists who waits in the order they joined, with the guardian’s email, and offers no Promote while no place is free', async ({
    page,
  }, testInfo) => {
    const { camp, guardian, player } = await fullWithTwoWaiting(page);
    await page.goto(camp);
    await expect(waitingToggle(page)).toHaveText('1 of 1 registered (2 waiting) in Week 1');
    await expect(
      sessionRows(page)
        .first()
        .getByRole('button', { name: /^Delete/ }),
    ).toHaveCount(0);
    await expect(waitingToggle(page)).toHaveAttribute('aria-expanded', 'true');
    const rows = waitlistOf(page).getByRole('region').locator('tbody tr');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Maya R.');
    await expect(rows.nth(0)).toContainText(`Guardian: ${guardian.name}, ${guardian.email}`);
    await expect(rows.nth(1)).toContainText(player.name);
    await expect(rows.nth(1)).not.toContainText('Guardian');
    await expect(waitlistOf(page).getByRole('button')).toHaveCount(0);
    await expect(waitlistOf(page)).toContainText('No place is free. Raise the places first.');
    await screenshot(page, testInfo, 'camp-waitlist');
    await expectAccessible(page);
  });

  test('raising the places offers Promote on the first person, who then holds a place, and the next one is first', async ({
    page,
  }, testInfo) => {
    const { camp } = await fullWithTwoWaiting(page);
    await page.goto(camp);
    await expect(waitlistOf(page)).toBeVisible();
    await placesField(page).fill('2');
    await savePlaces(page).click();
    await expect(waitingToggle(page)).toHaveText('1 of 2 registered (2 waiting) in Week 1');

    const promote = waitlistOf(page).getByRole('button', { name: 'Promote Maya R.' });
    await expect(waitlistOf(page).getByRole('button')).toHaveCount(1);
    await expect(promote).toBeVisible();
    await screenshot(page, testInfo, 'camp-waitlist-promote');
    await expectAccessible(page);
    await promote.click();

    const status = waitlistOf(page).locator('[data-slot="alert"]');
    await expect(status).toContainText('Maya R. has a place. Registered for Week 1.');
    await expect(status).toBeFocused();
    await expect(waitingToggle(page)).toHaveText('2 of 2 registered (1 waiting) in Week 1');
    await expect(waitlistOf(page).locator('tbody tr')).toHaveCount(1);
    await expect(waitlistOf(page).getByRole('button')).toHaveCount(0);
    await screenshot(page, testInfo, 'camp-waitlist-promoted');
    await expectAccessible(page);
  });

  test('a session with no one waiting says so', async ({ page }, testInfo) => {
    const admin = await adminWithCamp(page);
    await seedCampSession(admin.tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
    });
    await page.goto(admin.camp);
    await waitingToggle(page).click();
    await expect(waitlistOf(page)).toContainText('No one is waiting.');
    await screenshot(page, testInfo, 'camp-waitlist-empty');
    await expectAccessible(page);
  });

  test('a long name with no break stays inside the list at 320px', async ({ page }, testInfo) => {
    const admin = await adminWithCamp(page);
    await seedCampSession(admin.tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
      places: 1,
      registeredCount: 1,
    });
    const base = newUser('Guardian');
    const guardian = await seedUser({
      ...base,
      email: `e2e-a-very-long-guardian-address-${base.email}`,
    });
    const unbroken = 'Wolfeschlegelsteinhausenbergerdorff'.repeat(2).slice(0, 60);
    await seedCampWaitlistEntry(admin.tenant, JUNIOR.slug, 'Week 1', guardian, {
      kind: 'minor',
      minorName: unbroken,
    });
    await page.goto(admin.camp);
    await expect(waitlistOf(page)).toContainText(unbroken);
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    await screenshot(page, testInfo, 'camp-waitlist-long-name');
    await expectAccessible(page);
  });
});

test.describe('Camp sessions: the waitlist order and the pinned Promote', () => {
  interface Entry {
    name: string;
    guardian: () => Promise<TestUser>;
    adult?: true;
  }
  const LIMIT_ROW: Entry = { name: LIMIT_MINOR_NAME, guardian: seedLimitGuardian };
  const MAX_ROW: Entry = { name: MAX_MINOR_NAME, guardian: seedMaxGuardian };
  const MAYA_ROW: Entry = { name: 'Maya R.', guardian: () => seedUser(newUser('Guardian')) };
  const DEMO_ROW: Entry = { name: 'Maya R.', guardian: seedDemoWidthGuardian };
  const DEMO_ROW_2: Entry = { name: 'Sam R.', guardian: seedDemoWidthGuardian };
  const ADULT_ROW: Entry = {
    name: 'Player',
    guardian: () => seedUser(newUser('Waiting')),
    adult: true,
  };
  const waitlistOf = (page: Page) => sessionRows(page).first().locator('app-camp-waitlist');
  const regionOf = (page: Page) => waitlistOf(page).getByRole('region');
  const bodyRows = (page: Page) => regionOf(page).locator(ENTRY_ROWS);
  const headersOf = (page: Page) => regionOf(page).locator('thead th').filter({ visible: true });

  /** Week 1 holds places for three and one registration, so a place is free and Promote shows on the first row, unless `places` leaves none free. */
  async function waitlistWith(page: Page, entries: readonly Entry[], places = 3) {
    const admin = await adminWithCamp(page);
    await seedCampSession(admin.tenant, JUNIOR.slug, {
      name: 'Week 1',
      startDate: WEEK_1.start,
      endDate: WEEK_1.end,
      places,
      registeredCount: 1,
    });
    const guardians: TestUser[] = [];
    for (const entry of entries) {
      const guardian = await entry.guardian();
      guardians.push(guardian);
      await seedCampWaitlistEntry(
        admin.tenant,
        JUNIOR.slug,
        'Week 1',
        guardian,
        entry.adult ? { kind: 'self' } : { kind: 'minor', minorName: entry.name },
      );
    }
    return { ...admin, guardians };
  }

  async function openAt(page: Page, width: number, entries: readonly Entry[], places = 3) {
    const admin = await waitlistWith(page, entries, places);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(admin.camp);
    await expect(bodyRows(page)).toHaveCount(entries.length);
    await showFromStart(regionOf(page));
    return admin;
  }

  for (const width of [1280, 640]) {
    test(`any row keeps its position and Joined uncovered, with Joined before the name, at ${width}px`, async ({
      page,
    }) => {
      expect(MAX_ROW.name).toHaveLength(MAX_MINOR_NAME_LENGTH);
      expect(MAX_GUARDIAN_NAME).toHaveLength(MAX_USER_NAME_LENGTH);
      await openAt(page, width, [LIMIT_ROW, MAX_ROW]);
      await expect(headersOf(page)).toHaveText(['Position', 'Joined', 'Name', 'Promote']);
      expect(await scrollsInsideItsRegion(regionOf(page))).toBe(true);
      for (const row of await bodyRows(page).all()) {
        expect(await isUncovered(row.locator('td').nth(0)), 'position').toBe(true);
        expect(await isUncovered(row.locator('td').nth(1)), 'Joined').toBe(true);
      }
    });
  }

  test('the first line of a name of 25 characters is uncovered at 1280px', async ({ page }) => {
    const { guardians } = await openAt(page, 1280, [LIMIT_ROW]);
    expect(LIMIT_MINOR_NAME).toHaveLength(25);
    expect(guardians[0].name).toHaveLength(25);
    expect(guardians[0].email).toHaveLength(LIMIT_EMAIL_LENGTH);
    const name = bodyRows(page).first().getByRole('rowheader');
    await expect(name).toContainText(LIMIT_MINOR_NAME);
    expect(await isUncovered(name)).toBe(true);
  });

  test('while Promote reads Promoting…, Joined and the name stay uncovered, and the result takes focus after', async ({
    page,
  }) => {
    const held = await holdMutations(page);
    await openAt(page, 1280, [LIMIT_ROW, MAYA_ROW]);
    const first = bodyRows(page).first();
    held.hold();
    await first.getByRole('button', { name: `Promote ${LIMIT_MINOR_NAME}` }).click();
    await expect(first.getByRole('button')).toContainText('Promoting…');
    expect(await isUncovered(first.locator('td').nth(1)), 'Joined').toBe(true);
    expect(await isUncovered(first.getByRole('rowheader'))).toBe(true);
    held.release();
    await expect(
      waitlistOf(page).getByRole('status').filter({ hasText: 'has a place' }),
    ).toBeFocused();
  });

  for (const width of [1280, 320]) {
    test(`every pinned cell draws an edge in the border colour at ${width}px`, async ({
      page,
    }, testInfo) => {
      await openAt(page, width, [LIMIT_ROW]);
      const pinned = regionOf(page).locator(`thead th:last-child, ${ENTRY_ROWS} td:last-child`);
      await expect(pinned).toHaveCount(2);
      for (const cell of await pinned.all()) expect(await pinnedEdge(cell)).toEqual(PINNED_EDGE);
      const entry = await waitlistEntryExtent(bodyRows(page).first());
      expect(
        Math.abs(entry.promote.top - entry.top),
        'the edge starts at the entry',
      ).toBeLessThanOrEqual(0.5);
      expect(
        Math.abs(entry.promote.height - entry.height),
        'the edge spans both rows of the entry',
      ).toBeLessThanOrEqual(0.5);
      if (width === 1280) await screenshot(page, testInfo, 'camp-waitlist-limit-1280');
    });
  }

  test('each row has one row header, and Promote keeps its name, its text, and its touch target', async ({
    page,
  }) => {
    await openAt(page, 1280, [LIMIT_ROW, MAX_ROW]);
    for (const row of await bodyRows(page).all()) {
      await expect(row.getByRole('rowheader')).toHaveCount(1);
    }
    const promote = regionOf(page).getByRole('button', { name: `Promote ${LIMIT_MINOR_NAME}` });
    await expect(promote.getByText('Promote', { exact: true })).toBeVisible();
    if (await isCoarsePointer(page)) {
      expect((await promote.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expectAccessible(page);
  });

  for (const width of [320, 640, 1280]) {
    test(`a screen reader finds one row header per row, the name, and one name column header at ${width}px`, async ({
      page,
    }) => {
      await openAt(page, width, [LIMIT_ROW, MAYA_ROW]);
      await expect(regionOf(page).getByRole('columnheader')).toHaveText([
        'Position',
        ...(width < 640 ? ['Name', 'Joined'] : ['Joined', 'Name']),
        'Promote',
      ]);
      const rows = bodyRows(page);
      await expect(rows).toHaveCount(2);
      for (const [index, name] of [LIMIT_MINOR_NAME, 'Maya R.'].entries()) {
        const row = rows.nth(index);
        await expect(row.getByRole('rowheader')).toHaveCount(1);
        await expect(row.getByRole('rowheader')).toContainText(name);
        await expect(row.getByRole('cell')).toHaveCount(3);
      }
    });
  }

  for (const width of [320, 360]) {
    test(`the phone order is unchanged and the first name uncovered at ${width}px`, async ({
      page,
    }) => {
      await openAt(page, width, [MAYA_ROW, LIMIT_ROW]);
      await expect(headersOf(page)).toHaveText(['Position', 'Name', 'Joined', 'Promote']);
      expect(await isUncovered(bodyRows(page).first().getByRole('rowheader'))).toBe(true);
    });
  }

  const shownGuardianLine = (entryRow: Locator) =>
    detailRowAfter(entryRow).locator('[data-slot="waitlist-guardian"]');

  for (const width of [1280, 640]) {
    test(`with a place free, a demo-width guardian line shows uncovered under its entry at ${width}px`, async ({
      page,
    }, testInfo) => {
      const { guardians } = await openAt(page, width, [DEMO_ROW]);
      expect(guardians[0].name).toBe(DEMO_GUARDIAN_NAME);
      expect(guardians[0].email).toHaveLength(DEMO_EMAIL_LENGTH);
      const line = shownGuardianLine(bodyRows(page).first());
      await expect(line).toHaveText(`Guardian: ${DEMO_GUARDIAN_NAME}, ${guardians[0].email}`);
      expect(await waitlistLineWidth(line)).toBeGreaterThanOrEqual(340);
      expect(await isUncovered(line)).toBe(true);
      if (width === 1280) {
        expect(await scrollsInsideItsRegion(regionOf(page))).toBe(false);
        await screenshot(page, testInfo, 'camp-waitlist-demo-width-1280');
      }
    });
  }

  for (const entry of [DEMO_ROW, LIMIT_ROW]) {
    test(`the guardian line of ${entry === DEMO_ROW ? 'a demo-width' : 'the limit'} entry stays uncovered at 1280px while Promote reads Promoting…, and the result takes focus after`, async ({
      page,
    }) => {
      const held = await holdMutations(page);
      await openAt(page, 1280, [entry, MAYA_ROW]);
      const first = bodyRows(page).first();
      expect(await isUncovered(shownGuardianLine(first))).toBe(true);
      held.hold();
      await first.getByRole('button', { name: `Promote ${entry.name}` }).click();
      await expect(first.getByRole('button')).toContainText('Promoting…');
      expect(await isUncovered(shownGuardianLine(first))).toBe(true);
      held.release();
      await expect(
        waitlistOf(page).getByRole('status').filter({ hasText: 'has a place' }),
      ).toBeFocused();
    });
  }

  for (const width of [1280, 320]) {
    test(`with a place free, the entry with Promote is as tall as its Promote cell, and a minor's entry below as tall as an adult's, at ${width}px`, async ({
      page,
    }) => {
      await openAt(page, width, [DEMO_ROW, ADULT_ROW, DEMO_ROW_2]);
      const rows = bodyRows(page);
      await expect(detailRowAfter(rows.nth(0))).toHaveCount(1);
      await expect(detailRowAfter(rows.nth(1))).toHaveCount(0);
      await expect(detailRowAfter(rows.nth(2))).toHaveCount(1);
      const [first, adult, minor] = [
        await waitlistEntryExtent(rows.nth(0)),
        await waitlistEntryExtent(rows.nth(1)),
        await waitlistEntryExtent(rows.nth(2)),
      ];
      expect(Math.abs(first.height - first.promote.height)).toBeLessThanOrEqual(0.5);
      expect(
        Math.abs(minor.height - adult.height),
        `${minor.height} and ${adult.height}`,
      ).toBeLessThanOrEqual(0.5);
    });
  }

  test('a screen reader finds one row per entry, its row header with the name and the guardian line, and Promote as before, at 1280px', async ({
    page,
  }) => {
    const { guardians } = await openAt(page, 1280, [DEMO_ROW, ADULT_ROW, DEMO_ROW_2]);
    const rows = regionOf(page).locator('tbody').getByRole('row');
    await expect(rows).toHaveCount(3);
    for (const row of await rows.all()) await expect(row.getByRole('rowheader')).toHaveCount(1);
    await expect(rows.nth(0).getByRole('rowheader')).toHaveAccessibleName(
      `Maya R. Guardian: ${DEMO_GUARDIAN_NAME}, ${guardians[0].email}`,
    );
    await expect(rows.nth(1).getByRole('rowheader')).toHaveAccessibleName(guardians[1].name);
    await expect(rows.nth(2).getByRole('rowheader')).toHaveAccessibleName(
      `Sam R. Guardian: ${DEMO_GUARDIAN_NAME}, ${guardians[2].email}`,
    );
    const promote = rows.nth(0).getByRole('button');
    await expect(promote).toHaveAccessibleName('Promote Maya R.');
    await expect(promote.getByText('Promote', { exact: true })).toBeVisible();
    const adultShape = await ariaTableShape(rows.nth(1));
    expect(adultShape).toEqual(['- row', '  - cell', '  - cell', '  - rowheader', '  - cell']);
    expect(await ariaTableShape(rows.nth(0))).toEqual([...adultShape, '    - button']);
    expect(await ariaTableShape(rows.nth(2))).toEqual(adultShape);
    await expectAccessible(page);
  });

  for (const width of [320, 360]) {
    test(`on a phone the guardian line stays in the name cell, and each Promote cell lines up with its entry, at ${width}px`, async ({
      page,
    }) => {
      await openAt(page, width, [DEMO_ROW, ADULT_ROW]);
      const rows = bodyRows(page);
      const detail = detailRowAfter(rows.first());
      await expect(detail).toHaveCount(1);
      expect(
        await detail.evaluate((row) => ({
          height: row.getBoundingClientRect().height,
          cell: getComputedStyle(row.querySelector('td')!).display,
        })),
      ).toEqual({ height: 0, cell: 'none' });
      await expect(
        rows.first().getByRole('rowheader').locator('[data-slot="waitlist-guardian"]'),
      ).toBeVisible();
      const entries = [
        await waitlistEntryExtent(rows.nth(0)),
        await waitlistEntryExtent(rows.nth(1)),
      ];
      for (const entry of entries) {
        expect(Math.abs(entry.promote.top - entry.top)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(entry.promote.height - entry.rowHeight)).toBeLessThanOrEqual(0.5);
      }
      expect(entries[0].button!.top).toBeGreaterThanOrEqual(entries[0].top - 0.5);
      expect(entries[0].button!.bottom).toBeLessThanOrEqual(
        entries[0].top + entries[0].rowHeight + 0.5,
      );
      expect(entries[1].button).toBeNull();
      expect(entries[1].promote.x).toBe(entries[0].promote.x);
    });
  }

  test('with no place free, the guardian line stays in the name cell and no detail row is drawn, at 1280px', async ({
    page,
  }) => {
    const { guardians } = await openAt(page, 1280, [DEMO_ROW, ADULT_ROW], 1);
    await expect(waitlistOf(page).getByRole('button')).toHaveCount(0);
    await expect(regionOf(page).locator('[data-slot="detail-row"]')).toHaveCount(0);
    await expect(
      bodyRows(page).first().getByRole('rowheader').locator('[data-slot="waitlist-guardian"]'),
    ).toHaveText(`Guardian: ${DEMO_GUARDIAN_NAME}, ${guardians[0].email}`);
    await expect(
      bodyRows(page).first().getByRole('rowheader').locator('[data-slot="waitlist-guardian"]'),
    ).toBeVisible();
  });

  for (const [width, order] of [
    [1280, ['Position', 'Joined', 'Name']],
    [320, ['Position', 'Name', 'Joined']],
  ] as const) {
    test(`the skeleton lists its columns in the order of the loaded table at ${width}px`, async ({
      page,
    }) => {
      const admin = await waitlistWith(page, [LIMIT_ROW]);
      const held = await holdQueries(page, ['campWaitlist:listForSession']);
      await page.setViewportSize({ width, height: 800 });
      await page.goto(admin.camp);
      await expect.poll(() => held.isHolding()).toBe(true);
      await expect(waitlistOf(page).locator('thead th').filter({ visible: true })).toHaveText([
        ...order,
        '',
      ]);
      held.release();
      await expect(regionOf(page)).toBeVisible();
      await expect(headersOf(page)).toHaveText([...order, 'Promote']);
    });
  }
});
