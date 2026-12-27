import type { Page } from '@playwright/test';
import { formatCalendarDate } from '../convex/lib/seasonInput';
import { expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { homeHeading } from './support/home';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedSeasons, seedTenant, type Tenant } from './support/tenant';
import { newUser, seedUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const SUNDAY = 'Sunday Reverse Coed 4s';
const THURSDAY = 'Thursday Night Coed 2s';
const slugOf = (name: string) => name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-');

const SUMMER = {
  name: 'Summer 2099',
  slug: 'summer-2099',
  startDate: '2099-06-06',
  endDate: '2099-08-29',
  registrationDeadline: dateFromToday(10),
  playersPerSide: 4,
};
const THURSDAY_SUMMER = {
  name: 'Summer 2099',
  slug: 'summer-2099',
  startDate: '2099-06-03',
  endDate: '2099-08-26',
  registrationDeadline: dateFromToday(20),
  playersPerSide: 2,
};

const tasha = (): TestUser => ({ ...newUser('Tasha'), name: 'Tasha Greene' });

const main = (page: Page) => page.getByRole('main');
const nextStep = (page: Page) => page.getByRole('region', { name: 'Next step' });
const teams = (page: Page) => page.getByRole('region', { name: 'Your teams' });
const cardOf = (page: Page, team: string) =>
  teams(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { level: 3, name: team }) });

// The sidebar is in the closed menu on a phone, so its links are read hidden.

async function gulfCoast(): Promise<Tenant> {
  const tenant = await seedTenant({
    name: 'Gulf Coast Sport & Social',
    locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [SUNDAY, THURSDAY].map((name) => ({
      name,
      sport: 'beachVolleyball' as const,
      locations: ['Alpha Beach'],
    })),
  });
  await Promise.all([
    seedSeasons(tenant, slugOf(SUNDAY), [SUMMER]),
    seedSeasons(tenant, slugOf(THURSDAY), [THURSDAY_SUMMER]),
  ]);
  return tenant;
}

async function seedTeam(
  tenant: Tenant,
  league: string,
  name: string,
  captain: TestUser,
): Promise<string> {
  const { teamId } = (await convexRun('testing:seedTeam', {
    organizationSlug: tenant.slug,
    leagueSlug: slugOf(league),
    seasonSlug: SUMMER.slug,
    name,
    captainEmail: captain.email,
  })) as { teamId: string };
  return teamId;
}

const addToTeam = (teamId: string, user: TestUser) =>
  convexRun('testing:addToTeam', { teamId, email: user.email });

async function seedTashasTeams(user: TestUser) {
  const tenant = await gulfCoast();
  const [captain, ...mates] = await Promise.all(
    ['Captain', 'Mate', 'Mate'].map((label) => seedUser(newUser(label))),
  );
  const sharks = await seedTeam(tenant, SUNDAY, 'Sand Sharks', user);
  const aces = await seedTeam(tenant, THURSDAY, 'Pair of Aces', captain);
  // Each add patches the team's `rosterCount`, so the two mates join one after the other.
  const sharkMates = (async () => {
    for (const mate of mates) await addToTeam(sharks, mate);
  })();
  await Promise.all([sharkMates, addToTeam(aces, user)]);
  return { tenant, sharks, aces };
}

async function openHome(page: Page, greeting: string) {
  await page.goto('/app');
  await expect(homeHeading(page)).toHaveText(greeting);
  await expect(
    main(page).getByRole('status').filter({ hasText: 'Loading your teams and registrations.' }),
  ).toHaveCount(0);
}

test.describe('/app: a user with teams', () => {
  test('greets the user, names the next step, and shows a card for each team', async ({
    page,
  }, testInfo) => {
    const user = tasha();
    await signUp(page, user);
    const { sharks, aces } = await seedTashasTeams(user);
    await openHome(page, 'Hi, Tasha');

    await expect(page).toHaveTitle('Home | Omni League');
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Hi, Tasha');
    await expect(main(page)).toContainText('Your teams and registrations.');

    await expect(nextStep(page).getByRole('heading', { level: 2 })).toHaveText('Next step');
    await expect(nextStep(page)).toContainText('Sand Sharks needs 1 more player');
    await expect(nextStep(page)).toContainText(
      `${SUNDAY} needs 4 players per team by ${formatCalendarDate(SUMMER.registrationDeadline)}.`,
    );
    await expect(nextStep(page).getByRole('link')).toHaveAccessibleName(
      'Invite players to Sand Sharks',
    );
    await expect(nextStep(page).getByRole('link')).toHaveAttribute(
      'href',
      `/app/teams/${sharks}#invite`,
    );

    await expect(teams(page).getByRole('heading', { level: 2 })).toHaveText('Your teams');
    await expect(teams(page).getByRole('heading', { level: 3 })).toHaveText([
      'Sand Sharks',
      'Pair of Aces',
    ]);
    const sharksCard = cardOf(page, 'Sand Sharks');
    await expect(sharksCard).toContainText(`${SUNDAY} · ${SUMMER.name}`);
    await expect(sharksCard.locator('[data-slot="badge"]')).toHaveText('Captain');
    await expect(sharksCard).toContainText('Jun 6 – Aug 29');
    await expect(sharksCard).toContainText('3 of 4 needed');
    await expect(sharksCard.getByRole('link')).toHaveAttribute('href', `/app/teams/${sharks}`);
    const acesCard = cardOf(page, 'Pair of Aces');
    await expect(acesCard).toContainText(`${THURSDAY} · ${THURSDAY_SUMMER.name}`);
    await expect(acesCard.locator('[data-slot="badge"]')).toHaveText('Player');
    await expect(acesCard).toContainText('Jun 3 – Aug 26');
    await expect(acesCard).toContainText('2 of 2 needed');
    await expect(acesCard.getByRole('link')).toHaveAttribute('href', `/app/teams/${aces}`);

    await expect(main(page).getByText('Run a league?')).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Create an organization' })).toHaveAttribute(
      'href',
      '/app/organizations/new',
    );

    await screenshot(page, testInfo, '300-home-populated');
    await expectAccessible(page);
  });
});

test.describe('/app: keyboard, touch, and live changes', () => {
  test('a player joining the team while the home is open clears the next step and completes the roster', async ({
    page,
  }) => {
    const user = tasha();
    await signUp(page, user);
    const { sharks } = await seedTashasTeams(user);
    await openHome(page, 'Hi, Tasha');
    await expect(nextStep(page)).toContainText('Sand Sharks needs 1 more player');

    await addToTeam(sharks, await seedUser(newUser('Fourth')));
    await expect(nextStep(page)).toHaveCount(0);
    await expect(cardOf(page, 'Sand Sharks')).toContainText('4 of 4 needed');
  });
});
