/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from '../lib/previewOrigin';
import schema from '../schema';
import { modules } from '../test.setup';
import { stripeGateway, type StripeGatewayCtx } from './gateway';

// Clearly fake and too short for Stripe's key format, so secret scanning never flags it.
const TEST_KEY = 'sk_test_fixture';
const PRODUCTION_ORIGIN = 'https://charming-longma-28c00d.netlify.app';
const ORGANIZATION = 'k17organizationa';
const FAKE_ACCOUNT = `acct_fake_${ORGANIZATION}`;
const RETURN_URL = `${STAGING_ORIGIN}/app/organizations/a/payments?stripe=return`;

const STAGING = {
  SITE_URL: STAGING_ORIGIN,
  PREVIEW_ORIGIN_PATTERN,
  AUTH_EMAIL_DISABLED: 'true',
  IS_TEST: undefined,
  STRIPE_SECRET_KEY: undefined,
};

function deploymentWith(variables: Partial<Record<keyof typeof STAGING, string | undefined>>) {
  for (const [name, value] of Object.entries({ ...STAGING, ...variables })) {
    vi.stubEnv(name, value);
  }
}

async function setup() {
  const t = convexTest(schema, modules);
  await t.run((ctx) =>
    ctx.db.insert('users', { authUserId: 'auth-a', name: 'A', adultConfirmedAt: 0 }),
  );
  const user = t.withIdentity({ subject: 'auth-a', issuer: 'http://127.0.0.1:3211' });
  // convex-test types each argument list through a conditional type that ActionCtx's generics do
  // not satisfy, though the calls are the same.
  const ctx = { runQuery: t.query, runMutation: t.mutation } as StripeGatewayCtx;
  return {
    gateway: stripeGateway(ctx),
    configured: () => user.query(api.payments.configured, {}),
    recordCall: () =>
      t.mutation(internal.stripe.fakeGateway.recordCall, {
        operation: 'accounts.create',
        account: FAKE_ACCOUNT,
      }),
    accountCreated: () =>
      t.query(internal.stripe.fakeGateway.accountCreated, { account: FAKE_ACCOUNT }),
    readStripeCalls: () => t.query(internal.testing.readStripeCalls),
    recordedCalls: () => t.run((ctx) => ctx.db.query('testStripeCalls').collect()),
  };
}
type Deployment = Awaited<ReturnType<typeof setup>>;

const createAccount = ({ gateway }: Deployment) =>
  gateway.accounts.create(
    { displayName: 'Gulf Coast' },
    { idempotencyKey: `account-create:${ORGANIZATION}` },
  );
const createLink = ({ gateway }: Deployment) =>
  gateway.accountLinks.create(
    { account: FAKE_ACCOUNT, returnUrl: RETURN_URL, refreshUrl: RETURN_URL },
    { idempotencyKey: 'account-link:attempt-1' },
  );

const fetchSpy = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchSpy.mockReset().mockRejectedValue(new Error('the network was called'));
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('staging with no key', () => {
  test.each([undefined, ''])(
    'with the key %j, the fake runs every operation without the network, marked as simulated',
    async (key) => {
      deploymentWith({ STRIPE_SECRET_KEY: key });
      const deployment = await setup();

      expect(await createAccount(deployment)).toEqual({ id: FAKE_ACCOUNT });
      expect(await createLink(deployment)).toMatchObject({ url: RETURN_URL });
      expect(await deployment.gateway.accounts.retrieve(FAKE_ACCOUNT)).toEqual({
        id: FAKE_ACCOUNT,
        cardPaymentsActive: true,
        requirementsDue: [],
      });

      expect(await deployment.configured()).toEqual({ configured: true, simulated: true });
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  test('the recorded calls stay unreadable through the test-only function', async () => {
    deploymentWith({});
    const deployment = await setup();
    await deployment.recordCall();
    await expect(deployment.readStripeCalls()).rejects.toThrow(/IS_TEST/);
  });

  test('accounts.retrieve answers a demo account from the seed’s constant, with no stored row', async () => {
    deploymentWith({});
    const { gateway } = await setup();
    expect(await gateway.accounts.retrieve('acct_demo_gulf_coast')).toEqual({
      id: 'acct_demo_gulf_coast',
      cardPaymentsActive: true,
      requirementsDue: [],
    });
    expect(await gateway.accounts.retrieve('acct_demo_rockport')).toEqual({
      id: 'acct_demo_rockport',
      cardPaymentsActive: false,
      requirementsDue: ['identity.business_details.id_numbers', 'defaults.profile.business_url'],
    });
  });

  test.each(['acct_demo_unknown', 'acct_demo_', FAKE_ACCOUNT])(
    'accounts.retrieve throws resource_missing for %s, which nothing created',
    async (account) => {
      deploymentWith({});
      const { gateway } = await setup();
      await expect(gateway.accounts.retrieve(account)).rejects.toThrow('resource_missing');
    },
  );
});

test('staging with a key uses Stripe itself, is not simulated, and refuses the fake’s functions', async () => {
  deploymentWith({ STRIPE_SECRET_KEY: TEST_KEY });
  fetchSpy.mockImplementation(() =>
    Promise.resolve(Response.json({ id: 'acct_1', object: 'v2.core.account' })),
  );
  const deployment = await setup();

  expect(await createAccount(deployment)).toEqual({ id: 'acct_1' });

  const [[request]] = fetchSpy.mock.calls;
  expect(new URL(request instanceof Request ? request.url : request).host).toBe('api.stripe.com');
  expect(await deployment.configured()).toEqual({ configured: true, simulated: false });
  await expect(deployment.recordCall()).rejects.toThrow(/Fake Stripe gateway refused/);
  await expect(deployment.accountCreated()).rejects.toThrow(/Fake Stripe gateway refused/);
  expect(await deployment.recordedCalls()).toEqual([]);
});

test.each([
  ['the production SITE_URL', { SITE_URL: PRODUCTION_ORIGIN }],
  ['a dev SITE_URL', { SITE_URL: 'http://localhost:4200' }],
  ['a SITE_URL with a trailing slash', { SITE_URL: `${STAGING_ORIGIN}/` }],
  ['no SITE_URL', { SITE_URL: undefined }],
  ['no PREVIEW_ORIGIN_PATTERN', { PREVIEW_ORIGIN_PATTERN: undefined }],
  ['another PREVIEW_ORIGIN_PATTERN', { PREVIEW_ORIGIN_PATTERN: '^https://.*$' }],
  ['no AUTH_EMAIL_DISABLED', { AUTH_EMAIL_DISABLED: undefined }],
  ['AUTH_EMAIL_DISABLED "TRUE"', { AUTH_EMAIL_DISABLED: 'TRUE' }],
  [
    'IS_TEST "false" and the production SITE_URL',
    { IS_TEST: 'false', SITE_URL: PRODUCTION_ORIGIN },
  ],
])(
  'with no key and %s, payments are not configured and the fake’s functions refuse',
  async (_, variables) => {
    deploymentWith(variables);
    const deployment = await setup();

    await expect(createAccount(deployment)).rejects.toThrow('stripe_not_configured');
    await expect(createLink(deployment)).rejects.toThrow('stripe_not_configured');
    await expect(deployment.gateway.accounts.retrieve('acct_demo_rockport')).rejects.toThrow(
      'stripe_not_configured',
    );
    expect(await deployment.configured()).toEqual({ configured: false, simulated: false });
    await expect(deployment.recordCall()).rejects.toThrow(/Fake Stripe gateway refused/);
    await expect(deployment.accountCreated()).rejects.toThrow(/Fake Stripe gateway refused/);
    expect(await deployment.recordedCalls()).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  },
);

test.each([undefined, TEST_KEY])(
  'IS_TEST with the staging values and the key %j is configured and not simulated',
  async (key) => {
    deploymentWith({ IS_TEST: 'true', STRIPE_SECRET_KEY: key });
    const deployment = await setup();
    expect(await createAccount(deployment)).toEqual({ id: FAKE_ACCOUNT });
    expect(await deployment.configured()).toEqual({ configured: true, simulated: false });
    expect(fetchSpy).not.toHaveBeenCalled();
  },
);
