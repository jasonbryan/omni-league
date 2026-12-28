import type { Page } from '@playwright/test';
import { axeScan, checkReflow, describeViolations, expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { holdMutations } from './support/hold-mutations';
import { holdQueries } from './support/hold-queries';
import { screenshot } from './support/screenshot';
import { seedBatch } from './support/seed-batch';
import { signUp } from './support/session';
import { dateFromToday, newTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');
// The choice made after a score report is refused on purpose.
test.use({ expectedConvexErrors: ['seasons:setSetsPerGame'] });

const LEAGUE_SLUG = 'thursday-coed-2s';
const SEASON_SLUG = 'spring-open';
const COURTS = 'North Beach Sand Courts';

/** Three published games of today, by their start times. Sunburnt is one player short, so it is not confirmed. */
const GAMES = [
  { teamBName: 'Sandstorm', startTime: '18:00' },
  { teamBName: 'Sunburnt', startTime: '19:00' },
  { teamBName: 'Sandstorm', startTime: '20:00' },
];

async function seedPlayedSeason(adminEmail: string, captainEmail: string) {
  const { tenant, args } = newTenant({
    name: 'E2E Scores',
    locations: [{ name: COURTS, address: '1 Beach Road, Corpus Christi, TX 78412' }],
    leagues: [
      {
        name: 'Thursday Coed 2s',
        sport: 'beachVolleyball',
        locations: [COURTS],
        division: { gender: 'coed', playersPerSide: 2, level: 'bb', ageGroup: 'adult' },
      },
    ],
  });
  const slugs = { leagueSlug: LEAGUE_SLUG, seasonSlug: SEASON_SLUG };
  const people = Array.from({ length: 4 }, () => newUser('Player'));
  const emails = people.map(({ email }) => email);
  const { teamIds } = await seedBatch({
    tenant: args,
    memberships: [{ email: adminEmail, role: 'orgAdmin' }],
    accounts: people,
    seasons: [
      {
        leagueSlug: LEAGUE_SLUG,
        name: 'Spring Open',
        slug: SEASON_SLUG,
        startDate: dateFromToday(1),
        endDate: dateFromToday(60),
        playersPerSide: 2,
      },
    ],
    teams: [
      { ...slugs, name: 'Shore Thing', captainEmail, playerEmails: [emails[0]] },
      { ...slugs, name: 'Sandstorm', captainEmail: emails[1], playerEmails: [emails[2]] },
      { ...slugs, name: 'Sunburnt', captainEmail: emails[3] },
    ],
  });
  for (const game of GAMES) {
    await convexRun('testing:seedPublishedGame', {
      organizationSlug: tenant.slug,
      ...slugs,
      teamAName: 'Shore Thing',
      date: dateFromToday(0),
      ...game,
    });
  }
  const season = `leagues/${LEAGUE_SLUG}/seasons/${SEASON_SLUG}`;
  return {
    teamPage: `/app/teams/${teamIds[0]}`,
    managed: `/app${tenant.path}/${season}`,
    shown: `${tenant.path}/${season}`,
  };
}

const gameAt = (page: Page, section: 'games' | 'schedule', time: string) =>
  page
    .locator(`section#${section} [data-slot="game"]`)
    .filter({ has: page.locator(`time[datetime="${time}"]`) });

async function expectAccessibleAtBothWidths(page: Page): Promise<void> {
  await expectAccessible(page);
  const phone = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(describeViolations((await axeScan(page)).violations), 'axe at 1280px').toEqual([]);
  await page.setViewportSize(phone);
  expect(await checkReflow(page)).toMatchObject({ passed: true });
}

const LOCKED_TEXT = 'Sets per game cannot change once a game has a score report or a result.';

const setsControl = (page: Page) => page.locator('app-season-sets-per-game');

test('a captain reports a score, the organizer confirms it, and the public schedule shows the result', async ({
  page,
  browser,
}, testInfo) => {
  test.slow(); // four pages of three people, each scanned at both widths: over 30 s on a loaded runner
  const admin = newUser('Admin');
  const captain = newUser('Captain');
  const captainContext = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  const publicContext = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  try {
    const captainPage = await captainContext.newPage();
    const visitor = await publicContext.newPage();
    await Promise.all([signUp(page, admin), signUp(captainPage, captain)]);
    const { teamPage, managed, shown } = await seedPlayedSeason(admin.email, captain.email);
    const publicResults = visitor.locator('section#schedule [data-slot="game-result"]');
    const heldSave = await holdMutations(page);
    // A second organizer tab, which does not hear of the captain's report before it acts.
    const stale = await page.context().newPage();
    const heldView = await holdQueries(stale, ['seasons:getOrganizerView'], {
      holdFromStart: false,
    });

    await test.step('the organizer sets three sets, holds an arrow key off, and takes it back', async () => {
      await page.goto(`${managed}#schedule`);
      const sets = setsControl(page);
      const three = sets.getByRole('radio', { name: '3 sets' });
      await expect(three).not.toBeChecked();
      heldSave.hold();
      await sets.getByText('3 sets', { exact: true }).click();
      await expect(sets.getByRole('status')).toHaveText('Saving…');
      await expect(three).toHaveAttribute('aria-disabled', 'true');
      await three.focus();
      await page.keyboard.press('ArrowLeft');
      await expect(three).toBeChecked();
      await expect(three).toBeFocused();
      heldSave.release();
      await expect(sets.getByRole('status')).toContainText('Sets per game saved.');
      await expect(three).toBeChecked();
      await sets.getByRole('button', { name: 'Undo' }).click();
      const restored = sets.getByRole('status').filter({ hasText: 'Sets per game restored.' });
      await expect(restored.locator('[tabindex="-1"]')).toBeFocused();
      await expect(sets.getByRole('radio', { name: '1 set' })).toBeChecked();
      await screenshot(page, testInfo, 'league-sets-per-game');
      await expectAccessibleAtBothWidths(page);
      await stale.goto(`${managed}#schedule`);
      await expect(setsControl(stale).getByRole('radio', { name: '1 set' })).toBeChecked();
      heldView.holdNextAnswer();
    });

    await test.step('the captain reports a score, and not one of a team that is not confirmed', async () => {
      await captainPage.goto(`${teamPage}#games`);
      await expect(captainPage.locator('section#games')).toBeFocused();
      const waiting = gameAt(captainPage, 'games', '19:00');
      await expect(waiting).toContainText('Scores can be reported once Sunburnt is confirmed.');
      await expect(waiting.getByRole('button')).toHaveCount(0);

      const reported = gameAt(captainPage, 'games', '18:00');
      await reported.getByLabel('Shore Thing', { exact: true }).fill('21');
      await reported.getByLabel('Sandstorm', { exact: true }).fill('18');
      await reported.getByRole('button', { name: 'Report score' }).click();
      const status = reported.getByRole('status').filter({ hasText: 'Score reported' });
      await expect(status).toBeFocused();
      await expect(status).toContainText(
        'The organizer confirms it before it counts in the standings.',
      );
      await expect(reported.locator('[data-slot="reported"]')).toHaveText(
        'Your report: Shore Thing 21–18 Sandstorm.',
      );
      await expect(
        gameAt(captainPage, 'games', '20:00').getByRole('button', { name: 'Report score' }),
      ).toBeVisible();
      await screenshot(captainPage, testInfo, 'league-score-reported');
      await expectAccessibleAtBothWidths(captainPage);
    });

    await test.step('a choice made after the report is refused, and the value shows locked', async () => {
      await expect.poll(heldView.isHolding).toBe(true);
      const sets = setsControl(stale);
      await sets.getByText('3 sets', { exact: true }).click();
      const refused = sets.getByRole('alert');
      await expect(refused).toHaveText(LOCKED_TEXT);
      await expect(refused).toBeFocused();
      await expect(sets.getByRole('radio', { name: '1 set' })).toBeChecked();
      await screenshot(stale, testInfo, 'league-sets-per-game-refused');
      await expectAccessibleAtBothWidths(stale);
      heldView.release();
      await expect(sets.getByRole('radio')).toHaveCount(0);
      await expect(sets.locator('[data-slot="sets-per-game"]')).toContainText('1 set');
      await stale.close();
    });

    await test.step('a visitor sees no result for a report', async () => {
      await visitor.goto(`${shown}#schedule`);
      await expect(visitor.locator('section#schedule').getByRole('listitem')).toHaveCount(3);
      await expect(publicResults).toHaveCount(0);
    });

    await test.step('the organizer enters one result, waits on another, and confirms the report', async () => {
      await page.goto(`${managed}#schedule`);
      await expect(setsControl(page).getByRole('radio')).toHaveCount(0);
      await expect(setsControl(page)).toContainText(LOCKED_TEXT);
      const waiting = gameAt(page, 'schedule', '19:00');
      await expect(waiting).toContainText('Waiting on Sunburnt: not confirmed');
      await expect(waiting.getByRole('button', { name: /^(Confirm|Enter|Correct)/ })).toHaveCount(
        0,
      );

      const entered = gameAt(page, 'schedule', '20:00');
      await entered.getByRole('button', { name: /^Enter result/ }).click();
      await entered.getByLabel('Shore Thing', { exact: true }).fill('19');
      await entered.getByLabel('Sandstorm', { exact: true }).fill('21');
      await entered.getByRole('button', { name: 'Save result' }).click();
      await expect(entered.getByRole('status').filter({ hasText: 'Result saved' })).toBeFocused();
      await expect(entered.locator('[data-slot="game-result"]')).toHaveText(
        'Shore Thing 19–21 Sandstorm. Sandstorm won.',
      );

      const reported = gameAt(page, 'schedule', '18:00');
      await expect(reported).toContainText('Shore Thing reported Shore Thing 21–18 Sandstorm.');
      await expect(reported.getByRole('button', { name: /^Correct score/ })).toBeVisible();
      await screenshot(page, testInfo, 'league-score-to-confirm');
      await expectAccessibleAtBothWidths(page);

      await reported.getByRole('button', { name: /^Confirm/ }).click();
      const confirmed = reported.getByRole('status').filter({ hasText: 'Report confirmed' });
      await expect(confirmed).toBeFocused();
      await expect(confirmed).toContainText('Shore Thing won.');
      await screenshot(page, testInfo, 'league-score-confirmed');
    });

    await test.step('the captain records who played, and the organizer reads it on the schedule', async () => {
      const played = gameAt(captainPage, 'games', '18:00');
      await played.getByRole('button', { name: /^Stat lines/ }).click();
      await expect(played.getByText('No stat lines yet.')).toHaveCount(2);
      await played.getByRole('button', { name: 'Edit stat lines of Shore Thing' }).click();
      await played.getByRole('checkbox').first().click();
      await played.getByLabel('Aces', { exact: true }).fill('2');
      await played.getByLabel('Kills', { exact: true }).fill('5');
      await screenshot(captainPage, testInfo, 'league-stat-lines-form');
      await expectAccessibleAtBothWidths(captainPage);
      await played.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(
        played.getByRole('status').filter({ hasText: 'Stat lines saved.' }),
      ).toBeVisible();
      const saved = played.locator('[data-slot="stat-lines"] tbody tr');
      await expect(saved.getByRole('cell')).toHaveText(['2', '5', '0', '0']);

      const managedGame = gameAt(page, 'schedule', '18:00');
      await managedGame.getByRole('button', { name: /^Stat lines/ }).click();
      const read = managedGame.locator('[data-slot="stat-lines"] tbody tr');
      await expect(read.getByRole('cell')).toHaveText(['2', '5', '0', '0']);
      await screenshot(page, testInfo, 'league-stat-lines-schedule');
      await expectAccessibleAtBothWidths(page);
    });

    await test.step('the visitor and the captain see the results', async () => {
      await visitor.reload();
      await expect(publicResults).toHaveText(['21–18. Shore Thing won.', '19–21. Sandstorm won.']);
      await screenshot(visitor, testInfo, 'league-score-public');
      await expectAccessibleAtBothWidths(visitor);
      await expect(
        gameAt(captainPage, 'games', '18:00').locator('[data-slot="game-result"]'),
      ).toHaveText('21–18. Shore Thing won.');
    });
  } finally {
    await captainContext.close();
    await publicContext.close();
  }
});
