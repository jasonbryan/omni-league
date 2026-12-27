import type { Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible, tabKey } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { convexRun } from './support/convex';
import { expect, test } from './support/fixtures';
import { finishSignUp, otherUser, signUp } from './support/session';
import { screenshot } from './support/screenshot';
import { dateFromToday, seedSeasons, seedTenant, type Tenant } from './support/tenant';
import { newUser, seedUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const OPEN = 'summer-open';
const OTHER_OPEN = 'fall-open';
const CLOSED = 'closed-season';
const DRAFT = 'draft-season';

async function seed(): Promise<Tenant> {
  const tenant = await seedTenant({
    name: 'E2E Teams',
    locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [
      {
        name: LEAGUE,
        sport: 'beachVolleyball',
        locations: ['Alpha Beach'],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
    ],
  });
  await seedSeasons(tenant, LEAGUE_SLUG, [
    {
      name: 'Summer Open',
      slug: OPEN,
      startDate: dateFromToday(40),
      endDate: dateFromToday(100),
      registrationDeadline: dateFromToday(20),
    },
    {
      name: 'Fall Open',
      slug: OTHER_OPEN,
      startDate: dateFromToday(140),
      endDate: dateFromToday(200),
      registrationDeadline: dateFromToday(120),
    },
    {
      name: 'Closed Season',
      slug: CLOSED,
      startDate: dateFromToday(10),
      endDate: dateFromToday(70),
      registrationDeadline: dateFromToday(-5),
    },
    {
      name: 'Draft Season',
      slug: DRAFT,
      startDate: dateFromToday(40),
      endDate: dateFromToday(100),
      registrationDeadline: dateFromToday(20),
      status: 'draft',
    },
  ]);
  return tenant;
}

const registerPath = (tenant: Tenant, season: string, league = LEAGUE_SLUG) =>
  `/app/register/${tenant.slug}/${league}/${season}/team`;

async function seedTeam(tenant: Tenant, season: string, name: string, captain: TestUser) {
  return (await convexRun('testing:seedTeam', {
    organizationSlug: tenant.slug,
    leagueSlug: LEAGUE_SLUG,
    seasonSlug: season,
    name,
    captainEmail: captain.email,
  })) as { teamId: string };
}

const teamName = (page: Page) => page.locator('#team-name');
const registerButton = (page: Page) => page.getByRole('button', { name: 'Register team' });

test.describe('register a team', () => {
  test('signed out: Register a team on the season page, sign up, submit, and land on the team page', async ({
    page,
  }, testInfo) => {
    const tenant = await seed();
    const path = registerPath(tenant, OPEN);
    await page.goto(`${tenant.path}/leagues/${LEAGUE_SLUG}/seasons/${OPEN}`);
    await screenshot(page, testInfo, '129-season-open');
    await page.locator('#registration').getByRole('link', { name: 'Register a team' }).click();
    await expect(page).toHaveURL(/\/sign-in\?/);
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe(path);

    await page.getByRole('main').getByRole('link', { name: 'Create an account' }).click();
    const user = newUser('Captain');
    await page.locator('#name').fill(user.name);
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill(user.password);
    await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
    await page.getByRole('button', { name: /Create account/ }).click();
    await finishSignUp(page, user);
    await expect(page).toHaveURL(`${baseURL}${path}`, { timeout: 20_000 });

    await expect(
      page.getByRole('heading', { level: 1, name: `${LEAGUE}, Summer Open` }),
    ).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '129-register-form');

    await registerButton(page).click();
    await expect(page.locator('#team-name-error')).toHaveText('Enter a team name.');
    await expect(teamName(page)).toBeFocused();
    await screenshot(page, testInfo, '129-register-empty');

    await teamName(page).fill('Sand Sharks');
    await registerButton(page).click();
    await expect(page).toHaveURL(new RegExp(`^${baseURL}/app/teams/[^/]+$`), { timeout: 20_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Sand Sharks' })).toBeVisible();
    const main = page.locator('main');
    await expect(main.getByTestId('roster-count')).toHaveText('1 of 4 players');
    await expect(main.getByTestId('roster-note')).toContainText('3 more needed');
    const roster = main.locator('section[aria-labelledby="roster-heading"] ul > li');
    await expect(roster).toHaveCount(1);
    await expect(roster).toContainText(user.name);
    await expect(roster).toContainText('Captain');
    await expect(main.getByRole('status').filter({ hasText: 'is registered for' })).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, '129-team-registered');
  });
});

test.describe('team page', () => {
  test('another user gets the no-access view', async ({ page }, testInfo) => {
    const tenant = await seed();
    const captain = newUser('Owner');
    const captainPage = await otherUser(page.context().browser()!, captain);
    await captainPage.context().close();
    const { teamId } = await seedTeam(tenant, OPEN, 'Private Team', captain);

    await signUp(page, newUser('Stranger'));
    await page.goto(`/app/teams/${teamId}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'You can’t open this team page' }),
    ).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '129-team-no-access');
  });
});

const rosterRows = (page: Page) => page.locator('section[aria-labelledby="roster-heading"] li');
const removeFor = (page: Page, name: string, team: string) =>
  page.getByRole('button', { name: `Remove ${name} from ${team}` });
const removeDialog = (page: Page) => page.getByRole('alertdialog');
const rosterStatus = (page: Page) =>
  page.locator('section[aria-labelledby="roster-heading"] [role="status"]');

/** The viewer is the captain unless `organizer` is set; `firstPlayerPage` is a signed-in page for the first player, whose context the caller closes. */
async function rosterOfThree(
  page: Page,
  {
    organizer = false,
    firstPlayerSignedIn = false,
    beforeOpen,
  }: { organizer?: boolean; firstPlayerSignedIn?: boolean; beforeOpen?: () => Promise<void> } = {},
) {
  const tenant = await seed();
  const captain = newUser('Captain');
  const viewer = organizer ? newUser('Organizer') : captain;
  await signUp(page, viewer);
  if (organizer) await seedUser(captain);
  const marcus = newUser('Marcus');
  const firstPlayerPage = firstPlayerSignedIn
    ? await otherUser(page.context().browser()!, marcus)
    : (await seedUser(marcus), null);
  const players = [marcus, await seedUser(newUser('Elena'))];
  const { teamId } = await seedTeam(tenant, OPEN, 'Sand Sharks', captain);
  for (const player of players) {
    await convexRun('testing:addToTeam', { teamId, email: player.email });
  }
  if (organizer) {
    await convexRun('testing:addLeagueOrganizer', {
      organizationSlug: tenant.slug,
      email: viewer.email,
      leagueSlugs: [LEAGUE_SLUG],
    });
  }
  await beforeOpen?.();
  await page.goto(`/app/teams/${teamId}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Sand Sharks' })).toBeVisible();
  await expect(rosterRows(page)).toHaveCount(3);
  return { teamId, captain, players, firstPlayerPage };
}

test.describe('team page: removing a player', () => {
  test('the captain removes a player after confirming: the row leaves, the count falls by 1, and the status takes focus; the player loses the page', async ({
    page,
  }, testInfo) => {
    const { teamId, captain, players, firstPlayerPage } = await rosterOfThree(page, {
      firstPlayerSignedIn: true,
    });
    const marcusPage = firstPlayerPage!;
    const [marcus] = players;
    await expect(page.getByTestId('roster-count')).toHaveText('3 of 4 players');
    await expect(
      rosterRows(page).filter({ hasText: captain.name }).getByRole('button'),
    ).toHaveCount(0);
    await expect(removeFor(page, marcus.name, 'Sand Sharks')).toHaveAttribute(
      'aria-haspopup',
      'dialog',
    );
    await screenshot(page, testInfo, '137-remove-captain-row');
    await expectAccessible(page);

    await removeFor(page, marcus.name, 'Sand Sharks').click();
    const dialog = removeDialog(page);
    await expect(
      dialog.getByRole('heading', { name: `Remove ${marcus.name} from Sand Sharks?` }),
    ).toBeVisible();
    await expect(dialog).toContainText(
      'They’ll lose access to the team page. You can invite them again later.',
    );
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    // The modal holds focus, so the page-wide Tab walk (which expects to leave the page) does not
    // apply: axe, and a Tab that cycles inside the dialog.
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
    await page.keyboard.press(tabKey(page));
    await expect(dialog.getByRole('button', { name: 'Remove player' })).toBeFocused();
    await page.keyboard.press(`Shift+${tabKey(page)}`);
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await screenshot(page, testInfo, '137-remove-confirm');

    await dialog.getByRole('button', { name: 'Remove player' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(rosterStatus(page)).toContainText(`${marcus.name} was removed from Sand Sharks.`);
    await expect(rosterStatus(page)).toContainText(
      'They can no longer open this page. You can invite them again.',
    );
    await expect(rosterStatus(page)).toBeFocused();
    await expect(rosterRows(page)).toHaveCount(2);
    await expect(rosterRows(page).filter({ hasText: marcus.name })).toHaveCount(0);
    await expect(page.getByTestId('roster-count')).toHaveText('2 of 4 players');
    await expect(page.getByTestId('roster-note')).toHaveText(
      '2 more needed to reach the minimum of 4 players.',
    );
    await screenshot(page, testInfo, '137-remove-removed');
    await expectAccessible(page);

    try {
      await marcusPage.goto(`/app/teams/${teamId}`);
      await expect(
        marcusPage.getByRole('heading', { level: 1, name: 'You can’t open this team page' }),
      ).toBeVisible();
    } finally {
      await marcusPage.context().close();
    }
  });
});
