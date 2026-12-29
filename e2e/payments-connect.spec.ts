import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { otherUser, signUp } from './support/session';
import { CONNECT_ROUTE, deliverStripeEvent, stripeTestEvent } from './support/stripe-events';
import { seedTenant } from './support/tenant';
import { newUser } from './support/users';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

interface StripeCall {
  operation: string;
  account: string;
  idempotencyKey?: string;
}

const stripeCalls = (organizationSlug: string) =>
  convexRun('testing:readOrganizationStripeCalls', { organizationSlug }) as Promise<StripeCall[]>;

test('an owner connects Stripe, which an admin can only ask for, and comes back ready to take payments', async ({
  page,
  browser,
}) => {
  const user = newUser('Payments');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Payments' });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'owner',
  });
  const admin = newUser('Payments Admin');
  const adminPage = await otherUser(browser, admin);
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: admin.email,
    role: 'admin',
  });
  const payments = `/app/organizations/${tenant.slug}/payments`;
  await page.goto(payments);
  const main = page.getByRole('main');

  await adminPage.goto(payments);
  const adminAccount = adminPage.getByRole('main').getByRole('region', { name: 'Stripe account' });
  await expect(adminAccount).toContainText('Ask an owner to connect Stripe.');
  await expect(adminAccount.getByRole('button')).toHaveCount(0);

  await main.getByRole('button', { name: 'Connect Stripe' }).click();
  // The fake Stripe sends the browser straight back.
  await page.waitForURL(/\?stripe=return$/);
  const stripeAccount = main.getByRole('region', { name: 'Stripe account' });
  await expect(stripeAccount.getByRole('status')).toHaveText('Ready to take payments');
  await expect(adminAccount).toContainText('Ready to take payments');
  await adminPage.context().close();
  await expect(page).toHaveURL(`${baseURL}${payments}`);
  await expect(main.getByRole('link', { name: /Open Stripe Dashboard/ })).toBeVisible();

  const calls = await stripeCalls(tenant.slug);
  expect(calls.map(({ operation, idempotencyKey = '' }) => [operation, idempotencyKey])).toEqual([
    ['accounts.create', expect.stringMatching(/^account-create:\w+$/)],
    ['accountLinks.create', expect.stringMatching(/^account-link:\w+:1$/)],
    ['accounts.retrieve', ''],
  ]);

  const event = stripeTestEvent(CONNECT_ROUTE, 'account.updated', { account: calls[0].account });
  expect(await deliverStripeEvent(CONNECT_ROUTE, event)).toEqual({ status: 200, text: 'applied' });
  await expect
    .poll(async () => (await stripeCalls(tenant.slug)).map(({ operation }) => operation))
    .toEqual(['accounts.create', 'accountLinks.create', 'accounts.retrieve', 'accounts.retrieve']);
});
