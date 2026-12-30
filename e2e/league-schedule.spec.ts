import type { Page } from '@playwright/test';
import { formatGameDate, formatGameDay } from '../convex/lib/leagueGameInput';
import {
  axeScan,
  checkReflow,
  describeViolations,
  expectAccessible,
  expectPanelAccessible,
} from './support/a11y';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { gotoHydrated } from './support/hydrated';
import { fetchRawHtml } from './support/raw-html';
import { screenshot } from './support/screenshot';
import { seedBatch } from './support/seed-batch';
import { otherUser, signUp } from './support/session';
import { dateFromToday, newTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE_SLUG = 'thursday-coed-2s';
const SEASON_SLUG = 'spring-open';
const FIRST_DATE = dateFromToday(3);
const HELD_DATE = dateFromToday(10);
const COURTS = 'North Beach Sand Courts';

/** Unless its roster is full, Sunburnt is one player short, so it is not confirmed. */
async function seedSeason(adminEmail: string, { fullRosters = false } = {}) {
  const { tenant, args } = newTenant({
    name: 'E2E Schedule',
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
  const people = Array.from({ length: 6 }, () => newUser('Player'));
  const emails = people.map(({ email }) => email);
  await seedBatch({
    tenant: args,
    memberships: [{ email: adminEmail, role: 'admin' }],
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
      { ...slugs, name: 'Shore Thing', captainEmail: emails[0], playerEmails: [emails[1]] },
      { ...slugs, name: 'Sandstorm', captainEmail: emails[2], playerEmails: [emails[3]] },
      {
        ...slugs,
        name: 'Sunburnt',
        captainEmail: emails[4],
        ...(fullRosters && { playerEmails: [emails[5]] }),
      },
    ],
  });
  const season = `leagues/${LEAGUE_SLUG}/seasons/${SEASON_SLUG}`;
  return { managed: `/app${tenant.path}/${season}`, shown: `${tenant.path}/${season}` };
}

const schedule = (page: Page) => page.locator('section#schedule');
const games = (page: Page) => schedule(page).locator('[data-slot="game"]');
const form = (page: Page) => page.locator('#game-form');
const generator = (page: Page) => page.locator('#generate-form');
const closeButton = (page: Page) => page.getByRole('button', { name: 'Close', exact: true });
const scheduleStatus = (page: Page) => schedule(page).locator('[data-slot="schedule-status"]');
const formStatus = (page: Page) => form(page).locator('[data-slot="game-status"]');

async function choose(page: Page, label: string, name: string): Promise<void> {
  await form(page).getByLabel(label).click();
  await page.getByRole('option', { name, exact: true }).click();
  // A list that is still closing would be found by the next choice too.
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(form(page).getByLabel(label)).toHaveText(name);
}

const runningAnimations = () =>
  document
    .getAnimations()
    .filter(
      ({ effect, playState }) =>
        playState === 'running' && effect?.getComputedTiming().endTime !== Infinity,
    ).length;

/** `scan` runs at the phone's size, then axe alone at 1280px. */
async function expectAccessibleAtBothWidths(
  page: Page,
  scan: (page: Page) => Promise<void> = expectAccessible,
): Promise<void> {
  // A button that appears with the games fades in, and axe would read its colours part of the way.
  await expect.poll(() => page.evaluate(runningAnimations)).toBe(0);
  await scan(page);
  const phone = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => page.evaluate(runningAnimations)).toBe(0);
  expect(describeViolations((await axeScan(page)).violations), 'axe at 1280px').toEqual([]);
  await page.setViewportSize(phone);
}

test('an organizer builds a schedule, corrects a game, and publishes it, and a visitor sees the published games', async ({
  page,
  request,
  consoleGuard,
}, testInfo) => {
  const admin = newUser('Admin');
  await signUp(page, admin);
  const { managed, shown } = await seedSeason(admin.email);

  await page.goto(`${managed}#add-game`);
  await expect(schedule(page)).toContainText(
    'No games yet. Generate a round robin, or add games one at a time. Nobody sees them until you publish the schedule.',
  );
  await expect(form(page).getByRole('heading', { name: 'Add a game' })).toBeVisible();
  await expect(form(page).getByLabel('Team A')).toBeFocused();
  await expect(form(page).getByLabel('Location')).toHaveText(COURTS);

  await test.step('add a game with an error put right, then a second for another team', async () => {
    await choose(page, 'Team A', 'Shore Thing');
    await choose(page, 'Team B', 'Shore Thing');
    await form(page).getByLabel('Date').fill(dateFromToday(-1));
    await form(page).getByLabel('Start time').fill('18:00');
    await form(page).getByLabel('Location').focus();
    await expect(form(page)).toContainText('Choose two different teams.');
    await expect(form(page)).toContainText('Choose today or a later date.');
    await expectAccessibleAtBothWidths(page, expectPanelAccessible);
    await screenshot(page, testInfo, 'schedule-form-error');

    await choose(page, 'Team B', 'Sandstorm');
    await form(page).getByLabel('Date').fill(FIRST_DATE);
    await form(page).getByRole('button', { name: 'Add game' }).click();
    await expect(formStatus(page)).toHaveText('Game added. Add another, or publish the schedule.');
    await expect(form(page).getByLabel('Team A')).toBeFocused();

    await choose(page, 'Team A', 'Shore Thing');
    await choose(page, 'Team B', 'Sunburnt');
    await form(page).getByLabel('Date').fill(HELD_DATE);
    await form(page).getByRole('button', { name: 'Add game' }).click();
    await expect(games(page)).toHaveCount(2);
    await expect(games(page).nth(1)).toContainText('Not confirmed');
    await closeButton(page).click();
    await expect(form(page)).toHaveCount(0);
    await expect(schedule(page).getByRole('link', { name: 'Add a game' })).toBeFocused();
  });

  await test.step('change a game and undo it', async () => {
    await games(page).first().getByRole('button', { name: /^Edit/ }).click();
    await expect(
      form(page).getByRole('heading', { name: /^Edit Shore Thing v Sandstorm/ }),
    ).toBeVisible();
    await expect(form(page).getByLabel('Team A')).toBeFocused();
    await form(page).getByLabel('Start time').fill('19:30');
    await form(page).getByRole('button', { name: 'Save game' }).click();
    await expect(form(page)).toHaveCount(0);
    await expect(scheduleStatus(page)).toContainText('Game changed.');
    await expect(scheduleStatus(page).locator('[tabindex="-1"]')).toBeFocused();
    await expect(scheduleStatus(page).getByRole('button', { name: 'Undo' })).toBeInViewport();
    await expect(games(page).first()).toContainText('7:30 PM');
    await scheduleStatus(page).getByRole('button', { name: 'Undo' }).click();
    await expect(scheduleStatus(page)).toHaveText('Earlier details restored.');
    await expect(games(page).first()).toContainText('6:00 PM');
  });

  await test.step('publish, with one game held for a team', async () => {
    await schedule(page).getByRole('button', { name: 'Publish schedule (1)' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('heading')).toHaveText('Publish 1 game?');
    await expect(dialog).toContainText(
      'Players and visitors will see it. 1 game stays a draft until Sunburnt is confirmed.',
    );
    await dialog.getByRole('button', { name: 'Publish' }).click();
    await expect(scheduleStatus(page)).toHaveText('1 game published.');
    await expect(games(page).first()).toContainText('Published');
    await expect(games(page).nth(1)).toContainText('Draft');
    await expect(schedule(page)).toContainText('No draft game can be published yet');
    await expectAccessibleAtBothWidths(page);
    await screenshot(page, testInfo, 'schedule-published');
  });

  await test.step('a visitor lands on the published schedule', async () => {
    const { html } = await fetchRawHtml(request, shown);
    expect(html).toContain(formatGameDay(FIRST_DATE));
    expect(html).not.toContain(formatGameDay(HELD_DATE));

    await gotoHydrated(page, consoleGuard, `${shown}#schedule`);
    await expect(schedule(page)).toBeFocused();
    await expect(schedule(page).getByRole('heading', { level: 3 })).toHaveText([
      formatGameDay(FIRST_DATE),
    ]);
    await expect(schedule(page).getByRole('listitem')).toHaveCount(1);
    await expect(schedule(page).getByRole('listitem')).toContainText('Shore Thing v Sandstorm');
    await expect(schedule(page).getByRole('listitem')).toContainText('6:00 PM');
    await expectAccessibleAtBothWidths(page);
    expect(await checkReflow(page)).toMatchObject({ passed: true });
    await screenshot(page, testInfo, 'schedule-public');
  });

  await test.step('a published game is deleted only after a question', async () => {
    await page.goto(`${managed}#schedule`);
    await expect(schedule(page)).toBeFocused();
    await games(page)
      .first()
      .getByRole('button', { name: /^Delete/ })
      .click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('heading')).toHaveText(
      `Delete the game on ${formatGameDate(FIRST_DATE)}?`,
    );
    await dialog.getByRole('button', { name: 'Delete game' }).click();
    await expect(scheduleStatus(page)).toHaveText('Game deleted.');
    await expect(games(page)).toHaveCount(1);
  });
});

test('an organizer generates a round robin, undoes it, makes it again, and publishes it for a visitor', async ({
  page,
  consoleGuard,
}, testInfo) => {
  const admin = newUser('Admin');
  await signUp(page, admin);
  const { managed, shown } = await seedSeason(admin.email, { fullRosters: true });
  const make = () => generator(page).getByRole('button', { name: 'Make 3 draft games' });

  await test.step('enter a start time and see the games before they are made', async () => {
    await page.goto(`${managed}#generate-games`);
    await expect(generator(page).locator('#generate-weekdays button').first()).toBeFocused();
    await generator(page).getByLabel('Start time 1').fill('18:00');
    await expect(generator(page).locator('[data-slot="generate-summary"]')).toContainText(
      '3 games on 3 game days',
    );
    await generator(page).getByRole('button', { name: 'Show all 3 games' }).click();
    await expect(generator(page).getByRole('listitem')).toHaveCount(3);
    await expect(games(page)).toHaveCount(0);
    await expectAccessibleAtBothWidths(page, expectPanelAccessible);
    await screenshot(page, testInfo, 'schedule-generate');
  });

  await test.step('make the games, undo, and make them again', async () => {
    await make().click();
    await expect(scheduleStatus(page)).toContainText(
      '3 draft games made. Check them, then publish the schedule.',
    );
    await expect(games(page)).toHaveCount(3);
    await expect(generator(page)).toHaveCount(0);
    await expectAccessibleAtBothWidths(page);
    await screenshot(page, testInfo, 'schedule-generated');

    await scheduleStatus(page).getByRole('button', { name: 'Undo' }).click();
    await expect(scheduleStatus(page)).toHaveText('3 draft games removed.');
    await expect(games(page)).toHaveCount(0);
    await expect(generator(page)).toHaveCount(0);
    await schedule(page).getByRole('link', { name: 'Generate games' }).click();
    await expect(generator(page).getByLabel('Start time 1')).toHaveValue('18:00');
    await make().click();
    await expect(games(page)).toHaveCount(3);
  });

  await test.step('publish them, and a visitor sees them', async () => {
    await schedule(page).getByRole('button', { name: 'Publish schedule (3)' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();
    await expect(scheduleStatus(page)).toHaveText('3 games published.');

    await gotoHydrated(page, consoleGuard, `${shown}#schedule`);
    await expect(schedule(page).getByRole('listitem')).toHaveCount(3);
  });
});

test('someone invited to run one season accepts, lands on that season, and publishes its schedule, but can’t open its league', async ({
  page,
  browser,
}, testInfo) => {
  const admin = newUser('Admin');
  const manager = newUser('Manager');
  const [managerPage] = await Promise.all([otherUser(browser, manager), signUp(page, admin)]);
  try {
    const { managed } = await seedSeason(admin.email, { fullRosters: true });
    const [organization] = managed.split('/leagues/');

    const link = await test.step('an admin invites them to the season alone', async () => {
      await page.goto(`${organization}/staff`);
      await page.getByRole('main').getByRole('button', { name: 'Invite staff' }).click();
      await page.locator('#email').fill(manager.email);
      await page.getByRole('button', { name: 'Only some seasons of Thursday Coed 2s' }).click();
      const seasons = page.getByRole('group', { name: 'Seasons of Thursday Coed 2s' });
      await seasons.getByRole('checkbox', { name: 'Spring Open' }).click();
      await expectAccessibleAtBothWidths(page, expectPanelAccessible);
      await screenshot(page, testInfo, 'season-manager-picker');
      await page.getByRole('button', { name: /^Create invite link/ }).click();
      await expect(page.locator('#pending-list > li')).toContainText(
        'Manager for Spring Open · Thursday Coed 2s',
      );
      return page.locator('#invite-link').inputValue();
    });

    await test.step('they accept, and the invite opens the season', async () => {
      await managerPage.goto(link);
      const main = managerPage.getByRole('main');
      await main.getByRole('button', { name: 'Accept invite' }).click();
      await expect(main).toContainText('You’re a manager for Spring Open · Thursday Coed 2s.');
      await expectAccessible(managerPage);
      await screenshot(managerPage, testInfo, 'season-manager-accepted');
      await main.getByRole('link', { name: 'Open Spring Open' }).click();
      await expect(managerPage).toHaveURL(managed);
      await expect(main.getByRole('heading', { level: 1 })).toContainText('Spring Open');
      await expectAccessible(managerPage);
      await screenshot(managerPage, testInfo, 'season-manager-season');
    });

    await test.step('they make games and publish them', async () => {
      await schedule(managerPage).getByRole('link', { name: 'Generate games' }).click();
      await generator(managerPage).getByLabel('Start time 1').fill('18:00');
      await generator(managerPage).getByRole('button', { name: 'Make 3 draft games' }).click();
      await schedule(managerPage).getByRole('button', { name: 'Publish schedule (3)' }).click();
      await managerPage.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();
      await expect(scheduleStatus(managerPage)).toHaveText('3 games published.');
    });

    await test.step('the league stays closed to them', async () => {
      await managerPage.goto(`${organization}/leagues/${LEAGUE_SLUG}`);
      await expect(
        managerPage.getByRole('heading', { level: 1, name: 'You can’t manage this league' }),
      ).toBeVisible();
    });
  } finally {
    await managerPage.context().close();
  }
});
