import type { Browser, Locator, Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { holdMutations } from './support/hold-mutations';
import { holdQueries, holdSubscriptions } from './support/hold-queries';
import { interLoaded } from './support/inter-loaded';
import { expectLinkHeights, pointerOf } from './support/link-heights';
import { BRACKET_MESSAGES } from '../convex/lib/bracket';
import { MAX_TEAM_NAME_LENGTH } from '../convex/lib/teamInput';
import { seedResult, type SeededResult } from './support/bracket';
import { screenshot } from './support/screenshot';
import { expectSameTextBoxes, textBoxes } from './support/text-boxes';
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
  test('moves a seed up from the keyboard: the order changes, a status says where the team went, and a reload keeps it', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, {
      teams: full(['Alpha', 'Bravo', 'Charlie']),
      registration: 'closed',
    });
    await page.goto(managePath);
    await expect(seedNames(page)).toHaveText(['Alpha', 'Bravo', 'Charlie']);
    await expect(move(page, 'Alpha', 'up')).toHaveAttribute('aria-disabled', 'true');
    await screenshot(page, testInfo, 'bracket-seeds');
    await expectAccessible(page);

    await move(page, 'Charlie', 'up').focus();
    await page.keyboard.press('Enter');
    await expect(seedStatus(page)).toHaveText('Charlie moved up to seed 2 of 3.');
    await expect(seedNames(page)).toHaveText(['Alpha', 'Charlie', 'Bravo']);
    await expect(move(page, 'Charlie', 'up')).toBeFocused();
    await screenshot(page, testInfo, 'bracket-seed-moved');
    await expectAccessible(page);

    // The accessibility check walks the page with Tab, so focus returns to the button first.
    await move(page, 'Charlie', 'up').focus();
    await page.keyboard.press('Space');
    await expect(seedStatus(page)).toHaveText('Charlie moved up to seed 1 of 3.');
    await expect(seedNames(page)).toHaveText(['Charlie', 'Alpha', 'Bravo']);
    await expect(move(page, 'Charlie', 'up')).toBeFocused();

    await move(page, 'Charlie', 'down').click();
    await expect(seedStatus(page)).toHaveText('Charlie moved down to seed 2 of 3.');

    await page.reload();
    await expect(seedNames(page)).toHaveText(['Alpha', 'Charlie', 'Bravo']);
  });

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

  test('holds Create and Recreate while a seed move is pending: they are aria-disabled, a press opens no dialog, and after the move lands a press opens it', async ({
    page,
  }) => {
    const held = await holdMutations(page);
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    held.hold();
    await move(page, 'Echo', 'up').click();
    await expect(createButton(page)).toHaveAttribute('aria-disabled', 'true');
    await createButton(page).click({ force: true });
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    held.release();
    await expect(seedStatus(page)).toHaveText('Echo moved up to seed 4 of 5.');
    await expect(createButton(page)).not.toHaveAttribute('aria-disabled', 'true');
    await createButton(page).click();
    await expect(page.getByRole('alertdialog', { name: 'Recreate the bracket?' })).toBeVisible();
  });

  test('once the bracket is created, Sets per game is text with the reason', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, {
      teams: full(['Alpha', 'Bravo']),
      registration: 'closed',
    });
    await page.goto(managePath);
    await expect(page.locator('#sets-per-game-3')).toHaveCount(1);
    await createButton(page).click();
    await expect(
      panel(page).getByRole('status').filter({ hasText: 'Bracket created' }),
    ).toBeVisible();
    await page.reload();
    const sets = page.locator('#edit-details [data-slot="sets-per-game"]');
    await expect(sets).toContainText('1 set');
    await expect(sets).toContainText('The bracket is created, so sets per game cannot change.');
    await expect(page.locator('#sets-per-game-3')).toHaveCount(0);
    await screenshot(page, testInfo, 'bracket-sets-locked');
    await expectAccessible(page);
  });

  test('before the registration deadline there is no Create action, only the reason', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, {
      teams: full(['Alpha', 'Bravo']),
      registration: 'open',
    });
    await page.goto(managePath);
    await expect(seedNames(page)).toHaveText(['Alpha', 'Bravo']);
    await expect(createButton(page)).toHaveCount(0);
    await expect(reason(page)).toContainText('Registration is open until');
    await expect(reason(page)).toContainText('Create the bracket after it closes.');
    await screenshot(page, testInfo, 'bracket-registration-open');
    await expectAccessible(page);
  });

  test('one confirmed team gets no Create action and the reason, and a team below the roster minimum is not a seed', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, {
      teams: [{ name: 'Alpha' }, { name: 'Short Handed', players: 1 }],
      registration: 'closed',
    });
    await page.goto(managePath);
    await expect(seedNames(page)).toHaveText(['Alpha']);
    await expect(createButton(page)).toHaveCount(0);
    await expect(reason(page)).toHaveText('A bracket needs at least 2 confirmed teams.');
    await expect(panel(page).locator('[data-slot="unconfirmed"]')).toHaveText(
      '1 team has fewer than 2 players, so it is not seeded.',
    );
    await screenshot(page, testInfo, 'bracket-one-team');
    await expectAccessible(page);
  });

  test('no confirmed team shows the empty state with the reason', async ({ page }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: [], registration: 'closed' });
    await page.goto(managePath);
    const empty = panel(page).locator('[data-slot="empty"]');
    await expect(empty).toContainText('No confirmed teams yet');
    await expect(empty).toContainText('A bracket needs at least 2 confirmed teams.');
    await expect(createButton(page)).toHaveCount(0);
    await screenshot(page, testInfo, 'bracket-empty');
    await expectAccessible(page);
  });

  test('offline, Move and Create look disabled, a press shows the offline alert, and nothing is saved', async ({
    page,
    context,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await expect(seedNames(page)).toHaveText(NAMES);
    await expect(createButton(page)).not.toHaveAttribute('aria-disabled', /.*/);

    await context.setOffline(true);
    try {
      await expect(createButton(page)).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 });
      await expect(move(page, 'Bravo', 'up')).toHaveAttribute('aria-disabled', 'true');

      // `force`: Playwright treats aria-disabled as not actionable, and the page must still answer.
      await move(page, 'Bravo', 'up').click({ force: true });
      const alert = panel(page).getByRole('alert');
      await expect(alert).toContainText('Bravo keeps its seed. Try again when you’re connected.');
      await expect(alert).toBeFocused();
      await expect(seedNames(page)).toHaveText(NAMES);
      await screenshot(page, testInfo, 'bracket-offline-move');
      await expectAccessible(page);

      await createButton(page).click({ force: true });
      await expect(alert).toContainText('No bracket was created.');
      await expect(rounds(page)).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
    await expect(createButton(page)).not.toHaveAttribute('aria-disabled', /.*/, {
      timeout: 20_000,
    });
    await page.reload();
    await expect(seedNames(page)).toHaveText(NAMES);
    await expect(createButton(page)).toHaveText('Create bracket');
  });

  test.describe('a deadline that would reopen registration', () => {
    const REOPENS =
      'The bracket is created, so registration cannot reopen. Choose a deadline that has passed.';
    const deadline = (page: Page) => page.locator('#details-registration-deadline');
    const deadlineError = (page: Page) => page.locator('#details-registration-deadline-error');
    const saveDetails = (page: Page) =>
      page.locator('#edit-details form').getByRole('button', { name: /^Save changes/ });

    async function expectRegistrationClosed(page: Page, tenant: Tenant) {
      await page.goto(`${tenant.path}/tournaments/${SLUG}`);
      await expect(page.locator('#registration')).toContainText('Registration closed');
      await expect(page.locator('#registration').locator('a, button')).toHaveCount(0);
      await page.goto(`/app/organizations/${tenant.slug}/tournaments/${SLUG}/register`);
      await expect(page.locator('main [data-slot="alert"]')).toContainText(
        'Registration for this tournament is closed.',
      );
      await expect(page.locator('#team-name')).toHaveCount(0);
    }

    test.describe('Save', () => {
      test.use({ expectedConvexErrors: ['tournaments:updateDetails'] });

      test('a later deadline after Create is refused under its field, and the public and register pages stay closed', async ({
        page,
      }, testInfo) => {
        const { tenant, managePath } = await adminOf(page, {
          teams: full(['Alpha', 'Bravo']),
          registration: 'closed',
        });
        await page.goto(managePath);
        await createButton(page).click();
        await expect(
          panel(page).getByRole('status').filter({ hasText: 'Bracket created' }),
        ).toBeVisible();

        await deadline(page).fill(dateFromToday(10));
        await saveDetails(page).click();
        await expect(deadlineError(page)).toHaveText(REOPENS);
        await expect(deadline(page)).toHaveValue(dateFromToday(10));
        await expect(deadline(page)).toBeFocused();
        await screenshot(page, testInfo, 'bracket-deadline-refused');
        await expectAccessible(page);

        await page.reload();
        await expect(deadline(page)).toHaveValue(dateFromToday(-2));
        await expectRegistrationClosed(page, tenant);
      });
    });

    test.describe('Undo', () => {
      test.use({ expectedConvexErrors: ['tournaments:undoUpdateDetails'] });

      test('Undo that would restore an open deadline after Create is refused with the same reason', async ({
        page,
      }) => {
        const { tenant, managePath } = await adminOf(page, {
          teams: full(['Alpha', 'Bravo']),
          registration: 'open',
        });
        await page.goto(managePath);
        await deadline(page).fill(dateFromToday(-2));
        await saveDetails(page).click();
        const undo = page.locator('#edit-details form').getByRole('button', { name: 'Undo' });
        await expect(undo).toBeVisible();

        await createButton(page).click();
        await expect(
          panel(page).getByRole('status').filter({ hasText: 'Bracket created' }),
        ).toBeVisible();
        await undo.click();
        await expect(page.locator('#edit-details form')).toContainText(REOPENS);
        await page.reload();
        await expect(deadline(page)).toHaveValue(dateFromToday(-2));
        await expectRegistrationClosed(page, tenant);
      });
    });
  });
});

const gameOf = (page: Page, label: string) =>
  rounds(page)
    .locator('[data-game]')
    .filter({ has: page.locator('[data-slot="game-label"]', { hasText: label }) });
const enterButton = (game: Locator) => game.getByRole('button', { name: /^Enter result/ });
const correctButton = (game: Locator) => game.getByRole('button', { name: /^Correct result/ });
const clearButton = (game: Locator) => game.getByRole('button', { name: /^Clear result/ });
const undoButton = (game: Locator) => game.getByRole('button', { name: 'Undo' });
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

async function expectNoSidewaysScroll(page: Page) {
  const { clientWidth, scrollWidth } = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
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

  test('a tied set shows its error under the set once the pair is left, keeps the scores, and clears while typing the fix', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    const game = gameOf(page, 'Game 2: Delta v Echo');
    await enterButton(game).click();
    await scoreInput(game, 'a1').fill('21');
    await scoreInput(game, 'b1').fill('21');
    await expect(game.locator('[data-slot="field-error"]')).toHaveCount(0);
    await saveButton(game).focus();
    const error = game.locator('[data-slot="field-error"]');
    await expect(error).toHaveText('Set 1 is tied. A set needs a winner.');
    await expect(scoreInput(game, 'a1')).toHaveAttribute('aria-invalid', 'true');
    await screenshot(page, testInfo, 'bracket-result-tied');
    await expectAccessible(page);

    await saveButton(game).click();
    await expect(scoreInput(game, 'a1')).toBeFocused();
    await expect(scoreInput(game, 'b1')).toHaveValue('21');

    await scoreInput(game, 'b1').fill('15');
    await expect(error).toHaveCount(0);
    await saveButton(game).click();
    await expect(savedStatus(game, 'Result saved')).toBeVisible();
  });

  test('a forfeit records the sport’s forfeit score and the other team wins', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    const game = gameOf(page, 'Game 2: Delta v Echo');
    await enterButton(game).click();
    await game.getByRole('checkbox', { name: 'A team forfeits' }).click();
    await expect(scoreInput(game, 'a1')).toHaveCount(0);
    await expect(game.getByText('The other team wins 21–0.')).toBeVisible();
    await saveButton(game).click();
    await expect(game.getByText('Choose the team that forfeits.')).toBeVisible();
    await screenshot(page, testInfo, 'bracket-result-forfeit');
    await expectAccessible(page);

    await game.locator('label', { hasText: 'Echo' }).click();
    await saveButton(game).click();
    await expect(savedStatus(game, 'Result saved')).toContainText('Delta advances');
    await expect(game.locator('[data-slot="game-result"]')).toHaveText(
      'Delta 21–0 Echo. Echo forfeited. Delta won.',
    );
  });

  test('a forfeit cleared after a reload is restored by Undo as a forfeit by the same team', async ({
    page,
  }) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    const game = gameOf(page, 'Game 2: Delta v Echo');
    await enterButton(game).click();
    await game.getByRole('checkbox', { name: 'A team forfeits' }).click();
    await game.locator('label', { hasText: 'Echo' }).click();
    await saveButton(game).click();
    await expect(savedStatus(game, 'Result saved')).toBeVisible();
    await page.reload();

    await clearButton(game).click();
    const cleared = savedStatus(game, 'Result cleared');
    await expect(game.locator('[data-slot="game-result"]')).toHaveCount(0);
    await undoButton(cleared).click();
    await expect(savedStatus(game, 'Result restored')).toContainText(
      'Delta advances to the Semifinals.',
    );
    await expect(game.locator('[data-slot="game-result"]')).toHaveText(
      'Delta 21–0 Echo. Echo forfeited. Delta won.',
    );
    await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v Delta');
  });

  test('a best of 3 needs the third set when the teams split the first two', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await page.locator('label', { has: page.locator('#sets-per-game-3') }).click();
    await page
      .locator('#edit-details form')
      .getByRole('button', { name: /^Save changes/ })
      .click();
    await expect(page.locator('#edit-details form')).toContainText('Details saved.');
    await createBracket(page);
    const game = gameOf(page, 'Game 2: Delta v Echo');
    await enterButton(game).click();
    await expect(game.locator('legend')).toHaveText(['Set 1', 'Set 2', 'Set 3']);
    await fillSet(game, '21', '15');
    await fillSet(game, '18', '21', 2);
    await saveButton(game).click();
    await expect(game.locator('[data-slot="field-error"]')).toHaveText('Enter the score of set 3.');
    await expect(scoreInput(game, 'a3')).toBeFocused();
    await screenshot(page, testInfo, 'bracket-result-best-of-3');
    await expectAccessible(page);

    await fillSet(game, '9', '15', 3);
    await saveButton(game).click();
    await expect(savedStatus(game, 'Result saved')).toContainText('Echo advances');
    await expect(game.locator('[data-slot="game-result"]')).toHaveText(
      'Delta 21–15, 18–21, 9–15 Echo. Echo won.',
    );
  });

  test('a result entered earlier is cleared after a reload, which frees the seeds and Recreate, and Undo enters it again', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    const first = gameOf(page, 'Game 2: Delta v Echo');
    await enterSet(first, '21', '15');
    await expect(savedStatus(first, 'Result saved')).toBeVisible();

    await page.reload();
    await expect(first.locator('[data-slot="game-result"]')).toHaveText(
      'Delta 21–15 Echo. Delta won.',
    );
    await expect(correctButton(first)).toBeVisible();
    await expect(clearButton(first)).toHaveAccessibleName('Clear result Delta v Echo');
    await expect(first.getByRole('status')).toHaveCount(0);
    await expect(panel(page).locator('[data-move]')).toHaveCount(0);
    await expectLinkHeights(
      page,
      first.getByRole('button', { name: /^(Correct|Clear) result/ }),
      pointerOf(testInfo),
    );
    await screenshot(page, testInfo, 'bracket-result-clear');
    await expectAccessible(page);

    await clearButton(first).click();
    const cleared = savedStatus(first, 'Result cleared');
    await expect(cleared).toContainText('The game is waiting for a result again.');
    await expect(cleared).toBeFocused();
    await expect(first.locator('[data-slot="game-result"]')).toHaveCount(0);
    await expect(enterButton(first)).toBeVisible();
    await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v To be decided');
    await expect(panel(page).locator('[data-move]').first()).toBeVisible();
    await expect(createButton(page)).toBeVisible();
    await expectLinkHeights(page, undoButton(cleared), pointerOf(testInfo));
    await screenshot(page, testInfo, 'bracket-result-cleared');
    await expectAccessible(page);

    await undoButton(cleared).click();
    const restored = savedStatus(first, 'Result restored');
    await expect(restored).toContainText('Delta advances to the Semifinals.');
    await expect(restored).toBeFocused();
    await expect(undoButton(restored)).toHaveCount(0);
    await expect(first.locator('[data-slot="game-result"]')).toHaveText(
      'Delta 21–15 Echo. Delta won.',
    );
    await expect(clearButton(first)).toBeVisible();
    await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v Delta');
    await expect(panel(page).locator('[data-move]')).toHaveCount(0);
    await expect(reason(page)).toHaveText(
      'A result is entered, so the bracket cannot be recreated.',
    );
    await screenshot(page, testInfo, 'bracket-result-restored');
    await expectAccessible(page);
  });

  test('offline, Clear result looks disabled, a press shows the offline alert, and the result stays', async ({
    page,
    context,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    const game = gameOf(page, 'Game 2: Delta v Echo');
    await enterSet(game, '21', '15');
    await expect(savedStatus(game, 'Result saved')).toBeVisible();
    await page.reload();
    await expect(clearButton(game)).toBeVisible();
    await context.setOffline(true);
    try {
      await expect(clearButton(game)).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 });
      // `force`: Playwright treats aria-disabled as not actionable, and the page must still answer.
      await clearButton(game).click({ force: true });
      const alert = game.getByRole('alert');
      await expect(alert).toContainText(
        'The result is unchanged. Try again when you’re connected.',
      );
      await expect(alert).toBeFocused();
      await expect(game.locator('[data-slot="game-result"]')).toHaveText(
        'Delta 21–15 Echo. Delta won.',
      );
      await screenshot(page, testInfo, 'bracket-result-clear-offline');
      await expectAccessible(page);
    } finally {
      await context.setOffline(false);
    }
    await expect(clearButton(game)).not.toHaveAttribute('aria-disabled', /.*/, { timeout: 20_000 });
    await clearButton(game).click();
    await expect(savedStatus(game, 'Result cleared')).toBeVisible();
  });

  test('with a stored result, its Clear result and Undo states do not scroll sideways at 320px', async ({
    page,
  }) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(managePath);
    await createBracket(page);
    const game = gameOf(page, 'Game 2: Delta v Echo');
    await enterSet(game, '21', '15');
    await expect(savedStatus(game, 'Result saved')).toBeVisible();
    await expectNoSidewaysScroll(page);

    await page.reload();
    await expect(clearButton(game)).toBeVisible();
    await expectNoSidewaysScroll(page);

    await clearButton(game).click();
    const cleared = savedStatus(game, 'Result cleared');
    await expect(undoButton(cleared)).toBeVisible();
    await expectNoSidewaysScroll(page);

    await undoButton(cleared).click();
    await expect(savedStatus(game, 'Result restored')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });

  test('offline, Save looks disabled, a press shows the offline alert, and the scores stay', async ({
    page,
    context,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    const game = gameOf(page, 'Game 2: Delta v Echo');
    await enterButton(game).click();
    await fillSet(game, '21', '15');
    await context.setOffline(true);
    try {
      await expect(saveButton(game)).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 });
      // `force`: Playwright treats aria-disabled as not actionable, and the page must still answer.
      await saveButton(game).click({ force: true });
      const alert = game.getByRole('alert');
      await expect(alert).toContainText('Your scores are still here.');
      await expect(alert).toBeFocused();
      await expect(scoreInput(game, 'a1')).toHaveValue('21');
      await screenshot(page, testInfo, 'bracket-result-offline');
      await expectAccessible(page);
    } finally {
      await context.setOffline(false);
    }
    await expect(saveButton(game)).not.toHaveAttribute('aria-disabled', /.*/, { timeout: 20_000 });
    await saveButton(game).click();
    await expect(savedStatus(game, 'Result saved')).toBeVisible();
  });
});

async function withSecondOrganizer(
  browser: Browser,
  page: Page,
  { tenant }: { tenant: Tenant },
  use: (otherPage: Page) => Promise<void>,
) {
  const other = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  try {
    const otherPage = await other.newPage();
    const second = newUser('Second');
    await signUp(otherPage, second);
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: second.email,
      role: 'orgAdmin',
    });
    await use(otherPage);
  } finally {
    await other.close();
  }
}

async function correctOnOtherPage(otherPage: Page, managePath: string) {
  await otherPage.goto(managePath);
  const theirs = gameOf(otherPage, 'Game 2: Delta v Echo');
  await correctButton(theirs).click();
  await fillSet(theirs, '12', '21');
  await saveButton(theirs).click();
  await expect(savedStatus(theirs, 'Result corrected')).toBeVisible();
}

test.describe('Tournaments: bracket results shared between organizers and the public', () => {
  test('a set of 21–20 is saved, because a set needs only a winner', async ({ page }) => {
    const { managePath } = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await page.goto(managePath);
    await createBracket(page);
    const game = gameOf(page, 'Game 2: Delta v Echo');
    await enterSet(game, '21', '20');
    await expect(savedStatus(game, 'Result saved')).toContainText('Delta advances');
    await expect(game.locator('[data-slot="game-result"]')).toHaveText(
      'Delta 21–20 Echo. Delta won.',
    );
  });

  test('Undo goes with no press when another organizer corrects the result, and the game shows the correction', async ({
    page,
    browser,
  }, testInfo) => {
    const seeded = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await withSecondOrganizer(browser, page, seeded, async (otherPage) => {
      await page.goto(seeded.managePath);
      await createBracket(page);
      const game = gameOf(page, 'Game 2: Delta v Echo');
      await enterSet(game, '21', '15');
      await expect(undoButton(savedStatus(game, 'Result saved'))).toBeVisible();

      await correctOnOtherPage(otherPage, seeded.managePath);
      await expect(game.locator('[data-slot="game-result"]')).toHaveText(
        'Delta 12–21 Echo. Echo won.',
      );
      await expect(undoButton(game)).toHaveCount(0);
      await expect(clearButton(game)).toBeVisible();
      await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v Echo');
      await screenshot(page, testInfo, 'bracket-result-undo-gone');
      await expectAccessible(page);
    });
  });

  test('Undo on Result cleared goes with no press when another organizer corrects a game that feeds it', async ({
    page,
    browser,
  }, testInfo) => {
    const seeded = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    await withSecondOrganizer(browser, page, seeded, async (otherPage) => {
      await page.goto(seeded.managePath);
      await createBracket(page);
      await enterSet(gameOf(page, 'Game 2: Delta v Echo'), '21', '15');
      const semifinal = gameOf(page, 'Game 1: Alpha v Delta');
      await enterSet(semifinal, '21', '10');
      await expect(savedStatus(semifinal, 'Result saved')).toBeVisible();
      await clearButton(semifinal).click();
      await expect(undoButton(savedStatus(semifinal, 'Result cleared'))).toBeVisible();

      await correctOnOtherPage(otherPage, seeded.managePath);
      await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v Echo');
      const changed = gameOf(page, 'Game 1: Alpha v Echo');
      await expect(enterButton(changed)).toBeVisible();
      await expect(undoButton(changed)).toHaveCount(0);
      await screenshot(page, testInfo, 'bracket-result-cleared-undo-gone');
      await expectAccessible(page);
    });
  });

  test('the public bracket marks each winner and names the tournament winner as results are entered', async ({
    page,
    browser,
  }, testInfo) => {
    const { tenant, managePath } = await adminOf(page, {
      teams: full(NAMES),
      registration: 'closed',
    });
    const publicContext = await browser.newContext({ baseURL, viewport: page.viewportSize() });
    try {
      const visitor = await publicContext.newPage();
      const publicPath = `${tenant.path}/tournaments/${SLUG}`;
      const publicGames = visitor.getByTestId('bracket-game');
      await page.goto(managePath);
      await createBracket(page);
      await visitor.goto(publicPath);
      await expect(publicGames).toHaveCount(7);
      await expect(visitor.getByTestId('bracket-winner')).toHaveCount(0);

      await enterSet(gameOf(page, 'Game 2: Delta v Echo'), '21', '15');
      await expect(savedStatus(gameOf(page, 'Game 2: Delta v Echo'), 'Result saved')).toBeVisible();
      await visitor.reload();
      await expect(publicGames.nth(1)).toContainText('Delta');
      await expect(publicGames.nth(1).getByText('Won', { exact: true })).toHaveCount(1);
      await expect(publicGames.nth(1).getByTestId('bracket-team').first()).toContainText('Won');
      await expect(publicGames.nth(4)).toContainText('Alpha');
      await expect(publicGames.nth(4)).toContainText('Delta');

      await enterSet(gameOf(page, 'Game 1: Alpha v Delta'), '21', '10');
      await enterSet(gameOf(page, 'Game 2: Bravo v Charlie'), '21', '19');
      await enterSet(gameOf(page, 'Game 1: Alpha v Bravo'), '21', '20');
      await expect(page.locator('[data-slot="winner"]')).toHaveText('Winner: Alpha');
      await visitor.reload();
      await expect(visitor.getByTestId('bracket-winner')).toHaveText('Winner: Alpha');
      await screenshot(visitor, testInfo, 'public-bracket-winner');
      await expectAccessible(visitor);
    } finally {
      await publicContext.close();
    }
  });
});

test.describe('Tournaments: an Undo the server refuses after another organizer changed the result', () => {
  test.use({ expectedConvexErrors: ['tournamentGames:undoResult'] });

  test('Undo is refused once, then the status goes and the game shows the correction with Clear result', async ({
    page,
    browser,
  }, testInfo) => {
    const seeded = await adminOf(page, { teams: full(NAMES), registration: 'closed' });
    // The first page keeps showing Undo until its updates are released, which is the only way to press it after the correction.
    const held = await holdQueries(page, ['tournamentGames:getSetup'], { holdFromStart: false });
    await withSecondOrganizer(browser, page, seeded, async (otherPage) => {
      await page.goto(seeded.managePath);
      await createBracket(page);
      const game = gameOf(page, 'Game 2: Delta v Echo');
      await enterSet(game, '21', '15');
      const saved = savedStatus(game, 'Result saved');
      await expect(undoButton(saved)).toBeVisible();
      held.holdNextAnswer();

      await correctOnOtherPage(otherPage, seeded.managePath);
      await expect.poll(() => held.isHolding()).toBe(true);
      await expect(undoButton(saved)).toBeVisible();
      await undoButton(saved).click();
      const note = game.locator('[data-slot="undo-note"]');
      await expect(note).toContainText(
        'The result could not be undone. Someone else changed this result first. The game shows their result now.',
      );
      await expect(note.getByRole('alert')).toBeFocused();
      await expect(saved).toHaveCount(0);
      await expect(undoButton(game)).toHaveCount(0);

      held.release();
      await expect(game.locator('[data-slot="game-result"]')).toHaveText(
        'Delta 12–21 Echo. Echo won.',
      );
      await expect(gameLabels(page).nth(4)).toHaveText('Game 1: Alpha v Echo');
      await expect(note.getByRole('alert')).toBeFocused();
      await expect(undoButton(game)).toHaveCount(0);
      await expect(clearButton(game)).toBeVisible();
      // The axe helper's tab walk moves focus, so it runs after the focus checks.
      await screenshot(page, testInfo, 'bracket-result-undo-refused');
      await expectAccessible(page);
      await otherPage.reload();
      await expect(
        gameOf(otherPage, 'Game 2: Delta v Echo').locator('[data-slot="game-result"]'),
      ).toHaveText('Delta 12–21 Echo. Echo won.');

      await clearButton(game).click();
      await expect(savedStatus(game, 'Result cleared')).toBeFocused();
    });
  });
});

const reportPanel = (page: Page) => page.getByTestId('score-report');
const reportBox = (page: Page, team: string) =>
  reportPanel(page).getByRole('textbox', { name: team, exact: true });
const reportButton = (page: Page) =>
  reportPanel(page).getByRole('button', { name: 'Report score' });
const reportedLines = (game: Locator) => game.locator('[data-slot="report"] > span:first-child');
const confirmButtons = (game: Locator) => game.getByRole('button', { name: /^Confirm/ });
const correctScoreButton = (game: Locator) => game.getByRole('button', { name: /^Correct score/ });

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

  test('two reports that differ show both, and Confirm on one of them settles the game', async ({
    page,
    browser,
  }, testInfo) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs, squad, managePath } = world;
      await crabs.goto(world.teamPath('Sand Crabs'));
      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('18');
      await reportButton(crabs).click();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toBeVisible();

      await squad.goto(world.teamPath('Spike Squad'));
      await reportBox(squad, 'Sand Crabs').fill('19');
      await reportBox(squad, 'Spike Squad').fill('21');
      await reportButton(squad).click();
      await expect(reportPanel(squad).locator('[data-slot="reported"]')).toHaveText(
        'Your report: Sand Crabs 19–21 Spike Squad.',
      );

      await page.goto(managePath);
      const game = gameOf(page, FIRST_SEMIFINAL);
      await expect(reportedLines(game)).toHaveText([
        'Sand Crabs reported Sand Crabs 21–18 Spike Squad.',
        'Spike Squad reported Sand Crabs 19–21 Spike Squad.',
      ]);
      await expect(game).toContainText('The two teams reported different scores.');
      await expect(confirmButtons(game)).toHaveCount(2);
      await screenshot(page, testInfo, 'score-report-organizer-differing');
      await expectAccessible(page);

      await confirmButtons(game).nth(1).click();
      await expect(savedStatus(game, 'Report confirmed')).toContainText(
        'Spike Squad advances to the Final.',
      );
      await expect(game.locator('[data-slot="game-result"]')).toHaveText(
        'Sand Crabs 19–21 Spike Squad. Spike Squad won.',
      );
    });
  });

  test('Correct score opens the form with the reported score, and the organizer’s own score becomes the result', async ({
    page,
    browser,
  }) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs, managePath } = world;
      await crabs.goto(world.teamPath('Sand Crabs'));
      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('18');
      await reportButton(crabs).click();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toBeVisible();

      await page.goto(managePath);
      const game = gameOf(page, FIRST_SEMIFINAL);
      await correctScoreButton(game).click();
      await expect(scoreInput(game, 'a1')).toHaveValue('21');
      await expect(scoreInput(game, 'b1')).toHaveValue('18');
      await fillSet(game, '21', '12');
      await saveButton(game).click();
      await expect(savedStatus(game, 'Result saved')).toContainText('Sand Crabs advances');
      await expect(game.locator('[data-slot="game-result"]')).toHaveText(
        'Sand Crabs 21–12 Spike Squad. Sand Crabs won.',
      );
    });
  });

  test('a captain changes the report until the organizer confirms, and the organizer sees the latest one', async ({
    page,
    browser,
  }) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs, managePath } = world;
      await crabs.goto(world.teamPath('Sand Crabs'));
      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('18');
      await reportButton(crabs).click();
      await crabs.getByRole('button', { name: 'Change score' }).click();
      await expect(reportBox(crabs, 'Sand Crabs')).toBeFocused();
      await expect(reportBox(crabs, 'Sand Crabs')).toHaveValue('21');
      await reportBox(crabs, 'Spike Squad').fill('10');
      await reportButton(crabs).click();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toHaveText(
        'Your report: Sand Crabs 21–10 Spike Squad.',
      );

      await page.goto(managePath);
      await expect(reportedLines(gameOf(page, FIRST_SEMIFINAL))).toHaveText([
        'Sand Crabs reported Sand Crabs 21–10 Spike Squad.',
      ]);
    });
  });

  test('a team with no bracket yet shows the empty state, and its states do not scroll sideways at 320px', async ({
    page,
    browser,
  }, testInfo) => {
    await withReportWorld(page, browser, { bracket: false }, async (world) => {
      const { crabs } = world;
      await crabs.setViewportSize({ width: 320, height: 640 });
      await crabs.goto(world.teamPath('Sand Crabs'));
      await expect(reportPanel(crabs).locator('[data-slot="empty"]')).toContainText(
        'No game to report right now.',
      );
      await expectNoSidewaysScroll(crabs);
      await screenshot(crabs, testInfo, 'score-report-empty');
      await expectAccessible(crabs);
    });
  });

  test('the form, the report, and the organizer’s Reported states do not scroll sideways at 320px', async ({
    page,
    browser,
  }) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs, squad, managePath } = world;
      await crabs.setViewportSize({ width: 320, height: 640 });
      await crabs.goto(world.teamPath('Sand Crabs'));
      await expect(reportBox(crabs, 'Sand Crabs')).toBeVisible();
      await expectNoSidewaysScroll(crabs);
      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('18');
      await reportButton(crabs).click();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toBeVisible();
      await expectNoSidewaysScroll(crabs);

      await squad.goto(world.teamPath('Spike Squad'));
      await reportBox(squad, 'Sand Crabs').fill('19');
      await reportBox(squad, 'Spike Squad').fill('21');
      await reportButton(squad).click();
      await expect(reportPanel(squad).locator('[data-slot="reported"]')).toBeVisible();

      await page.setViewportSize({ width: 320, height: 640 });
      await page.goto(managePath);
      await expect(confirmButtons(gameOf(page, FIRST_SEMIFINAL))).toHaveCount(2);
      await expectNoSidewaysScroll(page);
    });
  });

  test('a tied score shows its error under the set, keeps the scores, and sends nothing', async ({
    page,
    browser,
  }, testInfo) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs } = world;
      await crabs.goto(world.teamPath('Sand Crabs'));
      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('21');
      await reportButton(crabs).focus();
      await expect(reportPanel(crabs).locator('[data-slot="field-error"]')).toHaveText(
        'Set 1 is tied. A set needs a winner.',
      );
      await reportButton(crabs).click();
      await expect(reportBox(crabs, 'Sand Crabs')).toBeFocused();
      await expect(reportBox(crabs, 'Spike Squad')).toHaveValue('21');
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toHaveCount(0);
      await screenshot(crabs, testInfo, 'score-report-tied');
      await expectAccessible(crabs);
    });
  });

  test('offline, Report score looks disabled, a press shows the offline alert, and the scores stay', async ({
    page,
    browser,
  }) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs } = world;
      await crabs.goto(world.teamPath('Sand Crabs'));
      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('18');
      await crabs.context().setOffline(true);
      try {
        await expect(reportButton(crabs)).toHaveAttribute('aria-disabled', 'true', {
          timeout: 5_000,
        });
        // `force`: Playwright treats aria-disabled as not actionable, and the page must still answer.
        await reportButton(crabs).click({ force: true });
        const alert = reportPanel(crabs).getByRole('alert');
        await expect(alert).toContainText('Your scores are still here.');
        await expect(alert).toBeFocused();
        await expect(reportBox(crabs, 'Sand Crabs')).toHaveValue('21');
      } finally {
        await crabs.context().setOffline(false);
      }
      await expect(reportButton(crabs)).not.toHaveAttribute('aria-disabled', /.*/, {
        timeout: 20_000,
      });
      await reportButton(crabs).click();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toBeVisible();
    });
  });
});

test.describe('Tournaments: a confirmed report, then Clear and Undo', () => {
  test('Clear result returns the game to Reported with its Confirm, and Undo enters the score again', async ({
    page,
    browser,
  }) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs, managePath } = world;
      await crabs.goto(world.teamPath('Sand Crabs'));
      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('18');
      await reportButton(crabs).click();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toBeVisible();

      await page.goto(managePath);
      await confirmButtons(gameOf(page, FIRST_SEMIFINAL)).click();
      await expect(savedStatus(gameOf(page, FIRST_SEMIFINAL), 'Report confirmed')).toBeVisible();
      await page.reload();
      const game = gameOf(page, FIRST_SEMIFINAL);
      await expect(game.locator('[data-slot="game-result"]')).toHaveText(
        'Sand Crabs 21–18 Spike Squad. Sand Crabs won.',
      );
      await expect(game.locator('[data-slot="report"]')).toHaveCount(0);

      await clearButton(game).click();
      const cleared = savedStatus(game, 'Result cleared');
      await expect(cleared).toBeFocused();
      await expect(game.locator('[data-slot="badge"]')).toHaveText('Reported');
      await expect(reportedLines(game)).toHaveText([
        'Sand Crabs reported Sand Crabs 21–18 Spike Squad.',
      ]);
      await expect(confirmButtons(game)).toHaveCount(1);
      await expect(gameLabels(page).nth(2)).toHaveText('Game 1: To be decided v To be decided');

      await undoButton(cleared).click();
      await expect(savedStatus(game, 'Result restored')).toContainText(
        'Sand Crabs advances to the Final.',
      );
      await expect(game.locator('[data-slot="game-result"]')).toHaveText(
        'Sand Crabs 21–18 Spike Squad. Sand Crabs won.',
      );
      await expect(gameLabels(page).nth(2)).toHaveText('Game 1: Sand Crabs v To be decided');
    });
  });
});

test.describe('Tournaments: Confirm of a report the team changed', () => {
  test.use({ expectedConvexErrors: ['scoreReports:confirm'] });

  test('is refused in the server’s words, nothing is confirmed, and the game then shows the new report', async ({
    page,
    browser,
  }) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs, managePath } = world;
      await crabs.goto(world.teamPath('Sand Crabs'));
      await reportBox(crabs, 'Sand Crabs').fill('21');
      await reportBox(crabs, 'Spike Squad').fill('18');
      await reportButton(crabs).click();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toBeVisible();

      // The organizer's page keeps the first report until its updates are released, which is the only way to press Confirm after the change.
      const held = await holdQueries(page, ['tournamentGames:getSetup'], { holdFromStart: false });
      await page.goto(managePath);
      const game = gameOf(page, FIRST_SEMIFINAL);
      await expect(reportedLines(game)).toHaveText([
        'Sand Crabs reported Sand Crabs 21–18 Spike Squad.',
      ]);
      held.holdNextAnswer();

      await crabs.getByRole('button', { name: 'Change score' }).click();
      await reportBox(crabs, 'Spike Squad').fill('10');
      await reportButton(crabs).click();
      await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toHaveText(
        'Your report: Sand Crabs 21–10 Spike Squad.',
      );
      await expect.poll(() => held.isHolding()).toBe(true);

      await confirmButtons(game).click();
      const note = game.locator('[data-slot="undo-note"]');
      await expect(note).toContainText(
        'The report could not be confirmed. The team reported a different score first. The game shows it now.',
      );
      await expect(game.locator('[data-slot="game-result"]')).toHaveCount(0);

      held.release();
      await expect(reportedLines(game)).toHaveText([
        'Sand Crabs reported Sand Crabs 21–10 Spike Squad.',
      ]);
      await expect(game.locator('[data-slot="game-result"]')).toHaveCount(0);
      await expect(gameLabels(page).nth(2)).toHaveText('Game 1: To be decided v To be decided');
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

interface LoadingCase {
  state: string;
  names: readonly string[];
  bracket: boolean;
  reported: boolean;
  setsPerGame: readonly (1 | 3)[];
  widths: readonly number[];
  oneLineLabel?: boolean;
}

const BOTH_SETS = [1, 3] as const;
const THREE_WIDTHS = [320, 360, 1280] as const;

const LOADING_CASES: readonly LoadingCase[] = [
  {
    state: 'the form',
    names: DEFAULT_REPORT_TEAMS,
    bracket: true,
    reported: false,
    setsPerGame: BOTH_SETS,
    widths: THREE_WIDTHS,
  },
  {
    state: 'the Reported view',
    names: DEFAULT_REPORT_TEAMS,
    bracket: true,
    reported: true,
    setsPerGame: BOTH_SETS,
    widths: THREE_WIDTHS,
  },
  {
    state: 'the empty state',
    names: DEFAULT_REPORT_TEAMS,
    bracket: false,
    reported: false,
    setsPerGame: BOTH_SETS,
    widths: THREE_WIDTHS,
  },
  {
    state: 'the form with a label that wraps',
    names: teamsNamed('Sun Chasers', 'Sand Crabs'),
    bracket: true,
    reported: false,
    setsPerGame: [1],
    widths: [320, 360],
  },
  {
    state: 'the Reported view with a label that wraps',
    names: teamsNamed('Sun Chasers', 'Sand Crabs'),
    bracket: true,
    reported: true,
    setsPerGame: [1],
    widths: [320, 360],
  },
  {
    state: 'the form with two 60-character team names',
    names: SIXTY_CHARACTER_TEAMS,
    bracket: true,
    reported: false,
    setsPerGame: [3],
    widths: THREE_WIDTHS,
  },
  {
    state: 'the Reported view with two 60-character team names',
    names: SIXTY_CHARACTER_TEAMS,
    bracket: true,
    reported: true,
    setsPerGame: [3],
    widths: THREE_WIDTHS,
  },
  {
    state: 'the form with a short label',
    names: teamsNamed('Ace', 'Dune'),
    bracket: true,
    reported: false,
    setsPerGame: [1],
    widths: [320],
    oneLineLabel: true,
  },
];

test.describe('Tournaments: the Report score panel while it loads', () => {
  const rosterTop = async (page: Page) =>
    (await page.locator('section[aria-labelledby="roster-heading"]').boundingBox())?.y;

  async function reportFirstSets(page: Page, team: string, other: string, setsPerGame: 1 | 3) {
    const sets = reportPanel(page).locator('fieldset');
    await expect(sets).toHaveCount(setsPerGame);
    const played = [
      [21, 15],
      [21, 18],
    ].slice(0, setsPerGame === 3 ? 2 : 1);
    for (const [index, [a, b]] of played.entries()) {
      await sets.nth(index).getByRole('textbox', { name: team, exact: true }).fill(String(a));
      await sets.nth(index).getByRole('textbox', { name: other, exact: true }).fill(String(b));
    }
    await reportButton(page).click();
    await expect(reportPanel(page).locator('[data-slot="reported"]')).toBeVisible();
  }

  for (const {
    state,
    names,
    bracket,
    reported,
    setsPerGame,
    widths,
    oneLineLabel,
  } of LOADING_CASES) {
    for (const sets of setsPerGame) {
      // Widths on both projects give each pointer type, fine and coarse, at 360px and at 1280px; at 320px the label can wrap to a second line.
      for (const width of widths) {
        test(`at ${width}px its skeleton is as tall as ${state} of a ${sets === 1 ? 'game of 1 set' : 'best of 3'}, so the roster below does not move`, async ({
          page,
          browser,
        }, testInfo) => {
          await withReportWorld(
            page,
            browser,
            { bracket, setsPerGame: sets, names },
            async (world) => {
              const { crabs } = world;
              const [first, , , fourth] = names;
              await crabs.setViewportSize({ width, height: 900 });
              if (reported) {
                await crabs.goto(world.teamPath(first));
                await reportFirstSets(crabs, first, fourth, sets);
              }
              const held = await holdQueries(crabs, ['scoreReports:forTeam']);
              if (reported) await crabs.reload();
              else await crabs.goto(world.teamPath(first));
              await expect(reportPanel(crabs).getByRole('status')).toHaveText('Loading the game.');
              await expect.poll(() => held.isHolding()).toBe(true);
              const before = await reportPanel(crabs).boundingBox();
              const rosterBefore = await rosterTop(crabs);
              const parts = (selector: string) =>
                reportPanel(crabs)
                  .locator(selector)
                  .evaluateAll((els) =>
                    els.map((el) => `${el.tagName}:${el.getBoundingClientRect().height}`).join(' '),
                  );
              const skeletonParts = await parts('[data-slot="skeleton"]');
              const bars = (slot: string) => textBoxes(reportPanel(crabs), `[data-slot="${slot}"]`);
              const skeletonText = {
                label: await bars('skeleton-label'),
                setNames: await bars('skeleton-set-name'),
                boxLabels: await bars('skeleton-box-label'),
                note: await bars('skeleton-note'),
                reportedLine: await bars('skeleton-reported-line'),
                reportedNote: await bars('skeleton-reported-note'),
              };

              expect(describeViolations((await axeScan(crabs)).violations)).toEqual([]);
              held.release();
              await expect(
                !bracket
                  ? reportPanel(crabs).locator('[data-slot="empty"]')
                  : reported
                    ? reportPanel(crabs).locator('[data-slot="reported"]')
                    : reportPanel(crabs).locator('form'),
              ).toBeVisible();
              if (bracket && !reported) {
                await expect(reportPanel(crabs).locator('legend')).toHaveCount(sets);
              }
              const after = await reportPanel(crabs).boundingBox();
              testInfo.annotations.push({
                type: 'panel height',
                description: `skeleton ${before?.height}, loaded ${after?.height}`,
              });
              const loadedParts = await parts(
                '[data-slot="game-label"], legend, label, input, button[type="submit"], [data-slot="field-description"], [data-slot="badge"], [data-slot="reported"], [data-slot="reported-note"], button[data-slot="button"]',
              );
              expect(before).not.toBeNull();
              const shift = Math.abs((after?.height ?? Infinity) - (before?.height ?? -1));
              expect(shift, `skeleton: ${skeletonParts} || loaded: ${loadedParts}`).toBeLessThan(
                0.5,
              );
              const rosterShift = Math.abs(
                ((await rosterTop(crabs)) ?? Infinity) - (rosterBefore ?? -1),
              );
              expect(rosterShift).toBeLessThan(0.5);
              await expectNoSidewaysScroll(crabs);

              if (!bracket) return;
              const loaded = (selector: string) => textBoxes(reportPanel(crabs), selector);
              expectSameTextBoxes(
                skeletonText.label,
                await loaded('[data-slot="game-label"]'),
                'game label',
              );
              if (reported) {
                expectSameTextBoxes(
                  skeletonText.reportedLine,
                  await loaded('[data-slot="reported"]'),
                  'reported line',
                );
                expectSameTextBoxes(
                  skeletonText.reportedNote,
                  await loaded('[data-slot="reported-note"]'),
                  'reported note',
                );
              } else {
                expectSameTextBoxes(skeletonText.setNames, await loaded('legend'), 'set name');
                expectSameTextBoxes(skeletonText.boxLabels, await loaded('label'), 'box label');
                if (sets === 3) {
                  expectSameTextBoxes(
                    skeletonText.note,
                    await loaded('[data-slot="field-description"]'),
                    'set 3 note',
                  );
                }
              }
              if (oneLineLabel) {
                const [skeletonLabel] = skeletonText.label;
                const [loadedLabel] = await loaded('[data-slot="game-label"]');
                expect(skeletonLabel.height).toBeCloseTo(parseFloat(skeletonLabel.lineHeight), 1);
                expect(loadedLabel.height).toBeCloseTo(parseFloat(loadedLabel.lineHeight), 1);
              }
            },
          );
        });
      }
    }
  }
});

test.describe('Tournaments: the Roster card while the Report score panel loads', () => {
  const rosterTop = async (page: Page) =>
    (await page.locator('section[aria-labelledby="roster-heading"]').boundingBox())?.y;

  for (const width of [360, 1280]) {
    test(`at ${width}px the Roster card keeps its place when the form arrives, and when a reported game gives way to the empty state`, async ({
      page,
      browser,
    }) => {
      await withReportWorld(page, browser, {}, async (world) => {
        const { crabs, managePath } = world;
        await crabs.setViewportSize({ width, height: 900 });
        const held = await holdQueries(crabs, ['scoreReports:forTeam']);
        await crabs.goto(world.teamPath('Sand Crabs'));
        await expect(reportPanel(crabs).getByRole('status')).toHaveText('Loading the game.');
        await expect.poll(() => held.isHolding()).toBe(true);
        await interLoaded(crabs);
        const skeleton = await rosterTop(crabs);
        held.release();
        await expect(reportBox(crabs, 'Sand Crabs')).toBeVisible();
        expect(await rosterTop(crabs)).toBeCloseTo(skeleton ?? -1, 0);

        await reportBox(crabs, 'Sand Crabs').fill('21');
        await reportBox(crabs, 'Spike Squad').fill('18');
        await reportButton(crabs).click();
        await expect(reportPanel(crabs).locator('[data-slot="reported"]')).toBeVisible();

        await page.goto(managePath);
        await confirmButtons(gameOf(page, FIRST_SEMIFINAL)).click();
        await expect(savedStatus(gameOf(page, FIRST_SEMIFINAL), 'Report confirmed')).toBeVisible();
        await crabs.reload();
        await expect(reportPanel(crabs).locator('[data-slot="empty"]')).toBeVisible();
        const settled = await rosterTop(crabs);
        const heldAgain = await holdQueries(crabs, ['scoreReports:forTeam']);
        await crabs.reload();
        await expect(reportPanel(crabs).getByRole('status')).toHaveText('Loading the game.');
        await expect.poll(() => heldAgain.isHolding()).toBe(true);
        expect(await rosterTop(crabs)).toBeCloseTo(settled ?? -1, 0);
        heldAgain.release();
        await expect(reportPanel(crabs).locator('[data-slot="empty"]')).toBeVisible();
        expect(await rosterTop(crabs)).toBeCloseTo(settled ?? -1, 0);
      });
    });
  }
});

test.describe('Tournaments: the team page offline', () => {
  // The Home sidebar subscribes at load, before the team answers, and the page asks these three only after it does.
  const HELD = ['scoreReports:forTeam', 'teamInvites:listPending', 'teams:listForSeasonMember'];

  test('a captain whose Report score, pending invites, and teams have not answered sees three lines offline, then the form and both lists when the connection returns', async ({
    page,
    browser,
  }, testInfo) => {
    await withReportWorld(page, browser, {}, async (world) => {
      const { crabs } = world;
      const held = await holdSubscriptions(crabs, HELD);
      await crabs.goto(world.teamPath('Sand Crabs'));
      const pending = crabs.locator('section[aria-labelledby="pending-heading"]');
      const teams = crabs.locator('section[aria-labelledby="season-teams-heading"]');
      await expect(crabs.getByRole('heading', { level: 2, name: 'Roster' })).toBeVisible();
      await expect.poll(() => held.isHolding()).toBe(true);
      await expect(reportPanel(crabs).getByRole('status')).toHaveText('Loading the game.');

      await crabs.context().setOffline(true);
      await expect(reportPanel(crabs).getByRole('heading', { name: 'Report score' })).toBeVisible();
      await expect(reportPanel(crabs).locator('[data-slot="offline-line"]')).toHaveText(
        "The games to report show when you're connected.",
      );
      await expect(pending.getByRole('heading', { name: 'Pending invites' })).toBeVisible();
      await expect(pending.locator('[data-slot="offline-line"]')).toHaveText(
        "The pending invites show when you're connected.",
      );
      await expect(teams.getByRole('heading', { name: 'Teams in this tournament' })).toBeVisible();
      await expect(teams.locator('[data-slot="offline-line"]')).toHaveText(
        "The teams in this tournament show when you're connected.",
      );
      await expect(reportPanel(crabs).getByRole('status')).toHaveCount(0);
      await expect(pending.getByRole('status')).toHaveCount(0);
      await expect(teams.getByRole('status')).toHaveCount(0);
      await expect(crabs.getByRole('main').locator('[data-slot="skeleton"]')).toHaveCount(0);
      await expect(reportPanel(crabs).locator('[data-slot="skeleton-block"]')).toHaveCount(0);
      await expect(crabs.getByRole('heading', { level: 2, name: 'Roster' })).toBeVisible();
      await screenshot(crabs, testInfo, 'team-page-sections-offline-lines');
      await expectAccessible(crabs);

      await crabs.context().setOffline(false);
      held.release();
      await expect(reportBox(crabs, 'Sand Crabs')).toBeVisible();
      await expect(pending.getByText('No pending invites')).toBeVisible();
      await expect(teams.getByRole('link', { name: /^Sand Crabs/ })).toBeVisible();
      await expect(crabs.getByRole('main').locator('[data-slot="offline-line"]')).toHaveCount(0);
    });
  });
});

const SIX = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'];

const FIRST_TEAM_WINS: SeededResult = { score: { kind: 'sets', sets: [{ a: 21, b: 15 }] } };
const SECOND_TEAM_WINS: SeededResult = { score: { kind: 'sets', sets: [{ a: 15, b: 21 }] } };

test.describe('Tournaments: double elimination', () => {
  const detailsForm = (page: Page) => page.locator('#edit-details form');
  const choice = (page: Page, id: string) =>
    detailsForm(page).locator('label', { has: page.locator(`#${id}`) });
  const section = (page: Page, heading: string) =>
    rounds(page)
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

  async function chooseAndSave(page: Page, ids: readonly string[]) {
    for (const id of ids) await choice(page, id).click();
    await detailsForm(page)
      .getByRole('button', { name: /^Save changes/ })
      .click();
    await expect(detailsForm(page)).toContainText('Details saved.');
  }

  test('an organizer chooses Double elimination and Single game on the details, and the choices survive a reload', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(SIX), registration: 'closed' });
    await page.goto(managePath);
    await expect(page.locator('#bracket-type-single')).toBeChecked();
    await expect(page.locator('[data-slot="grand-final"]')).toHaveCount(0);
    await screenshot(page, testInfo, 'double-details-single');
    await expectAccessible(page);

    await choice(page, 'bracket-type-double').click();
    await expect(page.locator('#grand-final-ifNecessary')).toBeChecked();
    await expect(page.locator('#grand-final-description')).toHaveText(
      'When the losers’ bracket team wins the first game, a second game decides the tournament.',
    );
    await screenshot(page, testInfo, 'double-details-double');
    await expectAccessible(page);

    await chooseAndSave(page, ['grand-final-single']);
    await expectNoSidewaysScroll(page);
    await page.reload();
    await expect(page.locator('#bracket-type-double')).toBeChecked();
    await expect(page.locator('#grand-final-single')).toBeChecked();
    await expect(page.locator('#grand-final-description')).toHaveText(
      'The first game decides the tournament, whoever wins it.',
    );
  });

  test('creates a winners’ bracket, a losers’ bracket, and a grand final, and the bracket type is fixed from then on', async ({
    page,
  }, testInfo) => {
    const { managePath } = await adminOf(page, { teams: full(SIX), registration: 'closed' });
    await page.goto(managePath);
    await chooseAndSave(page, ['bracket-type-double']);
    await createBracket(page);
    await expect(
      panel(page).getByRole('status').filter({ hasText: 'Bracket created' }),
    ).toContainText('12 games in a winners’ bracket, a losers’ bracket, and a grand final.');
    await expect(rounds(page).locator('h4')).toHaveText([
      'Winners’ round 1',
      'Winners’ semifinals',
      'Winners’ final',
      'Losers’ round 1',
      'Losers’ round 2',
      'Losers’ round 3',
      'Losers’ final',
      'Grand final',
    ]);
    await expect(gameLabels(page)).toHaveText([
      'Game 1: Alpha v Bye',
      'Game 2: Delta v Echo',
      'Game 3: Bravo v Bye',
      'Game 4: Charlie v Foxtrot',
      'Game 1: Alpha v To be decided',
      'Game 2: Bravo v To be decided',
      'Game 1: To be decided v To be decided',
      'Game 1: To be decided v To be decided',
      'Game 1: To be decided v To be decided',
      'Game 1: To be decided v To be decided',
      'Game 1: To be decided v To be decided',
      'Game 1: To be decided v To be decided',
    ]);
    await screenshot(page, testInfo, 'double-bracket-created');
    await expectAccessible(page);

    await expect(page.locator('#bracket-type-single')).toHaveCount(0);
    await expect(detailsForm(page).locator('[data-slot="bracket-type"]')).toContainText(
      'Double elimination' + BRACKET_MESSAGES.bracketTypeLocked,
    );
    await expect(page.locator('#grand-final-ifNecessary')).toBeChecked();
  });

  test('a winners’ bracket loss puts the loser in the losers’ bracket, and the result is fixed once the loser has played', async ({
    page,
  }, testInfo) => {
    const { tenant, managePath } = await adminOf(page, {
      teams: full(SIX),
      registration: 'closed',
    });
    await page.goto(managePath);
    await chooseAndSave(page, ['bracket-type-double']);
    await createBracket(page);

    await seedResult(tenant, SLUG, { round: 1, slot: 2 }, FIRST_TEAM_WINS);
    await seedResult(tenant, SLUG, { round: 1, slot: 4 }, FIRST_TEAM_WINS);
    await page.reload();
    const losersGame = section(page, 'Losers’ round 1').locator('[data-game]');
    await expect(losersGame.locator('[data-slot="game-label"]')).toHaveText(
      'Game 1: Echo v Foxtrot',
    );

    const winnersGame = gameOf(page, 'Game 2: Delta v Echo');
    await expect(correctButton(winnersGame)).toBeVisible();
    await enterSet(losersGame, '21', '15');
    await expect(savedStatus(losersGame, 'Result saved')).toContainText(
      'Echo advances to the Losers’ round 2.',
    );
    await expect(section(page, 'Losers’ round 2').locator('[data-slot="game-label"]')).toHaveText(
      'Game 1: Echo v To be decided',
    );

    await page.reload();
    await expect(winnersGame.locator('[data-slot="locked"]')).toHaveText(
      'The loser has played in the losers’ bracket, so this result cannot change.',
    );
    await expect(correctButton(winnersGame)).toHaveCount(0);
    await expect(clearButton(winnersGame)).toHaveCount(0);
    await screenshot(page, testInfo, 'double-bracket-loser-played');
    await expectAccessible(page);
  });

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
    await expect(detailsForm(page).locator('[data-slot="grand-final"]')).toContainText(
      BRACKET_MESSAGES.grandFinalLocked,
    );
    await screenshot(page, testInfo, 'double-bracket-deciding-game');
    await expectAccessible(page);

    await enterSet(deciding, '21', '15');
    await expect(savedStatus(deciding, 'Result saved')).toContainText('Alpha wins the tournament.');
    await expect(panel(page).locator('[data-slot="winner"]')).toContainText('Winner: Alpha');
    await screenshot(page, testInfo, 'double-bracket-winner');
    await expectAccessible(page);
  });

  test('the details, the bracket, and the losers’ rounds do not scroll sideways at 320px', async ({
    page,
  }) => {
    const { tenant, managePath } = await adminOf(page, {
      teams: full(SIX),
      registration: 'closed',
    });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(managePath);
    await choice(page, 'bracket-type-double').click();
    await expectNoSidewaysScroll(page);
    await chooseAndSave(page, []);
    await createBracket(page);
    await expectNoSidewaysScroll(page);
    await seedResult(tenant, SLUG, { round: 1, slot: 2 }, FIRST_TEAM_WINS);
    await seedResult(tenant, SLUG, { round: 1, slot: 4 }, FIRST_TEAM_WINS);
    await page.reload();
    await expect(section(page, 'Losers’ round 1').locator('[data-slot="game-label"]')).toHaveText(
      'Game 1: Echo v Foxtrot',
    );
    await expectNoSidewaysScroll(page);
    await enterButton(section(page, 'Losers’ round 1').locator('[data-game]')).click();
    await expectNoSidewaysScroll(page);
  });
});

const LONG_NAMES = [
  'Supercalifragilistic-Beach-Volleyball-Club-Of-Corpus-Christi',
  'The Extraordinarily Long Named Sandbaggers Of Padre Island',
  'Gulf Coast Tide Pool Hustlers And Seaside Spikers Society',
  'Mustang Island Dunes Diggers And Dinkers Association Inc',
  'Port Aransas Ferry Landing Blockers And Setters League',
  'Rockport Fulton Oyster Reef Rotation Specialists Group',
];

test.describe('Tournaments: double elimination, beyond the criteria', () => {
  const detailsForm = (page: Page) => page.locator('#edit-details form');
  const choice = (page: Page, id: string) =>
    detailsForm(page).locator('label', { has: page.locator(`#${id}`) });
  const section = (page: Page, heading: string) =>
    rounds(page)
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: heading, exact: true }) });

  async function chooseAndSave(page: Page, ids: readonly string[]) {
    for (const id of ids) await choice(page, id).click();
    await detailsForm(page)
      .getByRole('button', { name: /^Save changes/ })
      .click();
    await expect(detailsForm(page)).toContainText('Details saved.');
  }

  test('team names of 60 characters in every losers’ bracket place do not scroll the page sideways at 320px', async ({
    page,
  }) => {
    const { tenant, managePath } = await adminOf(page, {
      teams: full(LONG_NAMES),
      registration: 'closed',
    });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(managePath);
    await chooseAndSave(page, ['bracket-type-double']);
    await createBracket(page);
    await seedResult(tenant, SLUG, { round: 1, slot: 2 }, FIRST_TEAM_WINS);
    await seedResult(tenant, SLUG, { round: 1, slot: 4 }, FIRST_TEAM_WINS);
    await seedResult(tenant, SLUG, { round: 2, slot: 1 }, FIRST_TEAM_WINS);
    await page.reload();
    await expect(
      section(page, 'Losers’ round 1').locator('[data-slot="game-label"]'),
    ).toContainText(LONG_NAMES[4]);
    await expectNoSidewaysScroll(page);
    await enterButton(section(page, 'Losers’ round 1').locator('[data-game]')).click();
    await expectNoSidewaysScroll(page);
  });

  test('recreating before any result keeps the bracket double, with the losers’ bracket and the grand final', async ({
    page,
  }) => {
    const { managePath } = await adminOf(page, { teams: full(SIX), registration: 'closed' });
    await page.goto(managePath);
    await chooseAndSave(page, ['bracket-type-double']);
    await createBracket(page);
    await move(page, 'Foxtrot', 'up').click();
    await expect(seedStatus(page)).toHaveText('Foxtrot moved up to seed 5 of 6.');
    await createButton(page).click();
    await page
      .getByRole('alertdialog', { name: 'Recreate the bracket?' })
      .getByRole('button', { name: 'Recreate bracket' })
      .click();
    await expect(
      panel(page).getByRole('status').filter({ hasText: 'Bracket recreated' }),
    ).toContainText('12 games in a winners’ bracket, a losers’ bracket, and a grand final.');
    await expect(gameLabels(page).nth(3)).toHaveText('Game 4: Charlie v Echo');
    await expect(rounds(page).locator('h4')).toHaveCount(8);
    await expect(rounds(page).locator('h4').last()).toHaveText('Grand final');
  });

  test('the public page lists the winners’ bracket, the losers’ bracket, and the grand final, and names the winner once the grand final is decided', async ({
    page,
  }) => {
    const { tenant, managePath } = await adminOf(page, {
      teams: full(SIX),
      registration: 'closed',
    });
    await page.goto(managePath);
    await chooseAndSave(page, ['bracket-type-double']);
    await createBracket(page);
    const publicPath = `/organizations/${tenant.slug}/tournaments/${SLUG}`;
    await page.goto(publicPath);
    await expect(page.locator('section#bracket h3')).toHaveText([
      'Winners’ bracket',
      'Losers’ bracket',
      'Grand final',
    ]);
    await expect(page.locator('section#bracket h4')).toHaveText([
      'Winners’ round 1',
      'Winners’ semifinals',
      'Winners’ final',
      'Losers’ round 1',
      'Losers’ round 2',
      'Losers’ round 3',
      'Losers’ final',
    ]);
    await expect(page.getByTestId('bracket-winner')).toHaveCount(0);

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
    await page.goto(publicPath);
    await expect(page.getByTestId('bracket-winner')).toHaveCount(0);
    await expect(page.getByTestId('bracket-game')).toHaveCount(13);
    await seedResult(tenant, SLUG, { stage: 'grandFinal', round: 2, slot: 1 }, FIRST_TEAM_WINS);
    await page.goto(publicPath);
    await expect(page.getByTestId('bracket-winner')).toHaveText('Winner: Alpha');
    await expect(page.locator('section#bracket h3')).toHaveCount(3);
  });

  test('copying a double tournament opens a draft with the same bracket type and grand final', async ({
    page,
  }) => {
    const { tenant, managePath } = await adminOf(page, {
      teams: full(SIX),
      registration: 'closed',
    });
    await page.goto(managePath);
    await chooseAndSave(page, ['bracket-type-double', 'grand-final-single']);
    await page.getByRole('link', { name: 'Copy to a new tournament' }).click();
    const createForm = page.locator('#create-tournament form');
    await page.locator('#start-date').fill('2031-06-12');
    await page.locator('#registration-deadline').fill('2031-06-05');
    await createForm.getByRole('button', { name: /^Create draft tournament/ }).click();
    await createForm.getByRole('link', { name: 'Open Labor Day Sand Slam' }).click();
    await expect(page).toHaveURL(`/app/organizations/${tenant.slug}/tournaments/${SLUG}-2`);
    await expect(page.locator('#bracket-type-double')).toBeChecked();
    await expect(page.locator('#grand-final-single')).toBeChecked();
  });
});
