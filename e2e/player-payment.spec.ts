import { randomBytes } from 'node:crypto';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { seedBatch } from './support/seed-batch';
import { otherUser, signUp } from './support/session';
import { CONNECT_ROUTE, deliverStripeEvent, stripeTestEvent } from './support/stripe-events';
import { dateFromToday, seedSeasons, seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Coed 7v7 Rec';
const LEAGUE_SLUG = 'coed-7v7-rec';
const SEASON_SLUG = 'summer-open';

interface StripeCall {
  operation: string;
  account: string;
  idempotencyKey?: string;
  amount?: number;
  fee?: number;
}

test('a player joins by invite and pays the player price, and only the captain sees it on the roster', async ({
  page,
  browser,
}) => {
  const captain = newUser('Captain');
  const captainPage = await otherUser(browser, captain);
  const opponent = newUser('Opponent');
  const opponentPage = await otherUser(browser, opponent);
  try {
    const tenant = await seedTenant({
      name: 'E2E Joining Player',
      locations: [{ name: 'Alpha Field', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
      leagues: [{ name: LEAGUE, sport: 'soccer', locations: ['Alpha Field'] }],
    });
    await seedSeasons(tenant, LEAGUE_SLUG, [
      {
        name: 'Summer Open',
        slug: SEASON_SLUG,
        startDate: dateFromToday(40),
        endDate: dateFromToday(100),
        registrationDeadline: dateFromToday(20),
        playerPriceCents: 6_000,
      },
    ]);
    // The captain also runs the organization, so one account connects Stripe and watches the roster.
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: captain.email,
      role: 'orgAdmin',
    });
    const inSeason = { leagueSlug: LEAGUE_SLUG, seasonSlug: SEASON_SLUG };
    const {
      teamIds: [teamId],
    } = await seedBatch({
      organizationSlug: tenant.slug,
      teams: [
        { ...inSeason, name: 'Net Six', captainEmail: captain.email },
        { ...inSeason, name: 'Goal Diggers', captainEmail: opponent.email },
      ],
    });
    const calls = async () =>
      (await convexRun('testing:readOrganizationStripeCalls', {
        organizationSlug: tenant.slug,
      })) as StripeCall[];

    const admin = captainPage.getByRole('main');
    await captainPage.goto(`/app/organizations/${tenant.slug}/payments`);
    await admin.getByRole('button', { name: 'Connect Stripe' }).click();
    const stripeAccount = admin.getByRole('region', { name: 'Stripe account' });
    await expect(stripeAccount.getByRole('status')).toHaveText('Ready to take payments');
    const [{ account }] = await calls();

    const player = newUser('Joining Player');
    await signUp(page, player);
    const token = randomBytes(32).toString('base64url');
    await convexRun('testing:addTeamInvite', {
      teamId,
      email: player.email,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      token,
    });
    await page.goto(`/teams/join#${token}`);
    await page.getByRole('button', { name: 'Accept invite' }).click();
    await page.getByRole('link', { name: 'Go to Net Six' }).click();

    const teamPage = `/app/teams/${teamId}`;
    const price = page.getByRole('main').getByRole('region', { name: 'Player price' });
    await expect(price.getByRole('status')).toHaveText('Payment due');

    await captainPage.goto(teamPage);
    const playerRow = admin
      .getByRole('region', { name: 'Roster' })
      .getByRole('listitem')
      .filter({ hasText: player.name });
    await expect(playerRow).toContainText('Payment due');

    await price.getByRole('button', { name: 'Pay $60.00' }).click();
    // The fake Stripe sends the browser straight back.
    await page.waitForURL(/\?playerPayment=\w+$/);
    await expect(price.getByRole('status')).toHaveText('Payment processing…');
    await expect(price.getByRole('button')).toHaveCount(0);
    await expect(page).toHaveURL(`${baseURL}${teamPage}`);

    const checkouts = (await calls()).filter(({ operation }) => operation.startsWith('checkout.'));
    expect(checkouts).toEqual([
      {
        operation: 'checkout.sessions.create',
        account,
        idempotencyKey: expect.stringMatching(/^checkout:\w+$/),
        amount: 6_000,
        fee: 300,
      },
    ]);
    const paymentId = checkouts[0].idempotencyKey!.replace('checkout:', '');
    const event = stripeTestEvent(CONNECT_ROUTE, 'checkout.session.completed', {
      account,
      object: {
        id: `cs_fake_${paymentId}`,
        object: 'checkout.session',
        payment_status: 'paid',
        amount_total: 6_000,
        currency: 'usd',
        payment_intent: 'pi_e2e_player',
        metadata: { paymentId },
      },
    });
    expect(await deliverStripeEvent(CONNECT_ROUTE, event)).toEqual({
      status: 200,
      text: 'applied',
    });

    // Neither page is reloaded.
    await expect(price.getByRole('status')).toHaveText(/^\s*Paid\s*Payment received\.\s*$/);
    await expect(playerRow.getByTestId('player-price-state')).toHaveText('Paid');

    await opponentPage.goto(teamPage);
    const opponentView = opponentPage.getByRole('main');
    await expect(opponentView.getByRole('heading', { level: 1 })).toHaveText('Net Six');
    await expect(
      opponentView.getByRole('region', { name: 'Roster' }).getByText(player.name),
    ).toBeVisible();
    await expect(opponentView.getByTestId('player-price')).toHaveCount(0);
    await expect(opponentView.getByTestId('player-price-state')).toHaveCount(0);
    await expect(opponentView).not.toContainText(/\$|Paid|Payment/);
  } finally {
    await captainPage.context().close();
    await opponentPage.context().close();
  }
});
