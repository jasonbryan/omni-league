import type { Browser, Locator, Page } from '@playwright/test';
import {
  axeScan,
  describeViolations,
  expectAccessible,
  expectPanelAccessible,
} from './support/a11y';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { BRACKET_MESSAGES } from '../convex/lib/bracket';
import { MAX_TEAM_NAME_LENGTH } from '../convex/lib/teamInput';
import { seedResult, type SeededResult } from './support/bracket';
import { screenshot } from './support/screenshot';
import { signUp } from './support/session';
import { dateFromToday, seedTenant, type Tenant } from './support/tenant';
import { seedTournament } from './support/tournament';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LOCATION = { name: 'Pelican Shoals Sand Courts', address: '2150 Pelican Shoals Dr' };
const SLUG = 'labor-day-sand-slam';
const NAMES = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];

interface Seeded {
  tenant: Tenant;
  managePath: string;
}

async function adminOf(
  page: Page,
  {
    teams,
    registration,
  }: { teams: readonly { name: string; players?: number }[]; registration: 'open' | 'closed' },
): Promise<Seeded> {
  const user = newUser('Admin');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Brackets', locations: [LOCATION] });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  await seedTournament(tenant, {
    name: 'Labor Day Sand Slam',
    slug: SLUG,
    locations: [LOCATION.name],
    startDate: dateFromToday(30),
    endDate: dateFromToday(31),
    registrationDeadline: dateFromToday(registration === 'open' ? 20 : -2),
    maximumTeams: 16,
  });
  if (teams.length > 0) {
    await convexRun('testing:seedTournamentRosters', {
      organizationSlug: tenant.slug,
      tournamentSlug: SLUG,
      teams,
    });
  }
  return { tenant, managePath: `/app/organizations/${tenant.slug}/tournaments/${SLUG}` };
}

const panel = (page: Page) => page.locator('#bracket');
const seedRows = (page: Page) => panel(page).locator('#seed-list > li');
const seedNames = (page: Page) => seedRows(page).locator('h3');
const move = (page: Page, team: string, direction: 'up' | 'down') =>
  panel(page).getByRole('button', { name: `Move ${direction} ${team}` });
const seedStatus = (page: Page) => panel(page).locator('[data-slot="seed-status"]');
const createButton = (page: Page) => panel(page).locator('#create-bracket');
const reason = (page: Page) => panel(page).locator('[data-slot="create-reason"]');
const rounds = (page: Page) => panel(page).locator('#bracket-rounds');
const gameLabels = (page: Page) => rounds(page).locator('[data-slot="game-label"]');

const full = (names: readonly string[]) => names.map((name) => ({ name }));

test.describe('Tournaments: seeds and the bracket', () => {
  test('creates a bracket for 5 teams: seeds 1 to 3 get byes and 4 plays 5, then recreates it after a confirmation', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await expect(seedNames(page)).toHaveText(NAMES);
    await expect(createButton(page)).toHaveText('Create bracket');
    await screenshot(page, testInfo, 'bracket-ready');

    await createButton(page).click();
    const created = panel(page).getByRole('status').filter({ hasText: 'Bracket created' });
    await expect(created).toContainText('7 games in 3 rounds.');
    await expect(createButton(page)).toHaveText('Recreate bracket');
    await expect(createButton(page)).toBeFocused();
    await expect(rounds(page).locator('h4')).toHaveText(['Quarterfinals', 'Semifinals', 'Final']);
    await expect(gameLabels(page)).toHaveText([
      'Game 1: Alpha v Bye',
      'Game 2: Delta v Echo',
      'Game 3: Bravo v Bye',
      'Game 4: Charlie v Bye',
      'Game 1: Alpha v To be decided',
      'Game 2: Bravo v Charlie',
      'Game 1: To be decided v To be decided',
    ]);
    await screenshot(page, testInfo, 'bracket-created');
    await expectAccessible(page);

    await move(page, 'Echo', 'up').click();
    await expect(seedStatus(page)).toHaveText('Echo moved up to seed 4 of 5.');
    await expect(seedNames(page)).toHaveText(['Alpha', 'Bravo', 'Charlie', 'Echo', 'Delta']);
    await expect(panel(page).locator('[data-slot="seed-note"]')).toHaveText(
      'The bracket keeps the seeds it was created with. Recreate it to use this order.',
    );

    await createButton(page).click();
    const dialog = page.getByRole('alertdialog', { name: 'Recreate the bracket?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await screenshot(page, testInfo, 'bracket-recreate-confirm');
    expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(createButton(page)).toBeFocused();
    await expect(gameLabels(page).nth(1)).toHaveText('Game 2: Delta v Echo');

    await createButton(page).click();
    await dialog.getByRole('button', { name: 'Recreate bracket' }).click();
    await expect(
      panel(page).getByRole('status').filter({ hasText: 'Bracket recreated' }),
    ).toBeVisible();
    await expect(gameLabels(page).nth(1)).toHaveText('Game 2: Echo v Delta');
    await expect(createButton(page)).toBeFocused();
  });
});

const gameOf = (page: Page, label: string) =>
  rounds(page)
    .locator('[data-game]')
    .filter({ has: page.locator('[data-slot="game-label"]', { hasText: label }) });
const enterButton = (game: Locator) => game.getByRole('button', { name: /^Enter result/ });
const correctButton = (game: Locator) => game.getByRole('button', { name: /^Correct result/ });
const saveButton = (game: Locator) =>
  game.getByRole('button', { name: /^Save (result|correction)/ });
const savedStatus = (game: Locator, title: string) =>
  game.getByRole('status').filter({ hasText: title });
const scoreInput = (game: Locator, box: string) => game.locator(`input[id$="-${box}"]`);

async function createBracket(page: Page) {
  await createButton(page).click();
  await expect(
    panel(page).getByRole('status').filter({ hasText: 'Bracket created' }),
  ).toBeVisible();
}

async function fillSet(game: Locator, a: string, b: string, set = 1) {
  await scoreInput(game, `a${set}`).fill(a);
  await scoreInput(game, `b${set}`).fill(b);
}

async function enterSet(game: Locator, a: string, b: string) {
  await enterButton(game).click();
  await fillSet(game, a, b);
  await saveButton(game).click();
}

test.describe('Tournaments: bracket results', () => {
  test('a result moves the winner on, locks the seeds, and can be undone, corrected, and played to a winner', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    const first = gameOf(page, 'Game 2: Delta v Echo');
    await expect(enterButton(gameOf(page, 'Game 1: Alpha v Bye'))).toHaveCount(0);
    await expect(enterButton(gameOf(page, 'Game 1: Alpha v To be decided'))).toHaveCount(0);

    await enterButton(first).click();
    await expect(scoreInput(first, 'a1')).toBeFocused();
    await screenshot(page, testInfo, 'bracket-result-form');
    await expectAccessible(page);

    await fillSet(first, '21', '15');
    await saveButton(first).click();
    const saved = savedStatus(first, 'Result saved');
    await expect(saved).toContainText('Delta advances to the Semifinals.');
    await expect(saved).toBeFocused();
    await expect(first.locator('[data-slot="game-result"]')).toHaveText(
      'Delta 21–15 Echo. Delta won.',
    );
    await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v Delta');
    await expect(panel(page).locator('[data-move]')).toHaveCount(0);
    await expect(reason(page)).toHaveText(
      'A result is entered, so the bracket cannot be recreated.',
    );
    await screenshot(page, testInfo, 'bracket-result-saved');
    await expectAccessible(page);

    await saved.getByRole('button', { name: 'Undo' }).click();
    await expect(savedStatus(first, 'Result undone')).toBeFocused();
    await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v To be decided');
    await expect(panel(page).locator('[data-move]').first()).toBeVisible();
    await expect(createButton(page)).toBeVisible();

    await enterSet(first, '21', '15');
    await expect(savedStatus(first, 'Result saved')).toBeVisible();

    await correctButton(first).click();
    await expect(scoreInput(first, 'a1')).toHaveValue('21');
    await fillSet(first, '12', '21');
    await saveButton(first).click();
    await expect(savedStatus(first, 'Result corrected')).toContainText(
      'Echo advances to the Semifinals.',
    );
    await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v Echo');
    await screenshot(page, testInfo, 'bracket-result-corrected');

    const semifinal = gameOf(page, 'Game 1: Alpha v Echo');
    await enterSet(semifinal, '21', '10');
    await expect(savedStatus(semifinal, 'Result saved')).toContainText(
      'Alpha advances to the Final.',
    );
    await expect(first.locator('[data-slot="locked"]')).toHaveText(
      'The next game has a result, so this result cannot change.',
    );
    await expect(correctButton(first)).toHaveCount(0);
    await screenshot(page, testInfo, 'bracket-result-locked');
    await expectAccessible(page);

    await enterSet(gameOf(page, 'Game 2: Bravo v Charlie'), '21', '19');
    await expect(gameLabels(page).nth(6)).toHaveText('Game 1: Alpha v Bravo');
    const final = gameOf(page, 'Game 1: Alpha v Bravo');
    await enterSet(final, '21', '15');
    await expect(savedStatus(final, 'Result saved')).toContainText('Alpha wins the tournament.');
    await expect(rounds(page).locator('[data-slot="winner"]')).toHaveText('Winner: Alpha');
    await screenshot(page, testInfo, 'bracket-winner');
    await expectAccessible(page);

    await page.reload();
    await expect(rounds(page).locator('[data-slot="winner"]')).toHaveText('Winner: Alpha');
    await expect(first.locator('[data-slot="game-result"]')).toHaveText(
      'Delta 12–21 Echo. Echo won.',
    );
  });
});

const reportPanel = (page: Page) => page.getByTestId('score-report');
const reportBox = (page: Page, team: string) =>
  reportPanel(page).getByRole('textbox', { name: team, exact: true });
const reportButton = (page: Page) =>
  reportPanel(page).getByRole('button', { name: 'Report score' });
const reportedLines = (game: Locator) => game.locator('[data-slot="report"] > span:first-child');
const confirmButtons = (game: Locator) => game.getByRole('button', { name: /^Confirm/ });

const DEFAULT_REPORT_TEAMS = ['Sand Crabs', 'Beach Bombers', 'Set Point', 'Spike Squad'] as const;

interface ReportWorld {
  tenant: Tenant;
  managePath: string;
  crabs: Page;
  squad: Page;
  teamPath: (name: string) => string;
}

/**
 * Four teams, so the first semifinal is Sand Crabs v Spike Squad, each of those two with a captain who has signed in on a page of their own.
 */
async function withReportWorld(
  page: Page,
  browser: Browser,
  {
    bracket = true,
    setsPerGame = 1,
    names = DEFAULT_REPORT_TEAMS,
  }: { bracket?: boolean; setsPerGame?: 1 | 3; names?: readonly string[] },
  use: (world: ReportWorld) => Promise<void>,
) {
  test.slow(); // admin and two captain sign-ups before the first assertion: over 30 s on a loaded WebKit runner
  const seeded = await adminOf(page, { teams: [], registration: 'closed' });
  const contexts = await Promise.all(
    [0, 1].map(() => browser.newContext({ baseURL, viewport: page.viewportSize() })),
  );
  try {
    const [crabs, squad] = await Promise.all(contexts.map((context) => context.newPage()));
    const captains = [newUser('Crabs'), newUser('Squad')];
    await signUp(crabs, captains[0]);
    await signUp(squad, captains[1]);
    const { teamIds } = (await convexRun('testing:seedTournamentRosters', {
      organizationSlug: seeded.tenant.slug,
      tournamentSlug: SLUG,
      teams: names.map((name) => ({
        name,
        ...(name === names[0] && { captainEmail: captains[0].email }),
        ...(name === names[3] && { captainEmail: captains[1].email }),
      })),
    })) as { teamIds: string[] };
    if (setsPerGame === 3) {
      await convexRun('testing:setTournamentSetsPerGame', {
        organizationSlug: seeded.tenant.slug,
        tournamentSlug: SLUG,
        setsPerGame,
      });
    }
    if (bracket) {
      await convexRun('testing:seedTournamentBracket', {
        organizationSlug: seeded.tenant.slug,
        tournamentSlug: SLUG,
      });
    }
    await use({
      ...seeded,
      crabs,
      squad,
      teamPath: (name) => `/app/teams/${teamIds[names.indexOf(name)]}`,
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
}

const FIRST_SEMIFINAL = 'Game 1: Sand Crabs v Spike Squad';

test.describe('Tournaments: score reports', () => {
  test('a captain reports 21–18, the organizer sees it as reported while the public bracket has no winner, and Confirm advances the winner', async ({
    page,
    browser,
  }, testInfo) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs, tenant, managePath } = world;
      await crabs.goto(world.teamPath('Sand Crabs'));
      await expect(reportPanel(crabs).locator('[data-slot="game-label"]')).toHaveText(
        'Semifinals: Sand Crabs v Spike Squad',
      );
      await expect(reportBox(crabs, 'Sand Crabs')).toBeVisible();
      await screenshot(crabs, testInfo, 'score-report-form');
      await expectAccessible(crabs);

      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('18');
      await reportButton(crabs).click();
      const status = reportPanel(crabs).getByRole('status').filter({ hasText: 'Score reported' });
      await expect(status).toBeFocused();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toHaveText(
        'Your report: Sand Crabs 21–18 Spike Squad.',
      );
      await screenshot(crabs, testInfo, 'score-report-reported');
      await expectAccessible(crabs);

      await page.goto(managePath);
      const game = gameOf(page, FIRST_SEMIFINAL);
      await expect(game.locator('[data-slot="badge"]')).toHaveText('Reported');
      await expect(reportedLines(game)).toHaveText([
        'Sand Crabs reported Sand Crabs 21–18 Spike Squad.',
      ]);
      await expect(enterButton(game)).toHaveCount(0);
      await expect(game.locator('[data-slot="game-result"]')).toHaveCount(0);
      await screenshot(page, testInfo, 'score-report-organizer-reported');
      await expectAccessible(page);

      const publicContext = await browser.newContext({ baseURL, viewport: page.viewportSize() });
      try {
        const visitor = await publicContext.newPage();
        await visitor.goto(`${tenant.path}/tournaments/${SLUG}`);
        await expect(visitor.getByTestId('bracket-game')).toHaveCount(3);
        await expect(visitor.getByText('Won', { exact: true })).toHaveCount(0);
        await expect(visitor.getByTestId('bracket-winner')).toHaveCount(0);

        await confirmButtons(game).click();
        const confirmed = savedStatus(game, 'Report confirmed');
        await expect(confirmed).toContainText('Sand Crabs advances to the Final.');
        await expect(confirmed).toBeFocused();
        await expect(game.locator('[data-slot="game-result"]')).toHaveText(
          'Sand Crabs 21–18 Spike Squad. Sand Crabs won.',
        );
        await expect(gameLabels(page).nth(2)).toHaveText('Game 1: Sand Crabs v To be decided');
        await screenshot(page, testInfo, 'score-report-organizer-confirmed');

        await visitor.reload();
        await expect(
          visitor.getByTestId('bracket-game').nth(0).getByText('Won', { exact: true }),
        ).toHaveCount(1);
      } finally {
        await publicContext.close();
      }

      await crabs.reload();
      await expect(reportPanel(crabs).locator('[data-slot="empty"]')).toContainText(
        'No game to report right now.',
      );
    });
  });
});

const teamsNamed = (first: string, fourth: string) =>
  [first, 'Beach Bombers', 'Set Point', fourth] as const;

const SIXTY_CHARACTER_TEAMS = teamsNamed(
  'Gulf Coast Sand Crabs Beach Volleyball Club of Fun Times Cos',
  'Emerald Coast Spike Squads Volleyball Society of Beach Clubs',
);
for (const name of [SIXTY_CHARACTER_TEAMS[0], SIXTY_CHARACTER_TEAMS[3]]) {
  if (name.length !== MAX_TEAM_NAME_LENGTH) {
    throw new Error(`"${name}" has ${name.length} characters, not ${MAX_TEAM_NAME_LENGTH}`);
  }
}

const SIX = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'];

const FIRST_TEAM_WINS: SeededResult = { score: { kind: 'sets', sets: [{ a: 21, b: 15 }] } };
const SECOND_TEAM_WINS: SeededResult = { score: { kind: 'sets', sets: [{ a: 15, b: 21 }] } };

test.describe('Tournaments: double elimination', () => {
  const detailsForm = (page: Page) => page.locator('#edit-details form');
  const editDetails = (page: Page) =>
    page.getByRole('main').getByRole('button', { name: 'Edit details' }).click();
  const choice = (page: Page, id: string) =>
    detailsForm(page).locator('label', { has: page.locator(`#${id}`) });
  const section = (page: Page, heading: string) =>
    rounds(page)
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

  async function chooseAndSave(page: Page, ids: readonly string[]) {
    await editDetails(page);
    for (const id of ids) await choice(page, id).click();
    await detailsForm(page)
      .getByRole('button', { name: /^Save changes/ })
      .click();
    await expect(detailsForm(page)).toHaveCount(0);
    await expect(page.locator('[data-slot="save-status"]')).toContainText('Details saved.');
  }

  test('a grand final won by the losers’ bracket team adds a deciding game, whose winner wins the tournament, and the grand final setting is then fixed', async ({
    page,
  }, testInfo) => {
    const { tenant, managePath } = await adminOf(page, {
      teams: full(SIX),
      registration: 'closed',
    });
    await page.goto(managePath);
    await chooseAndSave(page, ['bracket-type-double']);
    await createBracket(page);

    const winners = [
      { round: 1, slot: 2 },
      { round: 1, slot: 4 },
      { round: 2, slot: 1 },
      { round: 2, slot: 2 },
      { round: 3, slot: 1 },
    ];
    for (const game of winners) await seedResult(tenant, SLUG, game, FIRST_TEAM_WINS);
    for (const round of [1, 2, 3, 4]) {
      await seedResult(tenant, SLUG, { stage: 'losers', round, slot: 1 }, FIRST_TEAM_WINS);
    }
    await seedResult(tenant, SLUG, { stage: 'grandFinal', round: 1, slot: 1 }, SECOND_TEAM_WINS);
    await page.reload();

    await expect(rounds(page).locator('h4').last()).toHaveText('Grand final, deciding game');
    const deciding = section(page, 'Grand final, deciding game').locator('[data-game]');
    await expect(deciding.locator('[data-slot="game-label"]')).toHaveText('Game 1: Alpha v Echo');
    await expect(panel(page).locator('[data-slot="winner"]')).toHaveCount(0);
    await editDetails(page);
    await expect(detailsForm(page).locator('[data-slot="grand-final"]')).toContainText(
      BRACKET_MESSAGES.grandFinalLocked,
    );
    await screenshot(page, testInfo, 'double-bracket-deciding-game');
    await expectPanelAccessible(page);
    await page.keyboard.press('Escape');
    await expect(detailsForm(page)).toHaveCount(0);

    await enterSet(deciding, '21', '15');
    await expect(savedStatus(deciding, 'Result saved')).toContainText('Alpha wins the tournament.');
    await expect(panel(page).locator('[data-slot="winner"]')).toContainText('Winner: Alpha');
    await screenshot(page, testInfo, 'double-bracket-winner');
    await expectAccessible(page);
  });
});
