import type { Page } from '@playwright/test';
import { axeScan, checkReflow, describeViolations, expectAccessible } from './support/a11y';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { seedBatch } from './support/seed-batch';
import { signUp } from './support/session';
import { dateFromToday, newTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE_SLUG = 'thursday-coed-2s';
const SEASON_SLUG = 'spring-open';
const COURTS = 'North Beach Sand Courts';

/** Four confirmed teams with two games of today and no result. */
async function seedSeason(adminEmail: string, captainEmail: string) {
  const { tenant, args } = newTenant({
    name: 'E2E Standings',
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
  const people = Array.from({ length: 7 }, () => newUser('Player'));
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
      { ...slugs, name: 'Driftline', captainEmail: emails[3], playerEmails: [emails[4]] },
      { ...slugs, name: 'Tide Pool', captainEmail: emails[5], playerEmails: [emails[6]] },
    ],
  });
  for (const [teamAName, teamBName, startTime] of [
    ['Shore Thing', 'Sandstorm', '18:00'],
    ['Driftline', 'Tide Pool', '19:00'],
  ]) {
    await convexRun('testing:seedPublishedGame', {
      organizationSlug: tenant.slug,
      ...slugs,
      teamAName,
      teamBName,
      date: dateFromToday(0),
      startTime,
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

/** The short headers show, and each column keeps its full label as its name. */
async function expectShortHeaders(page: Page): Promise<void> {
  const table = page.locator('section#standings table');
  await expect(table.locator('thead [aria-hidden="true"]')).toHaveText([
    '#',
    'P',
    'W',
    'L',
    'Win %',
    '+/-',
  ]);
  for (const name of ['Place', 'Played', 'Won', 'Lost', 'Win percentage', 'Point differential']) {
    await expect(table.getByRole('columnheader', { name, exact: true })).toBeVisible();
  }
}

async function expectAccessibleAtBothWidths(page: Page): Promise<void> {
  await expectAccessible(page);
  const phone = page.viewportSize()!;
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(describeViolations((await axeScan(page)).violations), 'axe at 1280px').toEqual([]);
  await page.setViewportSize(phone);
  expect(await checkReflow(page)).toMatchObject({ passed: true });
}

test('a confirmed result puts the season’s standings on its public page, and the team page leads to them', async ({
  page,
  browser,
}, testInfo) => {
  const admin = newUser('Admin');
  const captain = newUser('Captain');
  const captainContext = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  const publicContext = await browser.newContext({ baseURL, viewport: page.viewportSize() });
  try {
    const captainPage = await captainContext.newPage();
    const visitor = await publicContext.newPage();
    await Promise.all([signUp(page, admin), signUp(captainPage, captain)]);
    const { teamPage, managed, shown } = await seedSeason(admin.email, captain.email);
    const standings = visitor.locator('section#standings');
    const rows = standings.locator('tbody tr');

    await visitor.goto(`${shown}#standings`);
    await expect(standings).toContainText('Standings appear after the first result.');
    await expect(standings).toBeFocused();

    await test.step('the captain reports and the organizer confirms', async () => {
      await captainPage.goto(`${teamPage}#games`);
      const reported = gameAt(captainPage, 'games', '18:00');
      await reported.getByLabel('Shore Thing', { exact: true }).fill('21');
      await reported.getByLabel('Sandstorm', { exact: true }).fill('17');
      await reported.getByRole('button', { name: 'Report score' }).click();
      await expect(
        reported.getByRole('status').filter({ hasText: 'Score reported' }),
      ).toBeFocused();

      await page.goto(`${managed}#schedule`);
      const confirmed = gameAt(page, 'schedule', '18:00');
      await confirmed.getByRole('button', { name: /^Confirm/ }).click();
      await expect(
        confirmed.getByRole('status').filter({ hasText: 'Report confirmed' }),
      ).toBeFocused();
    });

    await test.step('the open public page shows the table without a reload', async () => {
      await expect(rows).toHaveText([
        /^1\s*Shore Thing\s*1\s*1\s*0\s*100%\s*\+4$/,
        /^2\s*Driftline\s*0\s*0\s*0\s*0%\s*0$/,
        /^2\s*Tide Pool\s*0\s*0\s*0\s*0%\s*0$/,
        /^4\s*Sandstorm\s*1\s*0\s*1\s*0%\s*-4$/,
      ]);
      await screenshot(visitor, testInfo, 'league-standings-public');
      await expectShortHeaders(visitor);
      await expectAccessibleAtBothWidths(visitor);
      const phone = visitor.viewportSize()!;
      await visitor.setViewportSize({ width: 1280, height: 720 });
      await expectShortHeaders(visitor);
      await visitor.setViewportSize(phone);
    });

    await test.step('one press on the team page lands on the table', async () => {
      const games = captainPage.locator('section#games');
      await expect(games).toContainText('1st of 4');
      await screenshot(captainPage, testInfo, 'league-standings-team-page');
      await games.getByRole('link', { name: 'See standings' }).click();
      await expect(captainPage).toHaveURL(`${shown}#standings`);
      await expect(captainPage.locator('section#standings')).toBeFocused();
      await expect(captainPage.locator('section#standings')).toBeInViewport();
    });
  } finally {
    await captainContext.close();
    await publicContext.close();
  }
});
