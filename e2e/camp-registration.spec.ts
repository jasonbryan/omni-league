import type { Page } from '@playwright/test';
import { expectAccessible } from './support/a11y';
import { seedPublishedCamp } from './support/camp';
import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { screenshot } from './support/screenshot';
import { otherUser, signUp } from './support/session';
import { CONNECT_ROUTE, deliverStripeEvent, stripeTestEvent } from './support/stripe-events';
import { dateFromToday, seedTenant, type Tenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PLACE = 'North Beach Sand Courts';
const ADULT = {
  name: 'Adult Beach Skills Camp',
  slug: 'adult-beach-skills-camp',
  locations: [PLACE],
  minimumAge: 18,
  maximumAge: 99,
};
const YOUTH = {
  name: 'Youth Beach Camp',
  slug: 'youth-beach-camp',
  locations: [PLACE],
  minimumAge: 9,
  maximumAge: 17,
};

const MIXED = {
  name: 'Open Ages Camp',
  slug: 'open-ages-camp',
  locations: [PLACE],
  minimumAge: 14,
  maximumAge: 30,
};

const week = (name: string, startInDays: number, deadlineInDays: number, places = 12) => ({
  name,
  startDate: dateFromToday(startInDays),
  endDate: dateFromToday(startInDays + 4),
  dailyStartTime: '09:00',
  dailyEndTime: '12:00',
  places,
  registrationDeadline: dateFromToday(deadlineInDays),
});

async function seed() {
  const tenant = await seedTenant({
    name: 'E2E Camp Registration',
    locations: [{ name: PLACE, address: '3500 Sandcourt Ln, Corpus Christi, TX 78402' }],
  });
  const adult = await seedPublishedCamp(tenant, {
    ...ADULT,
    sessions: [
      week('Week 1', 30, 23),
      { ...week('Last place', 37, 30, 1), registeredCount: 1 },
      week('Closed week', 10, -2),
    ],
  });
  const youth = await seedPublishedCamp(tenant, {
    ...YOUTH,
    sessions: [
      week('Week 1', 30, 23),
      { ...week('Full week', 37, 30, 1), registeredCount: 1 },
      week('Later week', 44, 37),
    ],
  });
  const mixed = await seedPublishedCamp(tenant, {
    ...MIXED,
    sessions: [week('Week 1', 30, 23)],
  });
  const draft = await seedPublishedCamp(tenant, {
    ...ADULT,
    name: 'Secret Draft Camp',
    slug: 'secret-draft-camp',
    sessions: [week('Week 1', 30, 23)],
    status: 'draft',
  });
  return { tenant, adult, youth, mixed, draft };
}

async function sessionIds(tenant: Tenant, campSlug: string): Promise<Record<string, string>> {
  const camp = (await convexRun('camps:getPublicPage', {
    orgSlug: tenant.slug,
    campSlug,
  })) as { sessions: { name: string; sessionId: string }[] };
  return Object.fromEntries(camp.sessions.map(({ name, sessionId }) => [name, sessionId]));
}

const registerPath = (tenant: Tenant, campSlug: string, sessionId: string) =>
  `/app/organizations/${tenant.slug}/camps/${campSlug}/register?session=${sessionId}`;

const row = (page: Page, name: string) =>
  page.locator('#sessions li').filter({ has: page.getByRole('heading', { name, exact: true }) });
const ageBox = (page: Page) =>
  page.getByRole('checkbox', { name: /^(I am|.+ is) \d+ to \d+ years old/ });
const minorName = (page: Page) => page.getByRole('textbox', { name: 'Minor’s name' });
const registerButton = (page: Page) => page.getByRole('button', { name: 'Register', exact: true });
const joinButton = (page: Page) =>
  page.getByRole('button', { name: 'Join the waitlist', exact: true });
const alert = (page: Page) => page.locator('main [data-slot="alert"]');

test.describe('register for a camp session', () => {
  test('a signed-in adult ticks the age box and registers for Week 1, which takes one place and reads "You\'re registered"', async ({
    page,
  }, testInfo) => {
    const { tenant, adult } = await seed();
    const ids = await sessionIds(tenant, ADULT.slug);
    await signUp(page, newUser('Adult'));
    await page.goto(adult);
    await expect(row(page, 'Week 1')).toContainText('12 places left');
    await expect(row(page, 'Week 1')).toContainText('Registration open');
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-camp-open');

    await row(page, 'Week 1').getByRole('link', { name: 'Register for Week 1' }).click();
    const path = registerPath(tenant, ADULT.slug, ids['Week 1']);
    await expect(page).toHaveURL(`${baseURL}${path}`);
    await expect(page.getByRole('heading', { level: 1, name: ADULT.name })).toBeVisible();
    await expect(page.getByRole('group', { name: "Who's attending" })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Me' })).toBeChecked();
    await expect(ageBox(page)).not.toBeChecked();
    await expect(registerButton(page)).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-register-form');

    await registerButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText('Confirm your age to continue.');
    await expect(ageBox(page)).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-register-age-error');

    await ageBox(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveCount(0);
    await registerButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${adult}`, { timeout: 20_000 });
    await expect(row(page, 'Week 1').locator('[data-slot="session-registered"]')).toHaveText(
      "You're registered",
    );
    await expect(row(page, 'Week 1')).toContainText('11 places left');
    await expect(row(page, 'Week 1').getByRole('link')).toHaveCount(0);
    await expect(row(page, 'Last place').getByRole('link', { name: /^Register/ })).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-camp-registered');

    // The register page was replaced in history, so Back does not return to it.
    await page.goBack();
    expect(page.url()).not.toContain('/register');

    await page.goto(path);
    await expect(alert(page)).toContainText("You're registered for Week 1.");
    await expect(ageBox(page)).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Back to the camp page' })).toHaveAttribute(
      'href',
      adult,
    );
    await expectAccessible(page);
    await screenshot(page, testInfo, '355-register-registered');
  });
});

test.describe('a guardian registers a minor', () => {
  test.use({ expectedConvexErrors: ['campRegistrations:register'] });

  test('registers "Maya R." with the box ticked, which takes one place and reads "Maya R. is registered"', async ({
    page,
  }, testInfo) => {
    const { tenant, youth } = await seed();
    const ids = await sessionIds(tenant, YOUTH.slug);
    await signUp(page, newUser('Guardian'));
    await page.goto(youth);
    await row(page, 'Week 1').getByRole('link', { name: 'Register for Week 1' }).click();
    await expect(page).toHaveURL(`${baseURL}${registerPath(tenant, YOUTH.slug, ids['Week 1'])}`);

    await expect(page.getByRole('radio', { name: 'Add a minor' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Me' })).toHaveCount(0);
    await expect(minorName(page)).toBeVisible();
    await expect(ageBox(page)).toHaveAccessibleName(/^This minor is 9 to 17 years old on /);
    await expectAccessible(page);
    await screenshot(page, testInfo, '356-register-child-form');

    await minorName(page).fill('Maya R.');
    await expect(ageBox(page)).toHaveAccessibleName(/^Maya R\. is 9 to 17 years old on .+\.$/);
    await registerButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText(
      "Confirm Maya R.'s age to continue.",
    );
    await expect(ageBox(page)).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, '356-register-child-age-error');

    await ageBox(page).click();
    await registerButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${youth}`, { timeout: 20_000 });
    await expect(row(page, 'Week 1').locator('[data-slot="session-registered"]')).toHaveText(
      'Maya R. is registered',
    );
    await expect(row(page, 'Week 1')).toContainText('11 places left');
    await expect(
      row(page, 'Week 1').getByRole('link', { name: 'Register for Week 1' }),
    ).toBeVisible();
    await expectAccessible(page);
    await screenshot(page, testInfo, '356-camp-child-registered');

    await row(page, 'Week 1').getByRole('link', { name: 'Register for Week 1' }).click();
    await page.getByRole('radio', { name: 'Maya R.' }).check();
    await ageBox(page).click();
    await registerButton(page).click();
    await expect(page.locator('#participant-error')).toHaveText(
      'Maya R. is already registered for this session.',
    );
    await expect(page.getByRole('radio', { name: 'Maya R.' })).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, 'register-saved-minor-refused');
  });
});

interface StripeCall {
  operation: string;
  account: string;
  idempotencyKey?: string;
  amount?: number;
  fee?: number;
}

test('a guardian registers a minor for a priced session and pays in one press, and Home reads "Paid" once Stripe says so', async ({
  page,
  browser,
}, testInfo) => {
  const admin = newUser('Organizer');
  const adminPage = await otherUser(browser, admin);
  try {
    const tenant = await seedTenant({
      name: 'E2E Paid Camp',
      locations: [{ name: PLACE, address: '3500 Sandcourt Ln, Corpus Christi, TX 78402' }],
    });
    const camp = await seedPublishedCamp(tenant, {
      ...YOUTH,
      sessions: [{ ...week('Week 1', 30, 23), priceCents: 15_000 }],
    });
    await convexRun('testing:addMembership', {
      organizationSlug: tenant.slug,
      email: admin.email,
      role: 'owner',
    });
    await adminPage.goto(`/app/organizations/${tenant.slug}/payments`);
    const payments = adminPage.getByRole('main');
    await payments.getByRole('button', { name: 'Connect Stripe' }).click();
    await expect(
      payments.getByRole('region', { name: 'Stripe account' }).getByRole('status'),
    ).toHaveText('Ready to take payments');
    const calls = async () =>
      (await convexRun('testing:readOrganizationStripeCalls', {
        organizationSlug: tenant.slug,
      })) as StripeCall[];
    const [{ account }] = await calls();

    await signUp(page, newUser('Guardian'));
    await page.goto(camp);
    await row(page, 'Week 1').getByRole('link', { name: 'Register for Week 1' }).click();
    await minorName(page).fill('Maya R.');
    await ageBox(page).click();
    await screenshot(page, testInfo, 'camp-register-and-pay');
    await page.getByRole('button', { name: 'Register and pay $150.00' }).click();

    // The fake Stripe sends the browser straight back.
    await page.waitForURL(/\/app\?registrationPayment=\w+$/);
    const home = page.getByRole('main');
    const card = home
      .getByRole('region', { name: 'Camps and training' })
      .getByRole('listitem')
      .filter({ hasText: 'Maya R.' });
    await expect(card).toHaveCount(1);
    await expect(card.getByRole('status')).toHaveText('Payment processing…');
    await expect(card.getByRole('button')).toHaveCount(0);
    await expect(page).toHaveURL(`${baseURL}/app`);
    await screenshot(page, testInfo, 'home-payment-processing');

    const checkouts = (await calls()).filter(({ operation }) => operation.startsWith('checkout.'));
    expect(checkouts).toEqual([
      {
        operation: 'checkout.sessions.create',
        account,
        idempotencyKey: expect.stringMatching(/^checkout:\w+$/),
        amount: 15_000,
        fee: 750,
      },
    ]);
    const paymentId = checkouts[0].idempotencyKey!.replace('checkout:', '');
    const event = stripeTestEvent(CONNECT_ROUTE, 'checkout.session.completed', {
      account,
      object: {
        id: `cs_fake_${paymentId}`,
        object: 'checkout.session',
        payment_status: 'paid',
        amount_total: 15_000,
        currency: 'usd',
        payment_intent: 'pi_e2e_camp',
        metadata: { paymentId },
      },
    });
    expect(await deliverStripeEvent(CONNECT_ROUTE, event)).toEqual({
      status: 200,
      text: 'applied',
    });
    // The page is not reloaded.
    await expect(card.getByRole('status')).toHaveText(/^\s*Paid\s*Payment received\.\s*$/);

    await page.goto(camp);
    await expect(row(page, 'Week 1').locator('[data-slot="session-registered"]')).toHaveText(
      'Maya R. is registered',
    );
    await expect(row(page, 'Week 1')).toContainText('11 places left');
  } finally {
    await adminPage.context().close();
  }
});

test.describe('the waitlist of a full session', () => {
  const FULL_WEEK = 'Full week';
  const waitingLine = (page: Page) =>
    row(page, FULL_WEEK).locator('[data-slot="session-waitlist"]');

  test('a guardian joins for "Maya R.", which takes no place, and the camp page reads her position, also after a reload', async ({
    page,
  }, testInfo) => {
    const { tenant, youth } = await seed();
    const ids = await sessionIds(tenant, YOUTH.slug);
    const path = registerPath(tenant, YOUTH.slug, ids[FULL_WEEK]);
    await signUp(page, newUser('Guardian'));
    await page.goto(youth);
    await expect(row(page, FULL_WEEK)).toContainText('Full');
    await expect(row(page, FULL_WEEK).getByRole('link', { name: /^Register/ })).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '358-camp-full');

    await row(page, FULL_WEEK)
      .getByRole('link', { name: 'Join the waitlist for Full week' })
      .click();
    await expect(page).toHaveURL(`${baseURL}${path}`);
    await expect(alert(page)).toContainText('This session is full.');
    await expect(registerButton(page)).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'Add a minor' })).toBeChecked();
    await expect(ageBox(page)).toHaveAccessibleName(/^This minor is 9 to 17 years old on /);
    await expectAccessible(page);
    await screenshot(page, testInfo, '358-join-form');

    await minorName(page).fill('Maya R.');
    await joinButton(page).click();
    await expect(page.locator('#age-confirmed-error')).toHaveText(
      "Confirm Maya R.'s age to continue.",
    );
    await expect(ageBox(page)).toBeFocused();
    await expectAccessible(page);
    await screenshot(page, testInfo, '358-join-age-error');

    await ageBox(page).click();
    await joinButton(page).click();
    await expect(page).toHaveURL(`${baseURL}${youth}`, { timeout: 20_000 });
    await expect(waitingLine(page)).toHaveText('Maya R. is on the waitlist, position 1');
    await expect(row(page, FULL_WEEK)).toContainText('Full');
    await expect(row(page, FULL_WEEK).locator('[data-slot="session-registered"]')).toHaveCount(0);
    await expectAccessible(page);
    await screenshot(page, testInfo, '358-camp-waiting');

    await page.reload();
    await expect(waitingLine(page)).toHaveText('Maya R. is on the waitlist, position 1');
    await expectAccessible(page);

    // The register page was replaced in history, so Back does not return to it.
    await page.goBack();
    expect(page.url()).not.toContain('/register');
  });
});
