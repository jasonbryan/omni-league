import { randomBytes } from 'node:crypto';
import { convexRun } from './support/convex';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { seedBatch } from './support/seed-batch';
import { otherUser, signUp } from './support/session';
import { deliverStripeEvent, PLATFORM_ROUTE, stripeTestEvent } from './support/stripe-events';
import { dateFromToday, seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');
test.use({ expectedConvexErrors: ['organizations:create'] });

const LEAGUE_SLUG = 'thursday-night-coed-2s';
const SEASON_SLUG = 'summer-open';

interface StripeCall {
  operation: string;
  account: string;
  idempotencyKey: string;
}

const INVOICE_EVENTS = {
  paid: 'invoice.paid',
  uncollectible: 'invoice.marked_uncollectible',
} as const;

/** What Stripe sends once the invoice of the organization's bill has this status. */
async function deliverInvoice(
  organizationSlug: string,
  status: keyof typeof INVOICE_EVENTS,
  total: number,
) {
  const calls = (await convexRun('testing:readOrganizationStripeCalls', {
    organizationSlug,
  })) as StripeCall[];
  const { account, idempotencyKey } = calls.find(
    ({ operation }) => operation === 'invoices.create',
  )!;
  const event = stripeTestEvent(PLATFORM_ROUTE, INVOICE_EVENTS[status], {
    object: {
      id: `in_fake_${idempotencyKey.replace('invoice:', '')}`,
      object: 'invoice',
      status,
      customer_account: account,
      currency: 'usd',
      total,
      hosted_invoice_url: null,
      due_date: null,
    },
  });
  expect(await deliverStripeEvent(PLATFORM_ROUTE, event)).toEqual({ status: 200, text: 'applied' });
}

test('a player joins a free season: the team is confirmed, and only the org admin sees the fee on the next bill, then the platform bill turn from open to paid, with joining paused and no other organization to create while it is past due', async ({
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
    await expect(bill).toContainText(
      'your organization can owe up to $100.00 in platform fees. It owes $2.00 so far.',
    );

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

    const main = page.getByRole('main');
    await main.getByRole('button', { name: 'Connect Stripe' }).click();
    // The fake Stripe sends the browser straight back.
    await expect(
      main.getByRole('region', { name: 'Stripe account' }).getByRole('status'),
    ).toHaveText('Ready to take payments');
    const platformBills = main.getByRole('region', { name: 'Platform bills' });
    await expect(platformBills).toContainText('No platform bills yet.');

    await convexRun('testing:closePlatformBill', { organizationSlug: tenant.slug });
    const platformBill = platformBills.getByRole('listitem');
    await expect(platformBill).toContainText(/Open · Due \w+ \d+, \d{4}\s*\$4\.00/);
    const pay = platformBill.getByRole('link', { name: 'View and pay (new tab)' });
    await expect(pay).toHaveAttribute('href', /^https:\/\/invoice\.example\.test\/in_fake_/);
    await expect(bill).toContainText('Nothing to bill yet.');
    await expect(bill).toContainText('It owes $4.00 so far.');

    await deliverInvoice(tenant.slug, 'uncollectible', 400);
    await playerPage.getByRole('button', { name: 'Add a minor' }).click();
    const addMinor = playerPage.getByRole('region', { name: 'Add a minor' });
    const minorName = addMinor.getByLabel('Minor’s name');
    await minorName.fill('Leo Ray');
    await addMinor.getByRole('button', { name: 'Add minor' }).click();
    const refusal = addMinor.getByRole('alert');
    await expect(refusal).toHaveText(/Joining this season is paused\.\s*Ask the organizer\./);
    await expect(refusal).toBeFocused();
    await expect(minorName).toHaveValue('Leo Ray');

    await page.goto('/app/organizations/new');
    const id = randomBytes(4).toString('hex');
    const secondClub = { name: `E2E Second Club ${id}`, slug: `e2e-second-club-${id}` };
    const name = main.getByLabel('Name');
    const create = main.getByRole('button', { name: 'Create organization' });
    await name.fill(secondClub.name);
    await create.click();
    const billFirst = main.getByRole('alert');
    await expect(billFirst).toContainText(`${tenant.name} has a past-due platform bill.`);
    await expect(billFirst).toBeFocused();
    await expect(name).toHaveValue(secondClub.name);
    await billFirst.getByRole('link', { name: 'View and pay' }).click();
    await expect(page).toHaveURL(new RegExp(`/app/organizations/${tenant.slug}/payments$`));
    await expect(platformBill).toContainText(/\$4\.00/);

    await deliverInvoice(tenant.slug, 'paid', 400);
    // The player's page is not reloaded.
    await addMinor.getByRole('button', { name: 'Add minor' }).click();
    await expect(addMinor).toHaveCount(0);
    await expect(
      playerPage.getByRole('main').getByText('Leo Ray was added to Pair of Aces.'),
    ).toBeVisible();
    await expect(platformBill).toContainText(/Paid\s*\$4\.00/);
    await expect(pay).toHaveCount(0);
    await expect(bill).not.toContainText('so far.');

    await page.goto('/app/organizations/new');
    await name.fill(secondClub.name);
    await create.click();
    await expect(page).toHaveURL(new RegExp(`/app/organizations/${secondClub.slug}$`));
  } finally {
    await captainPage.context().close();
    await playerPage.context().close();
  }
});
