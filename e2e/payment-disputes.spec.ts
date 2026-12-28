import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { seedBatch } from './support/seed-batch';
import { signUp } from './support/session';
import { CONNECT_ROUTE, deliverStripeEvent, stripeTestEvent } from './support/stripe-events';
import { dateFromToday, seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const LEAGUE_SLUG = 'sunday-reverse-coed-4s';
const SEASON_SLUG = 'summer-open';
const PAYMENT_INTENT = 'pi_e2e_disputed';
const NOON_UTC = Date.UTC(2099, 0, 11, 12) / 1000;

test('a payer disputes a payment: the org admin sees it on the Overview, opens it on Payments with the date to answer by, and it goes once it is won', async ({
  page,
}) => {
  // The captain also runs the organization, so one account does both halves of the journey.
  const admin = newUser('Admin');
  await signUp(page, admin);
  const tenant = await seedTenant({
    name: 'E2E Payment Dispute',
    locations: [{ name: 'Alpha Beach', address: '1 Alpha Road, Corpus Christi, TX 78412' }],
    leagues: [
      { name: 'Sunday Reverse Coed 4s', sport: 'beachVolleyball', locations: ['Alpha Beach'] },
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
        teamPriceCents: 40_000,
      },
    ],
    teams: [
      {
        leagueSlug: LEAGUE_SLUG,
        seasonSlug: SEASON_SLUG,
        name: 'Dune Patrol',
        captainEmail: admin.email,
      },
    ],
  });
  const overview = `/app/organizations/${tenant.slug}`;
  const main = page.getByRole('main');
  const stripeCalls = async () =>
    (await convexRun('testing:readOrganizationStripeCalls', {
      organizationSlug: tenant.slug,
    })) as { operation: string; account: string; idempotencyKey?: string }[];
  const deliver = async (type: string, account: string, object: object) =>
    expect(
      await deliverStripeEvent(
        CONNECT_ROUTE,
        stripeTestEvent(CONNECT_ROUTE, type, { account, object }),
      ),
    ).toEqual({ status: 200, text: 'applied' });

  await page.goto(`${overview}/payments`);
  await main.getByRole('button', { name: 'Connect Stripe' }).click();
  await expect(main.getByRole('region', { name: 'Stripe account' }).getByRole('status')).toHaveText(
    'Ready to take payments',
  );
  const disputes = main.getByRole('region', { name: 'Disputes' });
  await expect(disputes).toContainText('No open disputes.');

  await page.goto(`/app/teams/${teamId}`);
  await main.getByRole('button', { name: 'Pay $400.00' }).click();
  await page.waitForURL(/\?payment=\w+$/);
  const checkout = (await stripeCalls()).find(
    ({ operation }) => operation === 'checkout.sessions.create',
  )!;
  const paymentId = checkout.idempotencyKey!.replace('checkout:', '');
  await deliver('checkout.session.completed', checkout.account, {
    id: `cs_fake_${paymentId}`,
    object: 'checkout.session',
    payment_status: 'paid',
    amount_total: 40_000,
    currency: 'usd',
    payment_intent: PAYMENT_INTENT,
    metadata: { paymentId },
  });

  await page.goto(overview);
  const attention = main.getByRole('region', { name: 'Needs your attention' });
  await expect(attention).not.toContainText(/disputed|Loading/);
  const dispute = {
    id: 'du_e2e',
    object: 'dispute',
    amount: 40_000,
    currency: 'usd',
    payment_intent: PAYMENT_INTENT,
  };
  await deliver('charge.dispute.created', checkout.account, {
    ...dispute,
    status: 'needs_response',
    evidence_details: { due_by: NOON_UTC },
  });
  // The page is not reloaded.
  await expect(attention.getByRole('listitem').first()).toContainText('1 payment is disputed');

  await attention.getByRole('link', { name: 'Open Payments' }).click();
  await expect(page).toHaveURL(new RegExp(`${overview}/payments#disputes$`));
  await expect(disputes).toBeFocused();
  await expect(disputes).toBeInViewport();
  const row = disputes.getByRole('listitem');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Dune Patrol');
  await expect(row).toContainText('Sunday Reverse Coed 4s · Summer Open · Team price');
  await expect(row).toContainText('$400.00');
  await expect(row).toContainText('Respond in Stripe by Jan 11, 2099');
  await expect(
    row.getByRole('link', { name: /^Open Stripe Dashboard for Dune Patrol/ }),
  ).toHaveAttribute('href', 'https://dashboard.stripe.com/');

  await deliver('charge.dispute.closed', checkout.account, {
    ...dispute,
    status: 'won',
    evidence_details: { due_by: null },
  });
  await expect(disputes).toContainText('No open disputes.');
  await page.goto(overview);
  await expect(attention).not.toContainText(/disputed|Loading/);
});
