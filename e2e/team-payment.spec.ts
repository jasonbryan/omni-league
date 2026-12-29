import { randomBytes } from 'node:crypto';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { seedBatch } from './support/seed-batch';
import { otherUser, signUp } from './support/session';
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

test('captains pay the team price, from the team page and as they register, a team is confirmed once the last player accepts, and an organizer marks another paid offline', async ({
  page,
  browser,
}) => {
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
  const [otherCaptain, anotherCaptain, ...players] = Array.from({ length: 4 }, () =>
    newUser('Player'),
  );
  const inSeason = { leagueSlug: LEAGUE_SLUG, seasonSlug: SEASON_SLUG };
  const {
    teamIds: [teamId],
  } = await seedBatch({
    organizationSlug: tenant.slug,
    accounts: [anotherCaptain, ...players],
    teams: [
      {
        ...inSeason,
        name: 'Sand Sharks',
        captainEmail: captain.email,
        playerEmails: players.map(({ email }) => email),
      },
      { ...inSeason, name: 'Dig Deep', captainEmail: anotherCaptain.email },
    ],
  });
  const calls = async () =>
    (await convexRun('testing:readOrganizationStripeCalls', {
      organizationSlug: tenant.slug,
    })) as StripeCall[];

  const main = page.getByRole('main');
  await page.goto(`/app/organizations/${tenant.slug}/payments`);
  await main.getByRole('button', { name: 'Connect Stripe' }).click();
  const stripeAccount = main.getByRole('region', { name: 'Stripe account' });
  await expect(stripeAccount.getByRole('status')).toHaveText('Ready to take payments');
  const [{ account }] = await calls();

  const teamPage = `/app/teams/${teamId}`;
  await page.goto(teamPage);
  const payment = main.getByRole('region', { name: 'Team payment' });
  await expect(payment.getByRole('status')).toHaveText('Payment due');
  const confirmation = main.getByTestId('team-confirmation');
  await expect(confirmation.getByRole('listitem')).toHaveText([
    'Needs 1 more player',
    'Team price due',
  ]);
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

  await expect(confirmation).toContainText('Not confirmed');
  await expect(confirmation.getByRole('listitem')).toHaveText(['Needs 1 more player']);
  await confirmation.getByRole('link', { name: 'Needs 1 more player' }).click();
  await expect(page.locator('#email')).toBeFocused();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  const seasonPage = `${tenant.path}/leagues/${LEAGUE_SLUG}/seasons/${SEASON_SLUG}`;
  const otherCaptainPage = await otherUser(browser, otherCaptain);
  try {
    const otherMain = otherCaptainPage.getByRole('main');
    await otherCaptainPage.goto(seasonPage);
    await otherMain.locator('#registration').getByRole('link', { name: 'Register a team' }).click();
    await otherMain.getByLabel('Team name').fill('Block Party');
    await otherMain.getByRole('button', { name: 'Register and pay $400.00' }).click();
    await otherCaptainPage.waitForURL(/\/app\/teams\/\w+\?payment=\w+$/);
    await expect(otherMain.getByRole('heading', { level: 1 })).toHaveText('Block Party');
    await expect(
      otherMain.getByRole('region', { name: 'Team payment' }).getByRole('status'),
    ).toHaveText('Payment processing…');
    const creates = (await calls()).filter(({ operation }) => operation.startsWith('checkout.'));
    expect(creates.slice(1)).toEqual([
      {
        operation: 'checkout.sessions.create',
        account,
        idempotencyKey: expect.stringMatching(/^checkout:\w+$/),
        amount: 40_000,
        fee: 2_000,
      },
    ]);
    // The finished form and Checkout left no page of their own behind the team page.
    await otherCaptainPage.goBack();
    await expect(otherCaptainPage).toHaveURL(`${baseURL}${seasonPage}`);
  } finally {
    await otherCaptainPage.context().close();
  }

  const lastPlayer = newUser('Last Player');
  const token = randomBytes(32).toString('base64url');
  await convexRun('testing:addTeamInvite', {
    teamId,
    email: lastPlayer.email,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    token,
  });
  const lastPlayerPage = await otherUser(browser, lastPlayer);
  try {
    await lastPlayerPage.goto(`/teams/join#${token}`);
    await lastPlayerPage.getByRole('button', { name: 'Accept invite' }).click();
    await expect(lastPlayerPage.getByRole('heading', { level: 1 })).toHaveText(
      'You’re on Sand Sharks',
    );
  } finally {
    await lastPlayerPage.context().close();
  }
  // The captain's page is still open and was not reloaded.
  await expect(confirmation).toHaveText('Confirmed');

  await page.goto(
    `/app/organizations/${tenant.slug}/leagues/${LEAGUE_SLUG}/seasons/${SEASON_SLUG}`,
  );
  await expect(page.getByTestId('confirmed-count')).toHaveText('1 of 3 teams confirmed');
  await expect(page.locator('#teams-list [data-slot="badge"]')).toHaveText([
    'Not confirmed',
    'Not confirmed',
    'Confirmed',
  ]);
  await expect(page.locator('#teams-list [data-slot="reason"]')).toHaveText([
    'Team price due',
    'Team price due',
  ]);

  // Dig Deep paid the organizer in cash; Block Party's Checkout is still open.
  const digDeep = page.locator('#teams-list > li').filter({ hasText: 'Dig Deep' });
  const markDigDeep = digDeep.getByRole('button', { name: 'Mark paid offline for Dig Deep' });
  await markDigDeep.click();
  const dialog = page.getByRole('alertdialog', { name: 'Mark Dig Deep paid offline?' });
  await expect(dialog.getByRole('status')).toHaveText(
    "$20.00 is added to your organization's next platform bill. This can't be undone.",
  );
  await page.keyboard.press('Escape');
  await expect(markDigDeep).toBeFocused();
  await markDigDeep.click();
  await dialog.getByRole('button', { name: 'Mark paid offline' }).click();
  const marked = page.getByRole('status').filter({ hasText: 'Dig Deep marked paid offline.' });
  await expect(marked).toBeFocused();
  await expect(marked).toContainText('$20.00 added to the next platform bill.');
  await expect(digDeep).toContainText('Team price paid offline');
  await expect(markDigDeep).toHaveCount(0);

  await page.goto(`/app/organizations/${tenant.slug}/payments`);
  await expect(
    main.getByRole('region', { name: 'Next platform bill' }).getByRole('listitem'),
  ).toHaveText(
    /^\s*Sunday Reverse Coed 4s · Summer Open\s*Marked paid offline: 1 payment\s*\$20\.00\s*$/,
  );
});
