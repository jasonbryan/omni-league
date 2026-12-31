import type { Page } from '@playwright/test';
import { expectAccessible, expectPanelAccessible } from './support/a11y';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { signUp } from './support/session';
import { screenshot } from './support/screenshot';
import { seedBatch, type BatchTeam, type SeedBatch } from './support/seed-batch';
import { dateFromToday, newTenant, type Tenant } from './support/tenant';
import { newUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const SEASON = 'summer-open';

const SEASON_DATES = {
  startDate: dateFromToday(40),
  endDate: dateFromToday(100),
  registrationDeadline: dateFromToday(20),
};

async function seedTeam(
  captain: TestUser,
  invites?: BatchTeam['invites'],
  ...extra: SeedBatch[]
): Promise<{ tenant: Tenant; teamId: string; teamIds: string[] }> {
  const { tenant, args } = newTenant({
    name: 'E2E Team Invites',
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
  const { teamIds } = await seedBatch(
    {
      tenant: args,
      seasons: [{ leagueSlug: LEAGUE_SLUG, name: 'Summer Open', slug: SEASON, ...SEASON_DATES }],
      teams: [
        {
          leagueSlug: LEAGUE_SLUG,
          seasonSlug: SEASON,
          name: 'Sand Sharks',
          captainEmail: captain.email,
          invites,
        },
      ],
    },
    ...extra,
  );
  return { tenant, teamId: teamIds[0], teamIds };
}

const email = (page: Page) => page.locator('#email');
const createButton = (page: Page) => page.getByRole('button', { name: 'Create invite link' });
const inviteButton = (page: Page) => page.getByRole('button', { name: 'Invite players' });
const pendingList = (page: Page) => page.locator('#pending-list');
const rosterRows = (page: Page) => page.locator('section[aria-labelledby="roster-heading"] li');
const revokeButton = (page: Page, address: string) =>
  page.getByRole('button', { name: `Revoke the invite to ${address}` });

async function openTeam(page: Page, teamId: string): Promise<void> {
  await page.goto(`/app/teams/${teamId}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Sand Sharks' })).toBeVisible();
}

async function invite(page: Page, address: string): Promise<void> {
  await email(page).fill(address);
  await createButton(page).click();
}

test.describe('team invites', () => {
  test('the captain invites by email: the link shows once, the invite is pending, and the roster is unchanged', async ({
    page,
  }, testInfo) => {
    const captain = newUser('Captain');
    await signUp(page, captain);
    const { teamId } = await seedTeam(captain);
    await openTeam(page, teamId);
    await expect(page.getByTestId('roster-count')).toHaveText('1 of 4 players');
    await expect(page.getByTestId('pending-count')).toHaveText('0 pending invites');
    await expect(page.getByText('No pending invites')).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '131-team-captain-empty');

    await expect(email(page)).toHaveCount(0);
    await inviteButton(page).click();
    await createButton(page).click();
    await expect(page.locator('#email-error')).toHaveText('Enter their email address.');
    await expect(email(page)).toBeFocused();
    await screenshot(page, testInfo, '131-invite-empty');

    await invite(page, 'x@');
    await expect(page.locator('#email-error')).toHaveText(
      'Enter an email address like name@example.com.',
    );
    await screenshot(page, testInfo, '131-invite-malformed');

    await invite(page, 'x@example.com');
    const link = page.locator('#invite-link');
    await expect(link).toHaveValue(/\/teams\/join#[A-Za-z0-9_-]{43}$/);
    await expect(page.locator('#invite-link-heading')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
    await expect(pendingList(page)).toContainText('x@example.com');
    await expect(page.getByTestId('roster-count')).toHaveText('1 of 4 players');
    await expect(page.getByTestId('pending-count')).toHaveText('1 pending invite');
    await expect(rosterRows(page)).toHaveCount(1);
    await expectPanelAccessible(page);
    await screenshot(page, testInfo, '131-invite-link');

    const token = (await link.inputValue()).split('#')[1];
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(link).toHaveCount(0);
    await expect(inviteButton(page)).toBeFocused();
    await page.reload();
    await expect(pendingList(page)).toContainText('x@example.com');
    await expect(page.locator('#invite-link')).toHaveCount(0);
    expect(await page.content()).not.toContain(token);

    await revokeButton(page, 'x@example.com').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Revoke invite' }).click();
    const status = page.getByRole('status').filter({ hasText: 'Invite to x@example.com revoked.' });
    await expect(status).toBeFocused();
    await expect(pendingList(page)).toHaveCount(0);
    await expect(page.getByTestId('pending-count')).toHaveText('0 pending invites');
    await expectAccessible(page);
    await screenshot(page, testInfo, '131-invite-revoked');
  });
});
