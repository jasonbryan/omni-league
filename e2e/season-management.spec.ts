import type { Browser, Page } from '@playwright/test';
import { axeScan, describeViolations, expectAccessible, tabKey } from './support/a11y';
import { expectBadges, SIGNED_IN_BADGE_HEIGHT } from './support/badges';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { seedBatch, type SeedBatch } from './support/seed-batch';
import { otherUser, signUp } from './support/session';
import { dateFromToday, newTenant, type Tenant } from './support/tenant';
import { newUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const OTHER_LEAGUE_SLUG = 'thursday-coed-2s';
const SUMMER = 'summer-open';
const DRAFT = 'fall-draft';
const EMPTY = 'spring-open';
const OTHER_SEASON = 'thursday-only';
const DAY = 24 * 60 * 60 * 1000;

const main = (page: Page) => page.getByRole('main');
const teamRows = (page: Page) => page.locator('#teams-list > li');
const freeAgentRows = (page: Page) => page.locator('#free-agents-list > li');

const SEASON_DATES = {
  startDate: dateFromToday(40),
  endDate: dateFromToday(100),
  registrationDeadline: dateFromToday(20),
};

function leagues(): { tenant: Tenant; batch: SeedBatch } {
  const { tenant, args } = newTenant({
    name: 'E2E Season Teams',
    locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [
      {
        name: LEAGUE,
        sport: 'beachVolleyball',
        locations: ['Alpha Beach'],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
      {
        name: 'Thursday Coed 2s',
        sport: 'beachVolleyball',
        locations: ['Alpha Beach'],
        division: { gender: 'coed', playersPerSide: 2, level: 'bb', ageGroup: 'adult' },
      },
    ],
  });
  const seasons = [
    { leagueSlug: LEAGUE_SLUG, name: 'Summer Open', slug: SUMMER, ...SEASON_DATES },
    { leagueSlug: LEAGUE_SLUG, name: 'Spring Open', slug: EMPTY, ...SEASON_DATES },
    {
      leagueSlug: LEAGUE_SLUG,
      name: 'Fall Draft',
      slug: DRAFT,
      ...SEASON_DATES,
      status: 'draft' as const,
    },
    { leagueSlug: OTHER_LEAGUE_SLUG, name: 'Thursday Only', slug: OTHER_SEASON, ...SEASON_DATES },
  ];
  return { tenant, batch: { tenant: args, seasons } };
}

interface Season {
  captains: TestUser[];
  freeAgents: TestUser[];
  batch: SeedBatch;
}

const SUMMER_TEAMS = ['Block Party', 'Dig Deep', 'Sand Sharks'];

/** `captains` have signed up in a browser; the other people never sign in, so they are accounts. */
function summer(captains: TestUser[] = []): Season {
  const all = [
    ...captains,
    ...Array.from({ length: 3 - captains.length }, () => newUser('Captain')),
  ];
  const players = Array.from({ length: 7 }, () => newUser('Player'));
  const freeAgents = [newUser('First'), newUser('Second')];
  const slugs = { leagueSlug: LEAGUE_SLUG, seasonSlug: SUMMER };
  const rosters = [players.slice(0, 3), players.slice(3, 4), players.slice(4, 7)];
  return {
    captains: all,
    freeAgents,
    batch: {
      accounts: [...all.slice(captains.length), ...players, ...freeAgents],
      teams: SUMMER_TEAMS.map((name, i) => ({
        ...slugs,
        name,
        captainEmail: all[i].email,
        playerEmails: rosters[i].map((player) => player.email),
        ...(name === 'Dig Deep' && {
          invites: [{ email: 'pending@example.com', expiresAt: Date.now() + 14 * DAY }],
        }),
      })),
      freeAgents: freeAgents.map(({ email }) => ({ ...slugs, email })),
    },
  };
}

const teamIdsByName = (teamIds: string[]): Record<string, string> =>
  Object.fromEntries(SUMMER_TEAMS.map((name, i) => [name, teamIds[i]]));

async function asOrgAdmin(
  page: Page,
  ...extra: SeedBatch[]
): Promise<{ tenant: Tenant; teamIds: string[] }> {
  const admin = newUser('Admin');
  await signUp(page, admin);
  return seedForOrgAdmin(admin, ...extra);
}

/** `admin` has signed up in a browser. */
async function seedForOrgAdmin(
  admin: TestUser,
  ...extra: SeedBatch[]
): Promise<{ tenant: Tenant; teamIds: string[] }> {
  const { tenant, batch } = leagues();
  const { teamIds } = await seedBatch(
    batch,
    { memberships: [{ email: admin.email, role: 'orgAdmin' }] },
    ...extra,
  );
  return { tenant, teamIds };
}

const seasonPath = (tenant: Tenant, season: string, league = LEAGUE_SLUG) =>
  `/app/organizations/${tenant.slug}/leagues/${league}/seasons/${season}`;

test.describe('Season management: an org admin', () => {
  test('opens a season from the league page and sees its teams and its waiting free agents, oldest first', async ({
    page,
  }, testInfo) => {
    const { freeAgents, batch } = summer();
    const { tenant } = await asOrgAdmin(page, batch);
    await page.goto(`/app/organizations/${tenant.slug}/leagues/${LEAGUE_SLUG}`);
    await page.locator('#seasons-list').getByRole('link', { name: 'Summer Open' }).click();
    await expect(page).toHaveURL(seasonPath(tenant, SUMMER));
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Summer Open');
    await expect(page).toHaveTitle(`Summer Open | ${LEAGUE} | Omni League`);

    await expect(page.getByTestId('team-count')).toHaveText('3');
    await expect(page.getByTestId('free-agent-count')).toHaveText('2');
    await expect(teamRows(page).locator('h3')).toHaveText([
      'Block Party',
      'Dig Deep',
      'Sand Sharks',
    ]);
    const dig = teamRows(page).filter({ hasText: 'Dig Deep' });
    await expect(dig).toContainText('Captain: E2E Captain');
    await expect(dig.locator('[data-slot="roster"]')).toHaveText('2 of 4 players · 2 more needed');
    await expect(dig.locator('[data-slot="invites"]')).toHaveText('1 pending invite');
    await expect(dig.getByText('Below minimum')).toBeVisible();
    await expect(teamRows(page).getByText('Below minimum')).toHaveCount(1);
    await expectBadges(main(page).locator('[data-slot="badge"]'), SIGNED_IN_BADGE_HEIGHT);
    await expect(dig.locator('[data-slot="badge"]')).toHaveAttribute(
      'data-variant',
      'outline-destructive',
    );
    await expect(
      teamRows(page).filter({ hasText: 'Block Party' }).locator('[data-slot="roster"]'),
    ).toHaveText('4 of 4 players');

    await expect(freeAgentRows(page).locator('h3')).toHaveText(freeAgents.map((u) => u.name));
    await expect(freeAgentRows(page).first().getByRole('link')).toHaveAttribute(
      'href',
      `mailto:${freeAgents[0].email}`,
    );
    await expect(freeAgentRows(page).first()).toContainText('Registered');
    await expectAccessible(page);
    await screenshot(page, testInfo, '134-season-populated');

    await dig.getByRole('link', { name: 'Dig Deep' }).click();
    await expect(main(page).getByRole('heading', { level: 1, name: 'Dig Deep' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create invite link' })).toBeVisible();
  });
});

const placeDialog = (page: Page) => page.getByRole('dialog');

async function placeAsOrgAdmin(page: Page, browser: Browser) {
  const admin = newUser('Admin');
  const waiting = newUser('Waiting');
  const [waitingPage] = await Promise.all([otherUser(browser, waiting), signUp(page, admin)]);
  const { tenant, teamIds } = await seedForOrgAdmin(admin, summer().batch, {
    freeAgents: [{ leagueSlug: LEAGUE_SLUG, seasonSlug: SUMMER, email: waiting.email }],
  });
  return { tenant, teamIds: teamIdsByName(teamIds), waiting, waitingPage };
}

test.describe('Season management: placing a free agent', () => {
  test('an org admin places a waiting free agent on a team below the minimum; the free agent sees the team and opens it', async ({
    page,
    browser,
  }, testInfo) => {
    const { tenant, teamIds, waiting, waitingPage } = await placeAsOrgAdmin(page, browser);
    try {
      await page.goto(seasonPath(tenant, SUMMER));
      await expect(freeAgentRows(page)).toHaveCount(3);
      await expect(page.getByTestId('free-agent-count')).toHaveText('3');
      const row = freeAgentRows(page).filter({ hasText: waiting.name });
      const open = row.getByRole('button', { name: `Place on team: ${waiting.name}` });
      await expect(open).toHaveAttribute('aria-haspopup', 'dialog');
      await open.click();

      const dialog = placeDialog(page);
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole('heading', { name: `Place ${waiting.name} on a team` }),
      ).toBeVisible();
      await expect(dialog.getByRole('radiogroup', { name: 'Team' }).getByRole('radio')).toHaveCount(
        3,
      );
      await expect(dialog.getByRole('radio', { name: 'Block Party' })).toBeFocused();
      await expect(dialog.getByRole('radio', { name: 'Dig Deep' })).toHaveAccessibleDescription(
        '2 of 4 players · 2 more needed',
      );
      await expect(page.locator('app-season-management')).toHaveAttribute('inert', '');
      // The modal holds focus, so the page-wide Tab walk (which expects to leave the page) does not
      // apply: axe, and a Tab that cycles inside the dialog.
      expect(describeViolations((await axeScan(page)).violations)).toEqual([]);
      await page.keyboard.press(tabKey(page));
      await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
      await page.keyboard.press(tabKey(page));
      await expect(dialog.getByRole('button', { name: 'Place on team' })).toBeFocused();
      await page.keyboard.press(`Shift+${tabKey(page)}`);
      await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
      await dialog.getByRole('radio', { name: 'Block Party' }).focus();
      await screenshot(page, testInfo, '135-place-choose');

      await dialog.getByRole('button', { name: 'Place on team' }).click();
      await expect(dialog.getByText('Choose a team.')).toBeVisible();
      await expect(dialog.getByRole('radio', { name: 'Block Party' })).toBeFocused();

      await dialog.getByRole('radio', { name: 'Dig Deep' }).check();
      await dialog.getByRole('button', { name: 'Place on team' }).click();
      await expect(dialog).toHaveCount(0);
      const status = main(page).locator('#free-agents [role="status"]');
      await expect(status).toContainText(`${waiting.name} is on Dig Deep now.`);
      await expect(status).toContainText('Dig Deep has 3 of 4 players.');
      await expect(status).toBeFocused();
      await expect(freeAgentRows(page)).toHaveCount(2);
      await expect(freeAgentRows(page).filter({ hasText: waiting.name })).toHaveCount(0);
      await expect(page.getByTestId('free-agent-count')).toHaveText('2');
      const dig = teamRows(page).filter({ hasText: 'Dig Deep' });
      await expect(dig.locator('[data-slot="roster"]')).toHaveText(
        '3 of 4 players · 1 more needed',
      );
      await screenshot(page, testInfo, '135-placed');
      await expectAccessible(page);

      await waitingPage.goto(`/app/register/${tenant.slug}/${LEAGUE_SLUG}/${SUMMER}/free-agent`);
      await expect(waitingPage.locator('main [data-slot="alert"]')).toContainText(
        'You’re on Dig Deep in this season.',
      );
      await waitingPage.getByRole('link', { name: 'Go to Dig Deep' }).click();
      await expect(waitingPage).toHaveURL(`/app/teams/${teamIds['Dig Deep']}`);
      await expect(
        waitingPage.getByRole('main').getByRole('heading', { level: 1, name: 'Dig Deep' }),
      ).toBeVisible();
    } finally {
      await waitingPage.context().close();
    }
  });
});
