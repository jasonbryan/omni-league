import { randomBytes } from 'node:crypto';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { seedBatch } from './support/seed-batch';
import { otherUser, signUp } from './support/session';
import { dateFromToday, seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE_SLUG = 'thursday-night-coed-2s';
const SEASON_SLUG = 'summer-open';

test('a player joins a free season: the team is confirmed, and only the org admin sees the fee on the next bill', async ({
  page,
  browser,
}) => {
  const admin = newUser('Admin');
  await signUp(page, admin);
  const captain = newUser('Captain');
  const player = newUser('Joining Player');
  const captainPage = await otherUser(browser, captain);
  const playerPage = await otherUser(browser, player);
  try {
    const tenant = await seedTenant({
      name: 'E2E Free Season',
      locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
      leagues: [
        {
          name: 'Thursday Night Coed 2s',
          sport: 'beachVolleyball',
          locations: ['Alpha Beach'],
          division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
        },
      ],
    });
    const {
      teamIds: [teamId],
    } = await seedBatch({
      organizationSlug: tenant.slug,
      memberships: [{ email: admin.email, role: 'orgAdmin' }],
      seasons: [
        {
          leagueSlug: LEAGUE_SLUG,
          name: 'Summer Open',
          slug: SEASON_SLUG,
          startDate: dateFromToday(40),
          endDate: dateFromToday(100),
          registrationDeadline: dateFromToday(20),
          playersPerSide: 2,
        },
      ],
      teams: [
        {
          leagueSlug: LEAGUE_SLUG,
          seasonSlug: SEASON_SLUG,
          name: 'Pair of Aces',
          captainEmail: captain.email,
        },
      ],
    });

    await page.goto(`/app/organizations/${tenant.slug}/payments`);
    const bill = page.getByRole('main').getByRole('region', { name: 'Next platform bill' });
    await expect(bill.getByRole('listitem')).toHaveText(
      /^\s*Thursday Night Coed 2s · Summer Open\s*Free season: 1 player\s*\$2\.00\s*$/,
    );
    await expect(bill).toContainText(/Total\s*\$2\.00/);

    const teamPage = `/app/teams/${teamId}`;
    await captainPage.goto(teamPage);
    const confirmation = captainPage.getByTestId('team-confirmation');
    await expect(confirmation).toContainText('Not confirmed');
    await expect(confirmation.getByRole('listitem')).toHaveText(['Needs 1 more player']);

    const token = randomBytes(32).toString('base64url');
    await convexRun('testing:addTeamInvite', {
      teamId,
      email: player.email,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      token,
    });
    await playerPage.goto(`/teams/join#${token}`);
    await playerPage.getByRole('button', { name: 'Accept invite' }).click();
    await playerPage.getByRole('link', { name: 'Go to Pair of Aces' }).click();

    // Neither the admin's page nor the captain's is reloaded.
    await expect(bill.getByRole('listitem')).toContainText(/Free season: 2 players\s*\$4\.00/);
    await expect(bill).toContainText(/Total\s*\$4\.00/);
    await expect(confirmation).toHaveText('Confirmed');

    for (const viewer of [captainPage, playerPage]) {
      const team = viewer.getByRole('main');
      await expect(team.getByRole('heading', { level: 1 })).toHaveText('Pair of Aces');
      await expect(team.getByRole('region', { name: 'Roster' })).toContainText(player.name);
      await expect(team).not.toContainText(/\$|\bfees?\b|\bbill/i);
    }
  } finally {
    await captainPage.context().close();
    await playerPage.context().close();
  }
});
