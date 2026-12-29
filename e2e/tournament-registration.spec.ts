import { randomBytes } from 'node:crypto';
import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { baseURL, remoteBaseUrl } from './support/env';
import { convexRun } from './support/convex';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { finishSignUp, otherUser, signUp } from './support/session';
import { CONNECT_ROUTE, deliverStripeEvent, stripeTestEvent } from './support/stripe-events';
import { dateFromToday, seedTenant, type Tenant } from './support/tenant';
import { seedTournament } from './support/tournament';
import { newUser, seedUser, type TestUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const OPEN = 'gulf-coast-beach-open';
const FULL = 'tiny-open';
const CLOSED = 'past-deadline-classic';
const DRAFT = 'secret-draft-open';

interface Seeded {
  tenant: Tenant;
  paths: Record<'open' | 'full' | 'closed' | 'draft', string>;
}

async function seed(): Promise<Seeded> {
  const tenant = await seedTenant({
    name: 'E2E Tournament Teams',
    locations: [
      { name: 'North Beach Sand Courts', address: '3500 Sandcourt Ln, Corpus Christi, TX' },
    ],
  });
  const common = {
    locations: ['North Beach Sand Courts'],
    division: {
      gender: 'coed' as const,
      playersPerSide: 2,
      level: 'open' as const,
      ageGroup: 'adult' as const,
    },
    startDate: dateFromToday(30),
    endDate: dateFromToday(31),
  };
  const open = await seedTournament(tenant, {
    ...common,
    name: 'Gulf Coast Beach Open',
    slug: OPEN,
    registrationDeadline: dateFromToday(20),
  });
  const full = await seedTournament(tenant, {
    ...common,
    name: 'Tiny Open',
    slug: FULL,
    registrationDeadline: dateFromToday(25),
    maximumTeams: 2,
  });
  const closed = await seedTournament(tenant, {
    ...common,
    name: 'Past Deadline Classic',
    slug: CLOSED,
    registrationDeadline: dateFromToday(-2),
  });
  const draft = await seedTournament(tenant, {
    ...common,
    name: 'Secret Draft Open',
    slug: DRAFT,
    registrationDeadline: dateFromToday(20),
    status: 'draft',
  });
  return { tenant, paths: { open, full, closed, draft } };
}

const registerPath = (tenant: Tenant, slug: string) =>
  `/app/organizations/${tenant.slug}/tournaments/${slug}/register`;
const managementPath = (tenant: Tenant, slug: string) =>
  `/app/organizations/${tenant.slug}/tournaments/${slug}`;

async function seedTeam(tenant: Tenant, slug: string, name: string, captain: TestUser) {
  return (await convexRun('testing:seedTournamentTeam', {
    organizationSlug: tenant.slug,
    tournamentSlug: slug,
    name,
    captainEmail: captain.email,
  })) as { teamId: string };
}

const teamName = (page: Page) => page.locator('#team-name');
const registerButton = (page: Page) => page.getByRole('button', { name: 'Register team' });
const card = (page: Page) => page.locator('#registration');

test.describe('register a team for a tournament', () => {
  test('signed out: Register a team on the tournament page, sign up, submit, and land on the team page as captain', async ({
    page,
  }, testInfo) => {
    const { tenant, paths } = await seed();
    const path = registerPath(tenant, OPEN);
    await page.goto(paths.open);
    await expect(card(page)).toContainText('Registration open');
    await expectAccessible(page);
    await screenshot(page, testInfo, '340-tournament-open');
    await card(page).getByRole('link', { name: 'Register a team' }).click();
    await expect(page).toHaveURL(/\/sign-in\?/);
    expect(new URL(page.url()).searchParams.get('returnTo')).toBe(path);

    await page.getByRole('main').getByRole('link', { name: 'Create an account' }).click();
    const user = newUser('Captain');
    await page.locator('#name').fill(user.name);
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill(user.password);
    await page.getByRole('checkbox', { name: 'I am 18 or older' }).click();
    await page.getByRole('button', { name: /Create account/ }).click();
    await finishSignUp(page, user);
    await expect(page).toHaveURL(`${baseURL}${path}`, { timeout: 20_000 });

    await expect(
      page.getByRole('heading', { level: 1, name: 'Gulf Coast Beach Open' }),
    ).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '340-register-form');

    await registerButton(page).click();
    await expect(page.locator('#team-name-error')).toHaveText('Enter a team name.');
    await expect(teamName(page)).toBeFocused();
    await screenshot(page, testInfo, '340-register-empty');

    await teamName(page).fill('Sand Crabs');
    await registerButton(page).click();
    await expect(page).toHaveURL(new RegExp(`^${baseURL}/app/teams/[^/]+$`), { timeout: 20_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Sand Crabs' })).toBeVisible();
    const main = page.locator('main');
    await expect(main.getByTestId('roster-count')).toHaveText('1 of 2 players');
    const roster = main.locator('section[aria-labelledby="roster-heading"] ul > li');
    await expect(roster).toHaveCount(1);
    await expect(roster).toContainText(user.name);
    await expect(roster).toContainText('Captain');
    await expect(main.getByRole('status').filter({ hasText: 'is registered for' })).toBeFocused();
    await expect(main.getByRole('link', { name: 'Gulf Coast Beach Open' })).toHaveAttribute(
      'href',
      paths.open,
    );
    await expect(main.getByRole('button', { name: 'Invite players' })).toBeVisible();
    await expect(main.locator('app-season-teams-panel')).toContainText('Teams in this tournament');
    await expectAccessible(page);
    await screenshot(page, testInfo, '340-team-registered');

    await main.getByRole('link', { name: 'Gulf Coast Beach Open' }).click();
    await expect(page).toHaveURL(`${baseURL}${paths.open}`);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Gulf Coast Beach Open' }),
    ).toBeVisible();
  });
});

test('a captain registers a team for a tournament with a team price and pays it in one press, and the organizer sees it confirmed once a partner joins', async ({
  page,
  browser,
}) => {
  const captain = newUser('Captain');
  const admin = newUser('Admin');
  const [captainPage] = await Promise.all([otherUser(browser, captain), signUp(page, admin)]);
  const tenant = await seedTenant({
    name: 'E2E Tournament Payment',
    locations: [
      { name: 'North Beach Sand Courts', address: '3500 Sandcourt Ln, Corpus Christi, TX' },
    ],
  });
  const tournamentPage = await seedTournament(tenant, {
    name: 'Gulf Coast Beach Open',
    slug: OPEN,
    locations: ['North Beach Sand Courts'],
    division: { gender: 'coed', playersPerSide: 2, level: 'open', ageGroup: 'adult' },
    startDate: dateFromToday(30),
    endDate: dateFromToday(31),
    registrationDeadline: dateFromToday(20),
    teamPriceCents: 8_000,
  });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: admin.email,
    role: 'orgAdmin',
  });
  const stripeCalls = async () =>
    (await convexRun('testing:readOrganizationStripeCalls', {
      organizationSlug: tenant.slug,
    })) as { operation: string; account: string; idempotencyKey?: string }[];

  await page.goto(`/app/organizations/${tenant.slug}/payments`);
  await page.getByRole('button', { name: 'Connect Stripe' }).click();
  await expect(page.getByRole('region', { name: 'Stripe account' }).getByRole('status')).toHaveText(
    'Ready to take payments',
  );
  const [{ account }] = await stripeCalls();

  try {
    await captainPage.goto(tournamentPage);
    await card(captainPage).getByRole('link', { name: 'Register a team' }).click();
    await teamName(captainPage).fill('Sand Crabs');
    await captainPage.getByRole('button', { name: 'Register and pay $80.00' }).click();
    // The fake Stripe sends the browser straight back.
    await captainPage.waitForURL(/\/app\/teams\/\w+\?payment=\w+$/);
    await expect(captainPage.getByRole('heading', { level: 1 })).toHaveText('Sand Crabs');
    const payment = captainPage.getByRole('region', { name: 'Team payment' });
    await expect(payment.getByRole('status')).toHaveText('Payment processing…');

    const checkouts = (await stripeCalls()).filter(({ operation }) =>
      operation.startsWith('checkout.'),
    );
    expect(checkouts).toEqual([
      {
        operation: 'checkout.sessions.create',
        account,
        idempotencyKey: expect.stringMatching(/^checkout:\w+$/),
        amount: 8_000,
        fee: 400,
      },
    ]);
    const paymentId = checkouts[0].idempotencyKey!.replace('checkout:', '');
    const completed = stripeTestEvent(CONNECT_ROUTE, 'checkout.session.completed', {
      account,
      object: {
        id: `cs_fake_${paymentId}`,
        object: 'checkout.session',
        payment_status: 'paid',
        amount_total: 8_000,
        currency: 'usd',
        payment_intent: 'pi_e2e_tournament',
        metadata: { paymentId },
      },
    });
    expect(await deliverStripeEvent(CONNECT_ROUTE, completed)).toEqual({
      status: 200,
      text: 'applied',
    });
    await expect(payment.getByRole('status')).toHaveText(/^\s*Paid\s*Payment received\.\s*$/);
    const confirmation = captainPage.getByTestId('team-confirmation');
    await expect(confirmation.getByRole('listitem')).toHaveText(['Needs 1 more player']);

    await page.goto(managementPath(tenant, OPEN));
    const row = page.locator('#teams-list > li').filter({ hasText: 'Sand Crabs' });
    await expect(row).toContainText('Not confirmed');
    await expect(row).toContainText('Team price paid');

    const partner = newUser('Partner');
    const token = randomBytes(32).toString('base64url');
    await convexRun('testing:addTeamInvite', {
      teamId: /\/app\/teams\/(\w+)/.exec(captainPage.url())![1],
      email: partner.email,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      token,
    });
    const partnerPage = await otherUser(browser, partner);
    try {
      await partnerPage.goto(`/teams/join#${token}`);
      await partnerPage.getByRole('button', { name: 'Accept invite' }).click();
      await expect(partnerPage.getByRole('heading', { level: 1 })).toHaveText(
        'You’re on Sand Crabs',
      );
    } finally {
      await partnerPage.context().close();
    }
    // Both pages are still open and were not reloaded.
    await expect(confirmation).toHaveText('Confirmed');
    await expect(row.locator('[data-slot="badge"]')).toHaveText('Confirmed');
    await expect(page.getByTestId('confirmed-count')).toHaveText('1 of 1 team confirmed');

    // The finished form and Checkout left no page of their own behind the team page.
    await captainPage.goBack();
    await expect(captainPage).toHaveURL(`${baseURL}${tournamentPage}`);
  } finally {
    await captainPage.context().close();
  }
});

test.describe('the waitlist of a full tournament: an organizer', () => {
  test.use({ expectedConvexErrors: ['waitlist:promoteForTournament'] });

  test('sees the waiting team with no roster entries, is refused a promotion with no room, raises the maximum, promotes it, and the captain sees the team', async ({
    page,
    browser,
  }, testInfo) => {
    const captain = newUser('Late');
    const admin = newUser('Admin');
    const [captainPage] = await Promise.all([otherUser(browser, captain), signUp(page, admin)]);
    const { tenant } = await seed();
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: admin.email,
      role: 'orgAdmin',
    });
    await seedTeam(tenant, FULL, 'One', await seedUser(newUser('One')));
    await seedTeam(tenant, FULL, 'Two', await seedUser(newUser('Two')));
    await convexRun('testing:seedTournamentWaitlistEntry', {
      organizationSlug: tenant.slug,
      tournamentSlug: FULL,
      teamName: 'Late Lobsters',
      captainEmail: captain.email,
    });

    await page.goto(managementPath(tenant, FULL));
    const panel = page.locator('#waitlist');
    await expect(panel.getByRole('heading', { level: 2, name: 'Waitlist' })).toBeVisible();
    await expect(panel.getByTestId('waitlist-count')).toHaveText('1 waiting');
    await expect(panel.locator('[data-slot="alert"]')).toContainText('The tournament is full');
    const row = panel.locator('#waitlist-list > li');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Late Lobsters');
    await expect(row).toContainText('Position 1');
    await expect(row).toContainText(`Captain: ${captain.name}`);
    await expect(row.getByRole('link', { name: captain.email })).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '341-management-waitlist');

    await panel.getByRole('button', { name: 'Promote Late Lobsters' }).click();
    const refused = panel.locator('[role="alert"]');
    await expect(refused).toContainText('Late Lobsters could not be promoted.');
    await expect(refused).toContainText('The tournament is full. Raise the maximum teams first.');
    await expect(refused).toBeFocused();
    await expect(row).toHaveCount(1);
    await screenshot(page, testInfo, '341-management-no-room');

    await page.getByRole('main').getByRole('button', { name: 'Edit details' }).click();
    const maximum = page.locator('#details-maximum-teams');
    await maximum.fill('3');
    await page
      .locator('#edit-details form')
      .getByRole('button', { name: /^Save changes/ })
      .click();
    await expect(page.locator('#edit-details')).toHaveCount(0);
    await expect(page.locator('[data-slot="save-status"]')).toContainText('Details saved.');
    await expect(
      panel.locator('[data-slot="alert"]').filter({ hasText: 'Room for 1 more team' }),
    ).toBeVisible();

    await panel.getByRole('button', { name: 'Promote Late Lobsters' }).click();
    const promoted = panel.locator('[role="status"][data-slot="alert"]');
    await expect(promoted).toHaveText(
      `Late Lobsters is a team now. ${captain.name} is its captain and can invite players. The tournament has 3 of 3 teams.`,
    );
    await expect(promoted).toBeFocused();
    await expect(panel.getByTestId('waitlist-count')).toHaveCount(0);
    await expect(panel).toContainText('No teams waiting');
    await expectAccessible(page);
    await screenshot(page, testInfo, '341-management-promoted');

    await captainPage.goto('/app');
    const teams = captainPage.getByRole('region', { name: 'Your teams' });
    await expect(teams.getByRole('heading', { level: 3, name: 'Late Lobsters' })).toBeVisible();
    await teams.getByRole('link', { name: 'Late Lobsters' }).click();
    await expect(
      captainPage.getByRole('heading', { level: 1, name: 'Late Lobsters' }),
    ).toBeVisible();
    await expect(captainPage.getByTestId('roster-count')).toHaveText('1 of 2 players');
    const roster = captainPage.locator('section[aria-labelledby="roster-heading"] ul > li');
    await expect(roster).toHaveCount(1);
    await expect(roster).toContainText(captain.name);
    await expect(roster).toContainText('Captain');
  });
});
