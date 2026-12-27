import { convexRun } from './support/convex';
import { baseURL, remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { signUp } from './support/session';
import {
  postStripeEvent,
  routeSecret,
  STRIPE_WEBHOOK_ROUTES,
  stripeSignature,
  stripeTestEvent,
} from './support/stripe-events';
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

test('an org admin connects Stripe and comes back ready to take payments', async ({ page }) => {
  const user = newUser('Payments');
  await signUp(page, user);
  const tenant = await seedTenant({ name: 'E2E Payments' });
  await convexRun('testing:addMembership', {
    organizationSlug: tenant.slug,
    email: user.email,
    role: 'orgAdmin',
  });
  const payments = `/app/organizations/${tenant.slug}/payments`;
  await page.goto(payments);
  const main = page.getByRole('main');

  await main.getByRole('button', { name: 'Connect Stripe' }).click();
  // The fake Stripe sends the browser straight back.
  await page.waitForURL(/\?stripe=return$/);
  await expect(main.getByRole('status')).toHaveText('Ready to take payments');
  await expect(page).toHaveURL(`${baseURL}${payments}`);
  await expect(main.getByRole('link', { name: /Open Stripe Dashboard/ })).toBeVisible();

  const calls = await stripeCalls(tenant.slug);
  expect(calls.map(({ operation, idempotencyKey = '' }) => [operation, idempotencyKey])).toEqual([
    ['accounts.create', expect.stringMatching(/^account-create:\w+$/)],
    ['accountLinks.create', expect.stringMatching(/^account-link:\w+:1$/)],
    ['accounts.retrieve', ''],
  ]);

  const connect = STRIPE_WEBHOOK_ROUTES.find(({ name }) => name === 'connect')!;
  const event = stripeTestEvent(connect, 'account.updated', calls[0].account);
  const answer = await postStripeEvent(connect, event, (body) =>
    stripeSignature(body, routeSecret(connect)),
  );
  expect(answer).toEqual({ status: 200, text: 'applied' });
  await expect
    .poll(async () => (await stripeCalls(tenant.slug)).map(({ operation }) => operation))
    .toEqual(['accounts.create', 'accountLinks.create', 'accounts.retrieve', 'accounts.retrieve']);
});
