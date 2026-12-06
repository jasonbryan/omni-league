/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { internal } from '../_generated/api';
import schema from '../schema';
import { modules } from '../test.setup';
import { StripeGatewayError, stripeGateway, type StripeGatewayCtx } from './gateway';

const NOW = Date.parse('2030-05-20T12:00:00Z');
const FIVE_MINUTES = 5 * 60 * 1000;

// Clearly fake and too short for Stripe's key format, so secret scanning never flags it.
const TEST_KEY = 'sk_test_fixture';

const ORG_A = 'k17organizationa';
const ORG_B = 'k17organizationb';

const LINK_URLS = {
  returnUrl: 'https://omni.example.test/app/organizations/a/payments?stripe=return',
  refreshUrl: 'https://omni.example.test/app/organizations/a/payments?stripe=refresh',
};

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  // convex-test types each argument list through a conditional type that ActionCtx's generics do
  // not satisfy, though the calls are the same.
  const ctx = { runQuery: t.query, runMutation: t.mutation } as StripeGatewayCtx;
  return { t, gateway: stripeGateway(ctx), calls: () => t.query(internal.testing.readStripeCalls) };
}

const NO_DATABASE: StripeGatewayCtx = {
  runQuery: () => Promise.reject(new Error('the real gateway ran a query')),
  runMutation: () => Promise.reject(new Error('the real gateway ran a mutation')),
};

function stripeResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Request-Id': 'req_fixture' },
  });
}

function requestUrl(input: RequestInfo | URL): URL {
  return new URL(input instanceof Request ? input.url : input);
}

function stubFetch(respond: (url: URL) => Response) {
  const fetchSpy = vi.fn<typeof fetch>((input) => Promise.resolve(respond(requestUrl(input))));
  vi.stubGlobal('fetch', fetchSpy);
  return fetchSpy;
}

function requestHeaders(fetchSpy: ReturnType<typeof stubFetch>, index: number): Headers {
  return new Headers(fetchSpy.mock.calls[index]?.[1]?.headers);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('fake gateway, with IS_TEST "true"', () => {
  beforeEach(() => {
    vi.stubEnv('IS_TEST', 'true');
  });

  test('accountLinks.create returns the return URL, expiring in 5 minutes, and records the call', async () => {
    const { gateway, calls } = setup();

    const link = await gateway.accountLinks.create(
      { account: `acct_fake_${ORG_A}`, ...LINK_URLS },
      { idempotencyKey: 'account-link:attempt-1' },
    );

    expect(link).toEqual({ url: LINK_URLS.returnUrl, expiresAt: NOW + FIVE_MINUTES });
    expect(await calls()).toEqual([
      {
        operation: 'accountLinks.create',
        account: `acct_fake_${ORG_A}`,
        idempotencyKey: 'account-link:attempt-1',
      },
    ]);
  });

  test('the record mutation keeps an amount and a fee, and readStripeCalls returns both', async () => {
    const { t, calls } = setup();

    await t.mutation(internal.stripe.fakeGateway.recordCall, {
      operation: 'accounts.create',
      account: `acct_fake_${ORG_A}`,
      idempotencyKey: `account-create:${ORG_A}`,
      amount: 5000,
      fee: 600,
    });

    expect(await calls()).toEqual([
      {
        operation: 'accounts.create',
        account: `acct_fake_${ORG_A}`,
        idempotencyKey: `account-create:${ORG_A}`,
        amount: 5000,
        fee: 600,
      },
    ]);
  });

  test('accounts.create returns the same id for the same key, and another for another organization', async () => {
    const { gateway, calls } = setup();
    const create = (organizationId: string) =>
      gateway.accounts.create(
        { displayName: 'Gulf Coast Sport & Social' },
        { idempotencyKey: `account-create:${organizationId}` },
      );

    const first = await create(ORG_A);
    const retry = await create(ORG_A);
    const other = await create(ORG_B);

    expect(first).toEqual({ id: `acct_fake_${ORG_A}` });
    expect(retry).toEqual(first);
    expect(other).toEqual({ id: `acct_fake_${ORG_B}` });
    expect(await calls()).toEqual([
      {
        operation: 'accounts.create',
        account: `acct_fake_${ORG_A}`,
        idempotencyKey: `account-create:${ORG_A}`,
      },
      {
        operation: 'accounts.create',
        account: `acct_fake_${ORG_A}`,
        idempotencyKey: `account-create:${ORG_A}`,
      },
      {
        operation: 'accounts.create',
        account: `acct_fake_${ORG_B}`,
        idempotencyKey: `account-create:${ORG_B}`,
      },
    ]);
  });

  test('accounts.create refuses a key that does not name an organization', async () => {
    const { gateway, calls } = setup();
    for (const idempotencyKey of ['account-create:', 'account-link:attempt-1', ORG_A]) {
      await expect(
        gateway.accounts.create({ displayName: 'A' }, { idempotencyKey }),
      ).rejects.toThrow(/account-create:<organizationId>/);
    }
    expect(await calls()).toEqual([]);
  });

  test('accounts.retrieve throws resource_missing for an id no accounts.create returned', async () => {
    const { gateway, calls } = setup();
    await gateway.accounts.create(
      { displayName: 'A' },
      { idempotencyKey: `account-create:${ORG_A}` },
    );

    await expect(gateway.accounts.retrieve(`acct_fake_${ORG_B}`)).rejects.toThrow(
      'resource_missing',
    );
    expect((await calls()).at(-1)).toEqual({
      operation: 'accounts.retrieve',
      account: `acct_fake_${ORG_B}`,
    });
  });

  test('accounts.retrieve returns a created account with no requirements due, recording no idempotency key', async () => {
    const { gateway, calls } = setup();
    const { id } = await gateway.accounts.create(
      { displayName: 'A' },
      { idempotencyKey: `account-create:${ORG_A}` },
    );

    expect(await gateway.accounts.retrieve(id)).toEqual({
      id,
      cardPaymentsActive: true,
      requirementsDue: [],
    });
    expect((await calls()).at(-1)).toEqual({ operation: 'accounts.retrieve', account: id });
  });

  test('testing:reset clears the recorded calls', async () => {
    const { t, gateway, calls } = setup();
    await gateway.accounts.create(
      { displayName: 'A' },
      { idempotencyKey: `account-create:${ORG_A}` },
    );
    expect(await calls()).toHaveLength(1);

    await t.action(internal.testing.reset, {});

    expect(await calls()).toEqual([]);
  });

  test('answers even when STRIPE_SECRET_KEY is set, and never calls fetch', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    const fetchSpy = stubFetch(() => stripeResponse({}));
    const { gateway } = setup();

    const { id } = await gateway.accounts.create(
      { displayName: 'A' },
      { idempotencyKey: `account-create:${ORG_A}` },
    );
    await gateway.accountLinks.create(
      { account: id, ...LINK_URLS },
      { idempotencyKey: 'account-link:attempt-1' },
    );
    await gateway.accounts.retrieve(id);

    expect(id).toBe(`acct_fake_${ORG_A}`);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('real gateway, without IS_TEST', () => {
  test('throws stripe_not_configured with no STRIPE_SECRET_KEY, before any fetch', async () => {
    for (const key of [undefined, '']) {
      vi.stubEnv('STRIPE_SECRET_KEY', key);
      const fetchSpy = stubFetch(() => stripeResponse({}));
      const gateway = stripeGateway(NO_DATABASE);

      await expect(
        gateway.accounts.create(
          { displayName: 'A' },
          { idempotencyKey: `account-create:${ORG_A}` },
        ),
      ).rejects.toThrow('stripe_not_configured');
      await expect(
        gateway.accountLinks.create(
          { account: 'acct_1', ...LINK_URLS },
          { idempotencyKey: 'account-link:attempt-1' },
        ),
      ).rejects.toThrow('stripe_not_configured');
      await expect(gateway.accounts.retrieve('acct_1')).rejects.toThrow('stripe_not_configured');
      expect(fetchSpy).not.toHaveBeenCalled();
    }
  });

  test('sends the pinned Stripe-Version and the given Idempotency-Key, and no Stripe-Account', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    const fetchSpy = stubFetch((url) =>
      url.pathname === '/v2/core/accounts'
        ? stripeResponse({ id: 'acct_1', object: 'v2.core.account' })
        : stripeResponse({
            object: 'v2.core.account_link',
            account: 'acct_1',
            url: 'https://connect.stripe.com/setup/fixture',
            expires_at: '2030-05-20T12:05:00.000Z',
          }),
    );
    const gateway = stripeGateway(NO_DATABASE);

    const account = await gateway.accounts.create(
      { displayName: 'Gulf Coast Sport & Social' },
      { idempotencyKey: `account-create:${ORG_A}` },
    );
    const link = await gateway.accountLinks.create(
      { account: account.id, ...LINK_URLS },
      { idempotencyKey: 'account-link:attempt-1' },
    );

    expect(account).toEqual({ id: 'acct_1' });
    expect(link).toEqual({
      url: 'https://connect.stripe.com/setup/fixture',
      expiresAt: Date.parse('2030-05-20T12:05:00.000Z'),
    });
    expect(fetchSpy.mock.calls.map(([input]) => requestUrl(input).pathname)).toEqual([
      '/v2/core/accounts',
      '/v2/core/account_links',
    ]);
    const sent = [0, 1].map((index) => requestHeaders(fetchSpy, index));
    expect(sent.map((headers) => headers.get('Stripe-Version'))).toEqual([
      '2026-09-30.endive',
      '2026-09-30.endive',
    ]);
    expect(sent.map((headers) => headers.get('Idempotency-Key'))).toEqual([
      `account-create:${ORG_A}`,
      'account-link:attempt-1',
    ]);
    expect(sent.map((headers) => headers.has('Stripe-Account'))).toEqual([false, false]);
  });

  test('accounts.create asks for a full-Dashboard account where Stripe collects fees and carries losses, as a merchant and a customer', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    const fetchSpy = stubFetch(() => stripeResponse({ id: 'acct_1', object: 'v2.core.account' }));

    await stripeGateway(NO_DATABASE).accounts.create(
      { displayName: 'Gulf Coast Sport & Social', contactEmail: 'owner@example.test' },
      { idempotencyKey: `account-create:${ORG_A}` },
    );

    const body = fetchSpy.mock.calls[0]?.[1]?.body;
    expect(typeof body).toBe('string');
    expect(JSON.parse(body as string)).toEqual({
      display_name: 'Gulf Coast Sport & Social',
      contact_email: 'owner@example.test',
      dashboard: 'full',
      identity: { country: 'us' },
      defaults: {
        currency: 'usd',
        responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
      },
      configuration: {
        customer: {},
        merchant: { capabilities: { card_payments: { requested: true } } },
      },
    });
  });

  test('accounts.retrieve reports active card payments and only the requirements the organization must act on now', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    const entry = (description: string, from: string, deadline: string) => ({
      description,
      awaiting_action_from: from,
      minimum_deadline: { status: deadline },
      errors: [],
      impact: {},
      requested_reasons: [],
    });
    const fetchSpy = stubFetch(() =>
      stripeResponse({
        id: 'acct_1',
        object: 'v2.core.account',
        configuration: { merchant: { capabilities: { card_payments: { status: 'active' } } } },
        requirements: {
          entries: [
            entry('Bank account', 'user', 'currently_due'),
            entry('Identity document', 'user', 'past_due'),
            entry('Tax ID', 'user', 'eventually_due'),
            entry('Stripe review', 'stripe', 'currently_due'),
          ],
        },
      }),
    );

    expect(await stripeGateway(NO_DATABASE).accounts.retrieve('acct_1')).toEqual({
      id: 'acct_1',
      cardPaymentsActive: true,
      requirementsDue: ['Bank account', 'Identity document'],
    });
    const [[input]] = fetchSpy.mock.calls as [[RequestInfo | URL]];
    const url = requestUrl(input);
    expect(url.pathname).toBe('/v2/core/accounts/acct_1');
    expect(decodeURIComponent(url.search)).toContain('configuration.merchant');
    expect(decodeURIComponent(url.search)).toContain('requirements');
  });

  test('accounts.retrieve reports card payments inactive when the capability is not active or absent', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    for (const configuration of [
      { merchant: { capabilities: { card_payments: { status: 'pending' } } } },
      undefined,
    ]) {
      stubFetch(() => stripeResponse({ id: 'acct_1', object: 'v2.core.account', configuration }));
      expect(await stripeGateway(NO_DATABASE).accounts.retrieve('acct_1')).toEqual({
        id: 'acct_1',
        cardPaymentsActive: false,
        requirementsDue: [],
      });
    }
  });

  test('accounts.retrieve passes on a Stripe error other than 404 as it is', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    stubFetch(() =>
      stripeResponse(
        { error: { type: 'invalid_request_error', message: 'Permission denied' } },
        403,
      ),
    );

    const failure: unknown = await stripeGateway(NO_DATABASE)
      .accounts.retrieve('acct_other')
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(StripeGatewayError);
  });

  test('accounts.retrieve throws resource_missing when Stripe answers 404', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
    stubFetch(() =>
      stripeResponse(
        {
          error: {
            type: 'invalid_request_error',
            code: 'resource_missing',
            message: 'No such account',
          },
        },
        404,
      ),
    );

    await expect(stripeGateway(NO_DATABASE).accounts.retrieve('acct_missing')).rejects.toThrow(
      'resource_missing',
    );
  });
});

describe('test-only functions, without IS_TEST "true"', () => {
  test('testing:readStripeCalls, testing:reset, and the fake record mutation refuse to run', async () => {
    const t = convexTest(schema, modules);
    betterAuthTest.register(t, 'betterAuth');

    await expect(t.query(internal.testing.readStripeCalls)).rejects.toThrow(/IS_TEST/);
    await expect(t.action(internal.testing.reset)).rejects.toThrow(/IS_TEST/);
    await expect(
      t.mutation(internal.stripe.fakeGateway.recordCall, { operation: 'accounts.retrieve' }),
    ).rejects.toThrow(/IS_TEST/);
  });
});
