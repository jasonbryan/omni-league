import type { Locator, Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible } from './support/a11y';
import { chipLabel, chooseChip } from './support/chip';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { seedPoolPlay, seedPoolResult, seedPoolsStructure } from './support/pools';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant, type Sport, type Tenant } from './support/tenant';
import { seedTournament } from './support/tournament';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATION = { name: 'Pelican Shoals Sand Courts', address: '2150 Pelican Shoals Dr' };
const SLUG = 'fall-pool-play-open';
const TWELVE = [
  'Ace',
  'Bay',
  'Cove',
  'Dune',
  'Eddy',
  'Flow',
  'Gulf',
  'Haze',
  'Isle',
  'Jade',
  'Kite',
  'Lull',
];
const SIX = TWELVE.slice(0, 6);

interface Seeded {
  tenant: Tenant;
  managePath: string;
}

async function seedPoolsTenant({
  registration = 'closed',
  structure = 'pools',
  sport = 'beachVolleyball',
}: {
  registration?: 'open' | 'closed';
  structure?: 'bracket' | 'pools';
  sport?: Sport;
}): Promise<Tenant> {
  const tenant = await seedTenant({ name: 'E2E Pools', locations: [LOCATION] });
  await seedTournament(tenant, {
    name: 'Fall Pool Play Open',
    slug: SLUG,
    sport,
    locations: [LOCATION.name],
    startDate: dateFromToday(30),
    endDate: dateFromToday(31),
    registrationDeadline: dateFromToday(registration === 'open' ? 20 : -2),
    maximumTeams: 16,
  });
  if (structure === 'pools') await seedPoolsStructure(tenant, SLUG);
  return tenant;
}

const managePathOf = (tenant: Tenant) => `/app/organizations/${tenant.slug}/tournaments/${SLUG}`;

async function adminOf(
  page: Page,
  {
    teams,
    registration = 'closed',
    structure = 'pools',
    sport = 'beachVolleyball',
  }: {
    teams: readonly { name: string; players?: number }[];
    registration?: 'open' | 'closed';
    structure?: 'bracket' | 'pools';
    sport?: Sport;
  },
): Promise<Seeded> {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedPoolsTenant({ registration, structure, sport });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  if (teams.length > 0) {
    await convexRun('testing:seedTournamentRosters', {
      organizationSlug: tenant.slug,
      tournamentSlug: SLUG,
      teams,
    });
  }
  return { tenant, managePath: managePathOf(tenant) };
}

const full = (names: readonly string[]) => names.map((name) => ({ name }));

const panel = (page: Page) => page.locator('#pools');
const gamesIn = (page: Page, pool: string) =>
  panel(page).locator(`[data-pool="${pool}"] [data-slot="pool-game"]`);
const moveTo = (page: Page, team: string, pool: string) =>
  panel(page).getByRole('button', { name: `Move to Pool ${pool} ${team}` });
const poolStatus = (page: Page) => panel(page).locator('[data-slot="pool-status"]');
const splitButton = (page: Page) => panel(page).locator('#split-pools');
const createButton = (page: Page) => panel(page).locator('#create-pool-games');

async function split(page: Page, pools: number) {
  await chooseChip(chipLabel(panel(page), `${pools} pools`));
  await splitButton(page).click();
  await expect(
    panel(page).getByRole('status').filter({ hasText: 'Teams split into pools' }),
  ).toBeVisible();
}

test.describe('Tournaments: pools', () => {
  test('creates the pool games, 6 for each pool of 4, then recreates them after a confirmation that Cancel leaves alone', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(TWELVE.slice(0, 8)) });
    await page.goto(managePath);
    await expect(createButton(page)).toHaveCount(0);
    await expect(panel(page).locator('[data-slot="games-reason"]')).toHaveText(
      'Split the teams into pools first.',
    );
    await split(page, 2);
    await expect(createButton(page)).toHaveText('Create pool games');

    // macOS WebKit does not focus a button on a mouse press, so the press by keyboard lands the focus there.
    await createButton(page).press('Enter');
    await expect(
      panel(page).getByRole('status').filter({ hasText: 'Pool games created' }),
    ).toContainText('12 games in 2 pools.');
    await expect(createButton(page)).toHaveText('Recreate pool games');
    await expect(createButton(page)).toBeFocused();
    await expect(gamesIn(page, 'A')).toHaveCount(6);
    await expect(gamesIn(page, 'B')).toHaveCount(6);
    await expect(gamesIn(page, 'A').first().locator('[data-slot="game-label"]')).toHaveText(
      'Round 1: Ace v Haze',
    );
    await screenshot(page, testInfo, 'pools-games');
    await expectAccessible(page);

    await moveTo(page, 'Ace', 'B').click();
    await expect(poolStatus(page)).toHaveText('Ace moved to Pool B. Pool B has 5 teams.');
    await expect(panel(page).locator('[data-slot="stale-note"]')).toHaveText(
      'The pools changed after the games were created. Recreate the games to use the pools as they are.',
    );
    await expect(gamesIn(page, 'A')).toHaveCount(6);

    await createButton(page).click();
    const dialog = page.getByRole('alertdialog', { name: 'Recreate the pool games?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await screenshot(page, testInfo, 'pools-recreate-confirm');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(createButton(page)).toBeFocused();
    await expect(gamesIn(page, 'A')).toHaveCount(6);
    await expect(gamesIn(page, 'B')).toHaveCount(6);

    await createButton(page).click();
    await dialog.getByRole('button', { name: 'Recreate pool games' }).click();
    await expect(
      panel(page).getByRole('status').filter({ hasText: 'Pool games recreated' }),
    ).toBeVisible();
    await expect(gamesIn(page, 'A')).toHaveCount(3);
    await expect(gamesIn(page, 'B')).toHaveCount(10);
    await expect(panel(page).locator('[data-slot="stale-note"]')).toHaveCount(0);
    await expect(createButton(page)).toBeFocused();
  });

  // The page turns ready once the waitlist answers, and only then does AdminSidebar subscribe its four counts on the held socket.
});

const poolGame = (page: Page, label: string) =>
  panel(page)
    .locator('[data-game]')
    .filter({ has: page.locator('[data-slot="game-label"]', { hasText: label }) });
const enterButton = (game: Locator) => game.getByRole('button', { name: /^Enter result/ });
const correctButton = (game: Locator) => game.getByRole('button', { name: /^Correct result/ });
const clearButton = (game: Locator) => game.getByRole('button', { name: /^Clear result/ });
const saveButton = (game: Locator) =>
  game.getByRole('button', { name: /^Save (result|correction)/ });

const savedStatus = (game: Locator, title: string) =>
  game.getByRole('status').filter({ hasText: title });
const scoreInput = (game: Locator, box: string) => game.locator(`input[id$="-${box}"]`);
const gameResult = (game: Locator) => game.locator('[data-slot="game-result"]');

/** Six teams in 2 pools: Pool A is Ace, Dune, and Eddy, who play Dune v Eddy, then Ace v Eddy, then Ace v Dune. */
const ROUND_ONE_OF_A = 'Round 1: Dune v Eddy';

test.describe('Tournaments: pool results', () => {
  test('enters a result for a pool game: the game shows it, the pools lock, and a reload keeps it', async ({
    page,
  }, testInfo) => {
    const { tenant, managePath } = await adminOf(page, { teams: full(SIX) });
    await seedPoolPlay(tenant, SLUG, 2);
    await page.goto(managePath);
    const game = poolGame(page, ROUND_ONE_OF_A);
    await expect(game.locator('[data-slot="game-label"]')).toHaveText(ROUND_ONE_OF_A);
    await enterButton(game).click();
    await scoreInput(game, 'a1').fill('21');
    await scoreInput(game, 'b1').fill('15');
    await screenshot(page, testInfo, 'pool-result-form');
    await expectAccessible(page);

    await saveButton(game).click();
    await expect(savedStatus(game, 'Result saved')).toContainText('Dune won.');
    await expect(gameResult(game)).toHaveText('Dune 21–15 Eddy. Dune won.');
    await expect(panel(page).locator('[data-slot="split-reason"]')).toHaveText(
      'A pool result is entered, so the pools cannot change.',
    );
    await expect(moveTo(page, 'Ace', 'B')).toHaveCount(0);
    await screenshot(page, testInfo, 'pool-result-saved');
    await expectAccessible(page);

    await page.reload();
    await expect(gameResult(poolGame(page, ROUND_ONE_OF_A))).toHaveText(
      'Dune 21–15 Eddy. Dune won.',
    );
    await expect(correctButton(poolGame(page, ROUND_ONE_OF_A))).toBeVisible();
    await expect(clearButton(poolGame(page, ROUND_ONE_OF_A))).toBeVisible();
  });
});

/** Pool A is Ace, Dune, and Eddy, and Pool B is Bay, Cove, and Flow. Ace and Bay win both of their games; Dune and Cove each win one. */
const FINISH: [readonly [string, string], { a: number; b: number }][] = [
  [['Ace', 'Dune'], { a: 21, b: 10 }],
  [['Ace', 'Eddy'], { a: 21, b: 10 }],
  [['Dune', 'Eddy'], { a: 21, b: 5 }],
  [['Bay', 'Cove'], { a: 21, b: 19 }],
  [['Bay', 'Flow'], { a: 21, b: 19 }],
  [['Cove', 'Flow'], { a: 21, b: 19 }],
];

// Pool A is a circle, each team a game up and a game down by 2 points, so only the points scored between Ace, Dune, and Eddy separate them.

async function playPools(tenant: Tenant, results = FINISH) {
  for (const [teams, { a, b }] of results) {
    await seedPoolResult(tenant, SLUG, teams, { score: { kind: 'sets', sets: [{ a, b }] } });
  }
}

test.describe('Tournaments: bracket from pools', () => {
  const bracketPanel = (page: Page) => page.locator('#pool-bracket');
  const seedOrder = (page: Page) => bracketPanel(page).locator('#pool-bracket-seeds > li h3');
  const createBracket = (page: Page) => bracketPanel(page).locator('#create-pool-bracket');
  const bracketStatus = (page: Page) => bracketPanel(page).locator('[data-slot="seed-status"]');

  test('waits for every pool game, then seeds the winners before the runners-up, takes a reorder, and creates the bracket', async ({
    page,
  }, testInfo) => {
    const { tenant, managePath } = await adminOf(page, { teams: full(SIX) });
    await seedPoolPlay(tenant, SLUG, 2);
    await playPools(tenant, FINISH.slice(0, 3));
    await page.goto(managePath);
    await expect(bracketPanel(page).locator('[data-slot="create-reason"]')).toHaveText(
      '3 pool games still need a confirmed result.',
    );
    await expect(createBracket(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'pool-bracket-waiting');
    await expectAccessible(page);

    await playPools(tenant, FINISH.slice(3));
    await page.reload();
    await expect(seedOrder(page)).toHaveText(['Ace', 'Bay', 'Dune', 'Cove']);
    await expect(bracketPanel(page).locator('app-chip-radio-group label')).toHaveText([
      '1 team',
      '2 teams',
      '3 teams',
    ]);
    await chooseChip(chipLabel(bracketPanel(page), '3 teams'));
    await expect(seedOrder(page)).toHaveText(['Ace', 'Bay', 'Dune', 'Cove', 'Flow', 'Eddy']);
    await chooseChip(chipLabel(bracketPanel(page), '2 teams'));
    await screenshot(page, testInfo, 'pool-bracket-seeds');
    await expectAccessible(page);

    const moveDune = bracketPanel(page).getByRole('button', { name: 'Move up Dune' });
    await moveDune.focus();
    await page.keyboard.press('Enter');
    await expect(bracketStatus(page)).toHaveText('Dune moved up to seed 2 of 4.');
    await expect(seedOrder(page)).toHaveText(['Ace', 'Dune', 'Bay', 'Cove']);
    await expect(moveDune).toBeFocused();

    await createBracket(page).click();
    await expect(
      bracketPanel(page).getByRole('status').filter({ hasText: 'Bracket created' }),
    ).toContainText('3 games in 2 rounds.');
    await expect(createBracket(page)).toHaveText('Recreate bracket');
    await expect(createBracket(page)).toBeFocused();
    await expect(
      bracketPanel(page).locator('#pool-bracket-rounds [data-slot="game-label"]'),
    ).toHaveText([
      'Game 1: Ace v Cove',
      'Game 2: Dune v Bay',
      'Game 1: To be decided v To be decided',
    ]);
    await screenshot(page, testInfo, 'pool-bracket-created');
    await expectAccessible(page);

    await page.reload();
    await expect(createBracket(page)).toHaveText('Recreate bracket');
    await expect(seedOrder(page)).toHaveText(['Ace', 'Dune', 'Bay', 'Cove']);
    await expect(bracketPanel(page).locator('[data-slot="seed-note"]')).toHaveCount(0);
    await expect(
      bracketPanel(page).locator('#pool-bracket-rounds [data-slot="game-label"]').first(),
    ).toHaveText('Game 1: Ace v Cove');
  });
});
