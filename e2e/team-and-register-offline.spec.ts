import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { axeScan, checkReflow, describeViolations } from './support/a11y';
import { seedPublishedCamp } from './support/camp';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { holdSubscriptions } from './support/hold-queries';
import { refuseSocket } from './support/refuse-socket';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedSeasons, seedTenant, type Tenant } from './support/tenant';
import { seedTournament } from './support/tournament';
import { seedPublishedTraining } from './support/training';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const NOT_SAVED_HEADING = "This page isn't saved on this device";
const NOT_SAVED_TITLE = 'Not saved on this device';
const SIGNED_IN_BODY =
  "Pages from your account are never kept on this device, so this one needs a connection. It will appear as soon as you're connected, or you can try again.";
const SIGNED_OUT_BODY =
  "Registration needs a connection, so this page isn't kept on this device. It will appear as soon as you're connected, or you can try again.";
const PLACE = 'North Beach Sand Courts';
const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const SEASON_SLUG = 'summer-open';
const REGISTER_PAGES = [
  'the season team registration page',
  'the free-agent registration page',
  'the tournament registration page',
  'the camp registration page',
  'the training registration page',
] as const;
// The Home sidebar subscribes at load, before the team answers, and a season team mounts no Report score panel.
const HELD_TEAM_QUERIES = ['teamInvites:listPending', 'teams:listForSeasonMember'];
const PENDING_LINE = "The pending invites show when you're connected.";
const SEASON_TEAMS_LINE = "The teams in this season show when you're connected.";
const SOCKET_WAIT_MS = 5_000;
const RECONNECT_MS = 10_000;

interface Target {
  name: string;
  path: string;
  loadedTitle: string;
}

interface Seeded {
  tenant: Tenant;
  team: (captainEmail: string, pendingInviteEmail?: string) => Promise<Target>;
  registers: Target[];
}

async function seed(): Promise<Seeded> {
  const token = randomBytes(3).toString('hex');
  const tenant = await seedTenant({
    name: 'E2E Team And Register Offline',
    locations: [{ name: PLACE, address: '3500 Sandcourt Ln, Corpus Christi, TX 78402' }],
    leagues: [
      {
        name: LEAGUE,
        sport: 'beachVolleyball',
        locations: [PLACE],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
    ],
  });
  await seedSeasons(tenant, LEAGUE_SLUG, [
    {
      name: 'Summer Open',
      slug: SEASON_SLUG,
      startDate: dateFromToday(40),
      endDate: dateFromToday(100),
      registrationDeadline: dateFromToday(20),
    },
  ]);
  const tournamentPath = await seedTournament(tenant, {
    name: 'Gulf Coast Beach Open',
    slug: 'gulf-coast-beach-open',
    locations: [PLACE],
    division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
    startDate: dateFromToday(30),
    endDate: dateFromToday(31),
    registrationDeadline: dateFromToday(20),
  });
  const campPath = await seedPublishedCamp(tenant, {
    name: 'Adult Beach Skills Camp',
    slug: 'adult-beach-skills-camp',
    locations: [PLACE],
    minimumAge: 18,
    maximumAge: 99,
    sessions: [
      {
        name: 'Week 1',
        startDate: dateFromToday(30),
        endDate: dateFromToday(34),
        dailyStartTime: '09:00',
        dailyEndTime: '12:00',
        places: 12,
        registrationDeadline: dateFromToday(23),
      },
    ],
  });
  const firstClass = dateFromToday(14);
  const trainingPath = await seedPublishedTraining(tenant, {
    name: `Tuesday Serving Clinic ${token}`,
    slug: `tuesday-serving-clinic-${token}`,
    locations: [PLACE],
    coachName: 'Dana Ruiz',
    classes: {
      weekday: new Date(`${firstClass}T00:00:00Z`).getUTCDay(),
      startTime: '18:00',
      endTime: '19:00',
      firstDate: firstClass,
      weeks: 3,
      placesPerClass: 12,
      registrationDeadline: dateFromToday(12),
    },
  });
  const camp = (await convexRun('camps:getPublicPage', {
    orgSlug: tenant.slug,
    campSlug: 'adult-beach-skills-camp',
  })) as { sessions: { name: string; sessionId: string }[] };
  const sessionId = camp.sessions[0].sessionId;

  const season = `/app/register/${tenant.slug}/${LEAGUE_SLUG}/${SEASON_SLUG}`;
  const registers: Target[] = [
    {
      name: REGISTER_PAGES[0],
      path: `${season}/team`,
      loadedTitle: 'Register a team',
    },
    {
      name: REGISTER_PAGES[1],
      path: `${season}/free-agent`,
      loadedTitle: 'Register as a free agent',
    },
    {
      name: REGISTER_PAGES[2],
      path: `/app${tournamentPath}/register`,
      loadedTitle: 'Register a team',
    },
    {
      name: REGISTER_PAGES[3],
      path: `/app${campPath}/register?session=${sessionId}`,
      loadedTitle: 'Register for Week 1',
    },
    {
      name: REGISTER_PAGES[4],
      path: `/app${trainingPath}/register`,
      loadedTitle: 'Register for a training series',
    },
  ];
  const team = async (captainEmail: string, pendingInviteEmail?: string): Promise<Target> => {
    const { teamId } = (await convexRun('testing:seedTeam', {
      organizationSlug: tenant.slug,
      leagueSlug: LEAGUE_SLUG,
      seasonSlug: SEASON_SLUG,
      name: 'Sand Crabs',
      captainEmail,
    })) as { teamId: string };
    if (pendingInviteEmail) {
      await convexRun('testing:addTeamInvite', {
        teamId,
        email: pendingInviteEmail,
        expiresAt: Date.now() + 14 * 24 * 60 * 60 * 1000,
      });
    }
    return {
      name: 'the team page',
      path: `/app/teams/${teamId}`,
      loadedTitle: 'Sand Crabs',
    };
  };
  return { tenant, team, registers };
}

const main = (page: Page) => page.getByRole('main');

async function reconnectLogged(consoleGuard: { logMessages: readonly string[] }) {
  await expect
    .poll(() =>
      consoleGuard.logMessages.some((message) => message.startsWith('Attempting reconnect')),
    )
    .toBe(true);
}

async function expectNotSavedView(page: Page, body: string, retryHref: string) {
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(NOT_SAVED_HEADING);
  await expect(main(page).locator('p').first()).toHaveText(body);
  await expect(main(page).getByRole('link', { name: 'Try again' })).toHaveAttribute(
    'href',
    retryHref,
  );
  await expect(main(page).getByRole('status')).toHaveCount(0);
  await expect(main(page).locator('[data-slot="skeleton"]')).toHaveCount(0);
  await expect(page).toHaveTitle(`${NOT_SAVED_TITLE} | Omni League`);
  await expect(page.locator('header p')).toHaveText(NOT_SAVED_TITLE);
}

async function expectAxe(page: Page, label: string) {
  const results = await axeScan(page);
  expect(describeViolations(results.violations), `axe violations: ${label}`).toEqual([]);
}

async function expectNoHorizontalScroll(page: Page) {
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 640 });
  expect((await checkReflow(page)).passed, 'no horizontal scroll at 320px').toBe(true);
  await page.setViewportSize(viewport);
}

test.describe('the team and register pages offline', () => {
  test('the team page shows the not-saved view with the signed-in body, then the team when the socket returns', async ({
    page,
    consoleGuard,
  }, testInfo) => {
    const { team } = await seed();
    const captain = newUser('Captain');
    await signUp(page, captain);
    const target = await team(captain.email);
    const socket = await refuseSocket(page);
    await page.goto(target.path);
    await reconnectLogged(consoleGuard);
    await expect(main(page).getByRole('status')).toHaveText('Loading the team.');
    await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);

    await page.clock.fastForward(SOCKET_WAIT_MS);
    await expectNotSavedView(page, SIGNED_IN_BODY, target.path);
    await expectAxe(page, 'the team page offline');
    await screenshot(page, testInfo, 'team-offline-not-saved');
    await expectNoHorizontalScroll(page);

    socket.refuse = false;
    await page.clock.fastForward(RECONNECT_MS);
    await expect(main(page).getByRole('heading', { level: 1, name: 'Sand Crabs' })).toBeVisible();
    await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);
    await expect(page).toHaveTitle('Sand Crabs | Omni League');
    await expect(page.locator('header p')).toHaveText('Sand Crabs');
  });

  test('a captain whose pending invites and season teams have not answered sees both lines offline, then the lists when the connection returns', async ({
    page,
    context,
  }, testInfo) => {
    const { team } = await seed();
    const captain = newUser('Captain');
    await signUp(page, captain);
    const target = await team(captain.email);
    const held = await holdSubscriptions(page, HELD_TEAM_QUERIES);
    await page.goto(target.path);
    const pending = main(page).locator('section[aria-labelledby="pending-heading"]');
    const teams = main(page).locator('section[aria-labelledby="season-teams-heading"]');
    await expect(main(page).getByRole('heading', { level: 2, name: 'Roster' })).toBeVisible();
    await expect.poll(() => held.isHolding()).toBe(true);
    await expect(pending.getByRole('status')).toHaveText('Loading the pending invites.');
    await expect(teams.getByRole('status')).toHaveText('Loading the season’s teams.');

    await context.setOffline(true);
    await expect(pending.getByRole('heading', { name: 'Pending invites' })).toBeVisible();
    await expect(pending.locator('[data-slot="offline-line"]')).toHaveText(PENDING_LINE);
    await expect(teams.getByRole('heading', { name: 'Teams in this season' })).toBeVisible();
    await expect(teams.locator('[data-slot="offline-line"]')).toHaveText(SEASON_TEAMS_LINE);
    await expect(pending.getByRole('status')).toHaveCount(0);
    await expect(teams.getByRole('status')).toHaveCount(0);
    await expect(main(page).locator('[data-slot="skeleton"]')).toHaveCount(0);
    await expect(main(page).getByRole('heading', { level: 1, name: 'Sand Crabs' })).toBeVisible();
    await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);
    await expectAxe(page, 'the team page with both lines');
    await screenshot(page, testInfo, 'team-sections-offline-lines');
    await expectNoHorizontalScroll(page);

    await context.setOffline(false);
    held.release();
    await expect(pending.getByText('No pending invites')).toBeVisible();
    await expect(teams.getByRole('link', { name: 'Sand Crabs' })).toBeVisible();
    await expect(main(page).locator('[data-slot="offline-line"]')).toHaveCount(0);
  });

  test('a captain who presses Revoke offline sees the offline alert with focus, and the invite stays', async ({
    page,
    context,
  }, testInfo) => {
    const { team } = await seed();
    const captain = newUser('Captain');
    await signUp(page, captain);
    const target = await team(captain.email, 'devon@example.com');
    await page.goto(target.path);
    const pending = main(page).locator('section[aria-labelledby="pending-heading"]');
    const revoke = pending.getByRole('button', { name: 'Revoke the invite to devon@example.com' });
    await expect(revoke).toBeVisible();

    await context.setOffline(true);
    await expect(revoke).toHaveAttribute('aria-disabled', 'true');
    await revoke.click({ force: true });
    const alert = pending.getByRole('alert');
    await expect(alert).toHaveText(
      "You're offline. Nothing was sent. The invite is unchanged. Try again when you're connected.",
    );
    await expect(alert).toBeFocused();
    await expect(pending.locator('#pending-list > li')).toHaveCount(1);
    await expectAxe(page, 'the team page after Revoke pressed offline');
    await screenshot(page, testInfo, '509-revoke-offline');
    await expectNoHorizontalScroll(page);

    await context.setOffline(false);
    await expect(revoke).not.toHaveAttribute('aria-disabled', 'true');
    await revoke.click();
    await expect(pending.getByRole('status')).toContainText('Invite to devon@example.com revoked.');
    await expect(pending.getByRole('alert')).toHaveCount(0);
    await expect(pending.getByText('No pending invites')).toBeVisible();
  });

  for (const [index, name] of REGISTER_PAGES.entries()) {
    test(`${name} shows the not-saved view with the signed-in body, then the page when the socket returns`, async ({
      page,
      consoleGuard,
    }, testInfo) => {
      const { registers } = await seed();
      const target = registers[index];
      await signUp(page, newUser('Player'));
      const socket = await refuseSocket(page);
      await page.goto(target.path);
      await reconnectLogged(consoleGuard);
      await expect(main(page).getByRole('status')).toContainText('Loading');
      await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);

      await page.clock.fastForward(SOCKET_WAIT_MS);
      await expectNotSavedView(page, SIGNED_IN_BODY, target.path);
      await expectAxe(page, `${target.name} offline`);
      if (index === REGISTER_PAGES.length - 1)
        await screenshot(page, testInfo, 'register-offline-not-saved');
      await expectNoHorizontalScroll(page);

      socket.refuse = false;
      await page.clock.fastForward(RECONNECT_MS);
      await expect(main(page).getByRole('heading', { name: NOT_SAVED_HEADING })).toHaveCount(0);
      await expect(page).toHaveTitle(new RegExp(`^${target.loadedTitle} \\| `));
      await expect(page.locator('header p')).toHaveText(target.loadedTitle);
    });
  }

  for (const [index, name] of REGISTER_PAGES.entries()) {
    test(`${name} opened with no stored session shows the signed-out body, then sends the visitor to sign in when the socket returns`, async ({
      page,
      consoleGuard,
    }) => {
      const { registers } = await seed();
      const target = registers[index];
      const socket = await refuseSocket(page);
      await page.goto(target.path);
      await reconnectLogged(consoleGuard);
      await page.clock.fastForward(SOCKET_WAIT_MS);
      await expectNotSavedView(page, SIGNED_OUT_BODY, target.path);
      await expect(page).not.toHaveURL(/\/sign-in/);
      await expectAxe(page, `${target.name} offline, signed out`);

      socket.refuse = false;
      await page.clock.fastForward(RECONNECT_MS);
      await expect(page).toHaveURL(new RegExp(`^${baseURL}/sign-in`));
    });
  }
});
