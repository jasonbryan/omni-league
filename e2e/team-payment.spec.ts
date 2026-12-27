import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { signUp } from './support/session';
import {
  CONNECT_ROUTE,
  deliverStripeEvent,
  postStripeEvent,
  stripeSignature,
  stripeTestEvent,
} from './support/stripe-events';
import { dateFromToday, seedSeasons, seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE = 'Sunday Reverse Coed 4s';
const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const SEASON_SLUG = 'summer-open';

interface StripeCall {
  operation: string;
  account: string;
  idempotencyKey?: string;
  amount?: number;
  fee?: number;
}

test('a captain pays the team price and sees it paid once Stripe says so', async ({ page }) => {
  // The captain also runs the organization, so one account does both halves of the journey.
  const captain = newUser('Captain');
  await signUp(page, captain);
  const tenant = await seedTenant({
    name: 'E2E Team Payment',
    locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [{ name: LEAGUE, sport: 'beachVolleyball', locations: ['Alpha Beach'] }],
  });
  await seedSeasons(tenant, LEAGUE_SLUG, [
    {
      name: 'Summer Open',
      slug: SEASON_SLUG,
      startDate: dateFromToday(40),
      endDate: dateFromToday(100),
      registrationDeadline: dateFromToday(20),
      teamPriceCents: 40_000,
    },
  ]);
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: captain.email,
    role: 'orgAdmin',
  });
  const { teamId } = (await convexRun('testing:seedTeam', {
    organizationSlug: tenant.slug,
    leagueSlug: LEAGUE_SLUG,
    seasonSlug: SEASON_SLUG,
    name: 'Sand Sharks',
    captainEmail: captain.email,
  })) as { teamId: string };
  const calls = async () =>
    (await convexRun('testing:readOrganizationStripeCalls', {
      organizationSlug: tenant.slug,
    })) as StripeCall[];

  const main = page.getByRole('main');
  await page.goto(`/app/organizations/${tenant.slug}/payments`);
  await main.getByRole('button', { name: 'Connect Stripe' }).click();
  await expect(main.getByRole('status')).toHaveText('Ready to take payments');
  const [{ account }] = await calls();

  const teamPage = `/app/teams/${teamId}`;
  await page.goto(teamPage);
  const payment = main.getByRole('region', { name: 'Team payment' });
  await expect(payment.getByRole('status')).toHaveText('Payment due');
  await payment.getByRole('button', { name: 'Pay $400.00' }).click();

  // The fake Stripe sends the browser straight back.
  await page.waitForURL(/\?payment=\w+$/);
  await expect(payment.getByRole('status')).toHaveText('Payment processing…');
  await expect(payment.getByRole('button')).toHaveCount(0);
  await expect(page).toHaveURL(`${baseURL}${teamPage}`);

  const checkouts = (await calls()).filter(({ operation }) => operation.startsWith('checkout.'));
  expect(checkouts).toEqual([
    {
      operation: 'checkout.sessions.create',
      account,
      idempotencyKey: expect.stringMatching(/^checkout:\w+$/),
      amount: 40_000,
      fee: 2_000,
    },
  ]);
  const paymentId = checkouts[0].idempotencyKey!.replace('checkout:', '');
  const event = stripeTestEvent(CONNECT_ROUTE, 'checkout.session.completed', {
    account,
    object: {
      id: `cs_fake_${paymentId}`,
      object: 'checkout.session',
      payment_status: 'paid',
      amount_total: 40_000,
      currency: 'usd',
      payment_intent: 'pi_e2e',
      metadata: { paymentId },
    },
  });

  const forged = await postStripeEvent(CONNECT_ROUTE, event, (body) =>
    stripeSignature(body, 'not-the-signing-secret'),
  );
  expect(forged.status).toBe(400);
  await expect(payment.getByRole('status')).toHaveText('Payment processing…');

  expect(await deliverStripeEvent(CONNECT_ROUTE, event)).toEqual({ status: 200, text: 'applied' });
  await expect(payment.getByRole('status')).toHaveText(/^\s*Paid\s*Payment received\.\s*$/);
  expect(await deliverStripeEvent(CONNECT_ROUTE, event)).toEqual({
    status: 200,
    text: 'duplicate',
  });

  await page.reload();
  await expect(payment.getByRole('status')).toHaveText('Paid');
  await expect(payment.getByRole('button')).toHaveCount(0);
});
