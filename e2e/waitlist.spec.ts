import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { seedBatch, type SeedBatch } from './support/seed-batch';
import { otherUser, signUp } from './support/session';
import { dateFromToday, newTenant, type Tenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const FULL = 'full-season';

const main = (page: Page) => page.getByRole('main');
const registerPath = (tenant: Tenant) => `/app/register/${tenant.slug}/${LEAGUE_SLUG}/${FULL}/team`;
const seasonPagePath = (tenant: Tenant) => `${tenant.path}/leagues/${LEAGUE_SLUG}/seasons/${FULL}`;
const managementPath = (tenant: Tenant) =>
  `/app/organizations/${tenant.slug}/leagues/${LEAGUE_SLUG}/seasons/${FULL}`;
const waitlist = (page: Page) => page.locator('#waitlist');

/** A published season at its maximum of 2 teams, open for registration. */
async function seedFullSeason(
  ...extra: SeedBatch[]
): Promise<{ tenant: Tenant; teamIds: string[] }> {
  const { tenant, args } = newTenant({
    name: 'E2E Waitlist',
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
  const captains = [newUser('Captain'), newUser('Captain')];
  const slugs = { leagueSlug: LEAGUE_SLUG, seasonSlug: FULL };
  const { teamIds } = await seedBatch(
    {
      tenant: args,
      accounts: captains,
      seasons: [
        {
          leagueSlug: LEAGUE_SLUG,
          name: 'Full Season',
          slug: FULL,
          startDate: dateFromToday(40),
          endDate: dateFromToday(100),
          registrationDeadline: dateFromToday(20),
          maxTeams: 2,
        },
      ],
      teams: ['Pair of Aces', 'Two Tall'].map((name, i) => ({
        ...slugs,
        name,
        captainEmail: captains[i].email,
      })),
    },
    ...extra,
  );
  return { tenant, teamIds };
}

test.describe('Waitlist: a captain', () => {
  test('joins the waitlist of a full season from the season page, sees position 1, and sees it again after a reload', async ({
    page,
  }, testInfo) => {
    const { tenant } = await seedFullSeason();
    await signUp(page, newUser('Late'));
    await page.goto(seasonPagePath(tenant));
    await page.locator('#registration').getByRole('link', { name: 'Join the waitlist' }).click();
    await expect(page).toHaveURL(`${baseURL}${registerPath(tenant)}`);
    await expect(main(page).locator('form [data-slot="alert"]')).toContainText(
      'This season is full, so your team joins the waitlist.',
    );

    await page.locator('#team-name').fill('Late Lobsters');
    await main(page).getByRole('button', { name: 'Join the waitlist' }).click();
    const status = main(page).getByRole('status').filter({ hasText: 'is on the waitlist' });
    await expect(status).toHaveText(
      'Late Lobsters is on the waitlist, position 1. Your team is first in line. If an organizer gives your team a place, it appears under Your teams, and you can invite your players.',
    );
    await expect(status).toBeFocused();
    await expect(page).toHaveURL(`${baseURL}${registerPath(tenant)}`);
    await expect(main(page).getByRole('link', { name: 'Back to the season page' })).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '145-register-waitlisted');

    await page.reload();
    await expect(main(page).locator('[data-slot="alert"]')).toContainText(
      'Late Lobsters is on the waitlist, position 1.',
    );
    await expect(page.locator('#team-name')).toHaveCount(0);
  });
});

test.describe('Waitlist: an organizer', () => {
  test.use({ expectedConvexErrors: ['waitlist:promote'] });

  test('sees the waiting team, is refused a promotion with no room, raises the limit, promotes it, and the captain sees the team', async ({
    page,
    browser,
  }, testInfo) => {
    const captain = newUser('Late');
    const admin = newUser('Admin');
    const [captainPage] = await Promise.all([otherUser(browser, captain), signUp(page, admin)]);
    const { tenant } = await seedFullSeason({
      waitlist: [
        {
          leagueSlug: LEAGUE_SLUG,
          seasonSlug: FULL,
          teamName: 'Late Lobsters',
          captainEmail: captain.email,
        },
      ],
      memberships: [{ email: admin.email, role: 'orgAdmin' }],
    });

    await page.goto(managementPath(tenant));
    const panel = waitlist(page);
    await expect(panel.getByRole('heading', { level: 2, name: 'Waitlist' })).toBeVisible();
    await expect(page.getByTestId('waitlist-tile')).toHaveText('1');
    await expect(panel.getByTestId('waitlist-count')).toHaveText('1 waiting');
    await expect(
      panel.locator('[data-slot="alert"]').filter({ hasText: 'The season is full' }),
    ).toBeVisible();
    const row = panel.locator('#waitlist-list > li');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Position 1');
    await expect(row).toContainText('Late Lobsters');
    await expect(row).toContainText(`Captain: ${captain.name}`);
    await expect(row.getByRole('link', { name: captain.email })).toHaveAttribute(
      'href',
      `mailto:${captain.email}`,
    );
    await expectAccessible(page);
    await screenshot(page, testInfo, '145-waitlist-populated');

    await panel.getByRole('button', { name: 'Promote Late Lobsters' }).click();
    const refused = panel.getByRole('alert');
    await expect(refused).toHaveText(
      'Late Lobsters could not be promoted. The season is full. Raise the maximum teams first.',
    );
    await expect(refused).toBeFocused();
    await expect(page.getByTestId('team-count')).toHaveText('2 of 2');
    await expectAccessible(page);
    await screenshot(page, testInfo, '145-promote-refused');

    const limits = page.locator('section[aria-labelledby="limits-heading"]');
    await limits.getByRole('button', { name: 'Edit maximum teams' }).click();
    await page.locator('#edit-maximum-teams').fill('3');
    await page.locator('#limit-form').getByRole('button', { name: 'Save changes' }).click();
    await expect(limits.getByRole('status')).toHaveText(
      'Maximum teams saved. The season takes up to 3 teams. Teams on the waitlist keep their place: promote them to fill the place.',
    );
    await expect(
      panel.locator('[data-slot="alert"]').filter({ hasText: 'Room for 1 more team' }),
    ).toBeVisible();

    await panel.getByRole('button', { name: 'Promote Late Lobsters' }).click();
    const promoted = panel.getByRole('status').filter({ hasText: 'is a team now' });
    await expect(promoted).toHaveText(
      `Late Lobsters is a team now. ${captain.name} is its captain and can invite players. The season has 3 of 3 teams.`,
    );
    await expect(promoted).toBeFocused();
    await expect(page.getByTestId('team-count')).toHaveText('3 of 3');
    await expect(page.locator('#teams-list')).toContainText('Late Lobsters');
    await expect(page.getByTestId('waitlist-tile')).toHaveText('0');
    await expect(panel).toContainText('No teams waiting');
    await expectAccessible(page);
    await screenshot(page, testInfo, '145-waitlist-empty-after-promote');

    await captainPage.goto('/app');
    await expect(captainPage.getByRole('main')).toContainText('Late Lobsters');
    await captainPage.context().close();
  });
});
