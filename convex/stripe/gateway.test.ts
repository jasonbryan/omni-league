/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import type { CheckoutSessionParams } from '../lib/payments';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from '../lib/previewOrigin';
import schema from '../schema';
import { modules } from '../test.setup';
import {
  isFinalFailure,
  StripeGatewayError,
  stripeGateway,
  type StripeGatewayCtx,
} from './gateway';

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

const PAYMENT = 'k17paymenta' as Id<'payments'>;
const TEAM_PAGE = 'https://omni.example.test/app/teams/team-a';

const CHECKOUT: CheckoutSessionParams = {
  paymentId: PAYMENT,
  organizationId: ORG_A as Id<'organizations'>,
  lineItems: [
    { name: 'Summer 2030 team price: Sand Sharks', amount: 40_000 },
    { name: 'Platform fee', amount: 2_000 },
  ],
  customerEmail: 'captain@example.test',
  successUrl: `${TEAM_PAGE}?payment=${PAYMENT}`,
  cancelUrl: `${TEAM_PAGE}?payment=cancelled`,
  expiresAt: NOW + 35 * 60 * 1000 + 999,
  applicationFee: 2_000,
};
const CHECKOUT_REQUEST = { idempotencyKey: `checkout:${PAYMENT}`, stripeAccount: 'acct_a' };

const EXPIRE_REQUEST = {
  idempotencyKey: `checkout-expire:${PAYMENT}`,
  stripeAccount: 'acct_a',
};

const BILL = 'k17billa';
const INVOICE = { platformBillId: BILL, stripeAccountId: 'acct_a' };
const INVOICE_REQUEST = { idempotencyKey: `invoice:${BILL}` };
const ITEM = {
  billedFeeGroupId: 'k17groupa',
  stripeInvoiceId: `in_fake_${BILL}`,
  stripeAccountId: 'acct_a',
  description: 'Coed 4s · Summer 2030 · Free season: 3 players',
  amountCents: 600,
};
const ITEM_REQUEST = { idempotencyKey: `invoice-item:${ITEM.billedFeeGroupId}` };
const FINALIZE_REQUEST = { idempotencyKey: `invoice-finalize:${BILL}` };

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

  test('checkout.sessions.create returns the success URL and records the total and the fee', async () => {
    const { gateway, calls } = setup();

    const session = await gateway.checkout.sessions.create(CHECKOUT, CHECKOUT_REQUEST);
    await gateway.checkout.sessions.create({ ...CHECKOUT, applicationFee: 0 }, CHECKOUT_REQUEST);

    expect(session).toEqual({ id: `cs_fake_${PAYMENT}`, url: CHECKOUT.successUrl });
    const call = {
      operation: 'checkout.sessions.create',
      account: 'acct_a',
      idempotencyKey: `checkout:${PAYMENT}`,
      amount: 42_000,
    };
    expect(await calls()).toEqual([{ ...call, fee: 2_000 }, call]);
  });

  test('checkout.sessions.retrieve reads a created session as open until a test sets it', async () => {
    const { t, gateway, calls } = setup();
    const { id } = await gateway.checkout.sessions.create(CHECKOUT, CHECKOUT_REQUEST);
    const retrieve = () => gateway.checkout.sessions.retrieve(id, { stripeAccount: 'acct_a' });

    const session = {
      id,
      status: 'open',
      paymentStatus: 'unpaid',
      amountTotal: 42_000,
      currency: 'usd',
      paymentIntent: null,
    };
    expect(await retrieve()).toEqual(session);
    expect((await calls()).at(-1)).toEqual({
      operation: 'checkout.sessions.retrieve',
      account: 'acct_a',
    });

    for (const paymentIntentStatus of ['processing', 'succeeded']) {
      await t.mutation(internal.testing.setFakeCheckoutSession, {
        sessionId: id,
        status: 'complete',
        paymentStatus: 'paid',
        paymentIntentStatus,
      });
      expect(await retrieve()).toEqual({
        ...session,
        status: 'complete',
        paymentStatus: 'paid',
        paymentIntent: { id: `pi_fake_${PAYMENT}`, status: paymentIntentStatus },
      });
    }
  });

  test('checkout.sessions.expire closes an open session once, and records the call with its key', async () => {
    const { t, gateway, calls } = setup();
    const { id } = await gateway.checkout.sessions.create(CHECKOUT, CHECKOUT_REQUEST);
    await t.mutation(internal.testing.setFakeCheckoutSession, {
      sessionId: id,
      status: 'open',
      paymentStatus: 'unpaid',
    });

    await gateway.checkout.sessions.expire(id, EXPIRE_REQUEST);

    expect((await calls()).at(-1)).toEqual({
      operation: 'checkout.sessions.expire',
      account: 'acct_a',
      idempotencyKey: `checkout-expire:${PAYMENT}`,
    });
    expect(await gateway.checkout.sessions.retrieve(id, { stripeAccount: 'acct_a' })).toMatchObject(
      { status: 'expired', paymentStatus: 'unpaid' },
    );
    await expect(gateway.checkout.sessions.expire(id, EXPIRE_REQUEST)).rejects.toThrow(
      'checkout_not_open',
    );
  });

  test('checkout.sessions.expire refuses a completed session, and one no create made on the account', async () => {
    const { t, gateway } = setup();
    const { id } = await gateway.checkout.sessions.create(CHECKOUT, CHECKOUT_REQUEST);
    await expect(
      gateway.checkout.sessions.expire(id, { ...EXPIRE_REQUEST, stripeAccount: 'acct_b' }),
    ).rejects.toThrow('resource_missing');
    const paid = { status: 'complete', paymentStatus: 'paid' } as const;
    await t.mutation(internal.testing.setFakeCheckoutSession, { sessionId: id, ...paid });

    await expect(gateway.checkout.sessions.expire(id, EXPIRE_REQUEST)).rejects.toThrow(
      'checkout_not_open',
    );
    expect(await gateway.checkout.sessions.retrieve(id, { stripeAccount: 'acct_a' })).toMatchObject(
      paid,
    );
  });

  test('checkout.sessions.retrieve throws resource_missing for a session no create made on the account', async () => {
    const { gateway } = setup();
    const { id } = await gateway.checkout.sessions.create(CHECKOUT, CHECKOUT_REQUEST);

    for (const [sessionId, stripeAccount] of [
      [id, 'acct_b'],
      ['cs_fake_other', 'acct_a'],
      ['cs_real', 'acct_a'],
    ] as const) {
      await expect(
        gateway.checkout.sessions.retrieve(sessionId, { stripeAccount }),
      ).rejects.toThrow('resource_missing');
    }
  });

  test('an invoice totals its items, replays each repeated key, and is finalized once', async () => {
    const { gateway, calls } = setup();
    const id = `in_fake_${BILL}`;
    const second = {
      ...ITEM,
      billedFeeGroupId: 'k17groupb',
      amountCents: 250,
    };
    const create = async () => {
      expect(await gateway.invoices.create(INVOICE, INVOICE_REQUEST)).toEqual({ id });
      expect(await gateway.invoiceItems.create(ITEM, ITEM_REQUEST)).toEqual({
        id: 'ii_fake_k17groupa',
      });
    };
    await create();
    const draft = {
      id,
      status: 'draft',
      stripeAccountId: 'acct_a',
      currency: 'usd',
      total: 600,
      hostedInvoiceUrl: null,
      dueAt: NOW + 14 * 24 * 60 * 60 * 1000,
    };
    expect(await gateway.invoices.retrieve(id)).toEqual({ ...draft, paymentProcessing: false });
    await gateway.invoiceItems.create(second, { idempotencyKey: 'invoice-item:k17groupb' });
    await create();

    const open = {
      ...draft,
      status: 'open',
      total: 850,
      hostedInvoiceUrl: `https://invoice.example.test/${id}`,
    };
    expect(await gateway.invoices.finalize(id, FINALIZE_REQUEST)).toEqual(open);
    expect(await gateway.invoices.finalize(id, FINALIZE_REQUEST)).toEqual(open);
    expect(await gateway.invoices.retrieve(id)).toEqual({ ...open, paymentProcessing: false });
    await expect(
      gateway.invoices.finalize(id, { idempotencyKey: 'invoice-finalize:other' }),
    ).rejects.toThrow('Only a draft invoice is finalized');
    expect((await calls()).slice(0, 2)).toEqual([
      { operation: 'invoices.create', account: 'acct_a', ...INVOICE_REQUEST },
      { operation: 'invoiceItems.create', account: 'acct_a', ...ITEM_REQUEST, amount: 600 },
    ]);
  });

  test('answers what a test set about a processing payment, and nothing for null', async () => {
    const { t, gateway } = setup();
    const { id } = await gateway.invoices.create(INVOICE, INVOICE_REQUEST);
    const answers = [];
    for (const paymentProcessing of [true, null, false]) {
      await t.run(async (ctx) => {
        const invoice = await ctx.db.query('testInvoices').first();
        await ctx.db.patch('testInvoices', invoice!._id, { paymentProcessing });
      });
      answers.push((await gateway.invoices.retrieve(id)).paymentProcessing);
    }
    expect(answers).toEqual([true, undefined, false]);
  });

  test('refuses an invoice key that comes back with other parameters, and forgets one after a day', async () => {
    const { gateway } = setup();
    await gateway.invoices.create(INVOICE, INVOICE_REQUEST);
    await gateway.invoiceItems.create(ITEM, ITEM_REQUEST);
    const other = 'other parameters';
    await expect(
      gateway.invoices.create({ ...INVOICE, stripeAccountId: 'acct_b' }, INVOICE_REQUEST),
    ).rejects.toThrow(other);
    await expect(
      gateway.invoiceItems.create({ ...ITEM, description: 'Renamed' }, ITEM_REQUEST),
    ).rejects.toThrow(other);

    vi.setSystemTime(NOW + 24 * 60 * 60 * 1000 + FIVE_MINUTES);
    expect(await gateway.invoiceItems.create(ITEM, ITEM_REQUEST)).toEqual({
      id: 'ii_fake_k17groupa_2',
    });
    expect((await gateway.invoices.retrieve(ITEM.stripeInvoiceId)).total).toBe(1_200);
    expect(await gateway.invoices.create(INVOICE, INVOICE_REQUEST)).toEqual({
      id: `in_fake_${BILL}_2`,
    });
  });

  test('an invoice no create returned, or of another account, is resource_missing', async () => {
    const { gateway } = setup();
    const missing = 'resource_missing';
    await expect(gateway.invoices.retrieve('in_other')).rejects.toThrow(missing);
    await expect(gateway.invoices.finalize('in_other', FINALIZE_REQUEST)).rejects.toThrow(missing);
    await gateway.invoices.create(INVOICE, INVOICE_REQUEST);
    await expect(
      gateway.invoiceItems.create({ ...ITEM, stripeAccountId: 'acct_b' }, ITEM_REQUEST),
    ).rejects.toThrow(missing);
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

describe('fake Checkout Sessions on staging, with no key', () => {
  beforeEach(() => {
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('STRIPE_SECRET_KEY', undefined);
    vi.stubEnv('SITE_URL', STAGING_ORIGIN);
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
  });

  test('retrieve reads a created session as paid, with the amount and PaymentIntent of its payment', async () => {
    const { gateway } = setup();
    const { id } = await gateway.checkout.sessions.create(CHECKOUT, CHECKOUT_REQUEST);

    expect(await gateway.checkout.sessions.retrieve(id, { stripeAccount: 'acct_a' })).toEqual({
      id,
      status: 'complete',
      paymentStatus: 'paid',
      amountTotal: 42_000,
      currency: 'usd',
      paymentIntent: { id: `pi_fake_${PAYMENT}`, status: 'succeeded' },
    });
  });

  test('retrieve throws resource_missing for a session no create made on the account', async () => {
    const { gateway } = setup();
    const { id } = await gateway.checkout.sessions.create(CHECKOUT, CHECKOUT_REQUEST);

    for (const [sessionId, stripeAccount] of [
      [id, 'acct_b'],
      ['cs_fake_other', 'acct_a'],
      ['cs_live_1', 'acct_a'],
    ] as const) {
      await expect(
        gateway.checkout.sessions.retrieve(sessionId, { stripeAccount }),
      ).rejects.toThrow('resource_missing');
    }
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

describe('real Checkout Sessions, without IS_TEST', () => {
  beforeEach(() => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
  });

  function stubSession(fields: Record<string, unknown> = {}) {
    return stubFetch(() =>
      stripeResponse({
        id: 'cs_1',
        object: 'checkout.session',
        url: 'https://checkout.stripe.com/c/pay/cs_1',
        ...fields,
      }),
    );
  }

  async function sentBody(params: CheckoutSessionParams): Promise<Record<string, string>> {
    const fetchSpy = stubSession();
    await stripeGateway(NO_DATABASE).checkout.sessions.create(params, CHECKOUT_REQUEST);
    return Object.fromEntries(new URLSearchParams(fetchSpy.mock.calls[0]?.[1]?.body as string));
  }

  test('create charges on the organization account, with the fee and no discounts', async () => {
    const fetchSpy = stubSession();

    const session = await stripeGateway(NO_DATABASE).checkout.sessions.create(
      CHECKOUT,
      CHECKOUT_REQUEST,
    );

    expect(session).toEqual({ id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' });
    const headers = requestHeaders(fetchSpy, 0);
    expect(headers.get('Stripe-Account')).toBe('acct_a');
    expect(headers.get('Idempotency-Key')).toBe(`checkout:${PAYMENT}`);
    expect(headers.get('Stripe-Version')).toBe('2026-09-30.endive');
    expect(await sentBody(CHECKOUT)).toEqual({
      mode: 'payment',
      ui_mode: 'hosted_page',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][unit_amount]': '40000',
      'line_items[0][price_data][product_data][name]': 'Summer 2030 team price: Sand Sharks',
      'line_items[1][quantity]': '1',
      'line_items[1][price_data][currency]': 'usd',
      'line_items[1][price_data][unit_amount]': '2000',
      'line_items[1][price_data][product_data][name]': 'Platform fee',
      'payment_intent_data[application_fee_amount]': '2000',
      client_reference_id: PAYMENT,
      'metadata[paymentId]': PAYMENT,
      'metadata[organizationId]': ORG_A,
      customer_email: 'captain@example.test',
      'adaptive_pricing[enabled]': 'false',
      success_url: CHECKOUT.successUrl,
      cancel_url: CHECKOUT.cancelUrl,
      expires_at: String(Math.floor(CHECKOUT.expiresAt / 1000)),
    });
  });

  test('create leaves out a fee of 0 and an email it does not have', async () => {
    const { customerEmail, ...withoutEmail } = CHECKOUT;

    const body = await sentBody({ ...withoutEmail, applicationFee: 0 });

    expect(Object.values(body)).not.toContain(customerEmail);

    expect(Object.keys(body).filter((name) => name.startsWith('payment_intent_data'))).toEqual([]);
    expect(body).not.toHaveProperty('customer_email');
  });

  test('create fails on a session with no URL', async () => {
    stubSession({ url: null });

    await expect(
      stripeGateway(NO_DATABASE).checkout.sessions.create(CHECKOUT, CHECKOUT_REQUEST),
    ).rejects.toThrow('no URL');
  });

  test('retrieve reads the PaymentIntent on the organization account, with no idempotency key', async () => {
    const fetchSpy = stubSession({
      status: 'complete',
      payment_status: 'unpaid',
      amount_total: 42_000,
      currency: 'usd',
      payment_intent: { id: 'pi_1', object: 'payment_intent', status: 'processing' },
    });

    const session = await stripeGateway(NO_DATABASE).checkout.sessions.retrieve('cs_1', {
      stripeAccount: 'acct_a',
    });

    expect(session).toEqual({
      id: 'cs_1',
      status: 'complete',
      paymentStatus: 'unpaid',
      amountTotal: 42_000,
      currency: 'usd',
      paymentIntent: { id: 'pi_1', status: 'processing' },
    });
    const url = requestUrl(fetchSpy.mock.calls[0][0]);
    expect(url.pathname).toBe('/v1/checkout/sessions/cs_1');
    expect([...url.searchParams]).toEqual([['expand[0]', 'payment_intent']]);
    const headers = requestHeaders(fetchSpy, 0);
    expect(headers.get('Stripe-Account')).toBe('acct_a');
    expect(headers.has('Idempotency-Key')).toBe(false);
  });

  test('expire closes the session on the organization account, with its key', async () => {
    const fetchSpy = stubSession({ status: 'expired' });

    await stripeGateway(NO_DATABASE).checkout.sessions.expire('cs_1', EXPIRE_REQUEST);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][1]?.method).toBe('POST');
    expect(requestUrl(fetchSpy.mock.calls[0][0]).pathname).toBe(
      '/v1/checkout/sessions/cs_1/expire',
    );
    const headers = requestHeaders(fetchSpy, 0);
    expect(headers.get('Stripe-Account')).toBe('acct_a');
    expect(headers.get('Idempotency-Key')).toBe(`checkout-expire:${PAYMENT}`);
  });

  test.each([
    {
      answer: 'a session that is not open',
      status: 400,
      type: 'invalid_request_error',
      final: true,
    },
    { answer: 'an outage', status: 500, type: 'api_error', final: false },
    { answer: 'too many requests', status: 429, type: 'rate_limit_error', final: false },
  ])('a failure to expire $answer is final: $final', async ({ status, type, final }) => {
    stubFetch(
      () =>
        new Response(JSON.stringify({ error: { type, message: 'No.' } }), {
          status,
          headers: { 'Content-Type': 'application/json', 'stripe-should-retry': 'false' },
        }),
    );

    const failure: unknown = await stripeGateway(NO_DATABASE)
      .checkout.sessions.expire('cs_1', EXPIRE_REQUEST)
      .catch((error: unknown) => error);

    expect(isFinalFailure(failure)).toBe(final);
  });
});

describe('real invoices, without IS_TEST', () => {
  beforeEach(() => {
    vi.stubEnv('STRIPE_SECRET_KEY', TEST_KEY);
  });

  const DUE_SECONDS = NOW / 1000 + 14 * 24 * 60 * 60;
  const STRIPE_INVOICE = {
    id: 'in_1',
    object: 'invoice',
    status: 'open',
    customer: 'cus_1',
    customer_account: 'acct_a',
    currency: 'usd',
    total: 600,
    hosted_invoice_url: 'https://invoice.stripe.com/i/in_1',
    due_date: DUE_SECONDS,
  };
  const ANSWER = {
    id: 'in_1',
    status: 'open',
    stripeAccountId: 'acct_a',
    currency: 'usd',
    total: 600,
    hostedInvoiceUrl: 'https://invoice.stripe.com/i/in_1',
    dueAt: DUE_SECONDS * 1000,
  };

  /** What the one request sent, as the platform itself: no `Stripe-Account`. */
  function sent(fetchSpy: ReturnType<typeof stubFetch>) {
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [[input, init]] = fetchSpy.mock.calls;
    const headers = requestHeaders(fetchSpy, 0);
    expect(headers.has('Stripe-Account')).toBe(false);
    return {
      request: `${init?.method ?? 'GET'} ${requestUrl(input).pathname}`,
      key: headers.get('Idempotency-Key'),
      body: Object.fromEntries(new URLSearchParams((init?.body as string | undefined) ?? '')),
    };
  }

  test('create bills the account by an emailed invoice, as a draft that takes no other waiting item', async () => {
    const fetchSpy = stubFetch(() => stripeResponse({ ...STRIPE_INVOICE, status: 'draft' }));

    const created = await stripeGateway(NO_DATABASE).invoices.create(INVOICE, INVOICE_REQUEST);

    expect(created).toEqual({ id: 'in_1' });
    expect(sent(fetchSpy)).toEqual({
      request: 'POST /v1/invoices',
      key: `invoice:${BILL}`,
      body: {
        customer_account: 'acct_a',
        currency: 'usd',
        collection_method: 'send_invoice',
        days_until_due: '14',
        auto_advance: 'false',
        pending_invoice_items_behavior: 'exclude',
        'payment_settings[payment_method_types][0]': 'card',
        'payment_settings[payment_method_types][1]': 'us_bank_account',
        'metadata[platformBillId]': BILL,
      },
    });
  });

  test('an item is attached to the invoice by its id', async () => {
    const fetchSpy = stubFetch(() => stripeResponse({ id: 'ii_1', object: 'invoiceitem' }));

    const created = await stripeGateway(NO_DATABASE).invoiceItems.create(
      { ...ITEM, stripeInvoiceId: 'in_1' },
      ITEM_REQUEST,
    );

    expect(created).toEqual({ id: 'ii_1' });
    expect(sent(fetchSpy)).toEqual({
      request: 'POST /v1/invoiceitems',
      key: `invoice-item:${ITEM.billedFeeGroupId}`,
      body: {
        customer_account: 'acct_a',
        invoice: 'in_1',
        amount: '600',
        currency: 'usd',
        description: ITEM.description,
        'metadata[billedFeeGroupId]': ITEM.billedFeeGroupId,
      },
    });
  });

  test('finalize lets Stripe advance the invoice, so that it is emailed', async () => {
    const fetchSpy = stubFetch(() => stripeResponse(STRIPE_INVOICE));

    const finalized = await stripeGateway(NO_DATABASE).invoices.finalize('in_1', FINALIZE_REQUEST);

    expect(finalized).toEqual(ANSWER);
    expect(sent(fetchSpy)).toEqual({
      request: 'POST /v1/invoices/in_1/finalize',
      key: `invoice-finalize:${BILL}`,
      body: { auto_advance: 'true' },
    });
  });

  test.each([
    { given: {}, answer: {} },
    {
      given: { status: 'draft', hosted_invoice_url: null, due_date: null, customer_account: null },
      answer: { status: 'draft', hostedInvoiceUrl: null, dueAt: null, stripeAccountId: null },
    },
    { given: { status: 'a_later_status' }, answer: { status: null } },
  ])('retrieve reads $given', async ({ given, answer }) => {
    const fetchSpy = stubFetch(() => stripeResponse({ ...STRIPE_INVOICE, ...given }));

    expect(await stripeGateway(NO_DATABASE).invoices.retrieve('in_1')).toEqual({
      ...ANSWER,
      ...answer,
    });
    expect(sent(fetchSpy)).toEqual({ request: 'GET /v1/invoices/in_1', key: null, body: {} });
    const [[input]] = fetchSpy.mock.calls;
    expect([...requestUrl(input).searchParams]).toEqual([
      ['expand[0]', 'payments.data.payment.payment_intent'],
    ]);
  });

  const intent = (status: string) => ({
    payment: { type: 'payment_intent', payment_intent: { id: 'pi_1', status } },
  });
  const UNEXPANDED = { payment: { type: 'payment_intent', payment_intent: 'pi_1' } };
  const CHARGE = { payment: { type: 'charge', charge: 'ch_1' } };

  test.each([
    { what: 'no payment', data: [], processing: false },
    { what: 'an unpaid one', data: [intent('requires_payment_method')], processing: false },
    { what: 'one that is no PaymentIntent', data: [CHARGE], processing: false },
    { what: 'a processing one', data: [intent('processing')], processing: true },
    {
      what: 'a processing one after a failed one',
      data: [intent('requires_payment_method'), intent('processing')],
      processing: true,
    },
    {
      what: 'one that Stripe did not expand',
      data: [intent('requires_payment_method'), UNEXPANDED],
      processing: undefined,
    },
    {
      what: 'more than the answer holds',
      data: [intent('requires_payment_method')],
      hasMore: true,
      processing: undefined,
    },
    {
      what: 'one that succeeded, on an invoice not marked paid yet',
      data: [intent('requires_payment_method'), intent('succeeded')],
      processing: undefined,
    },
    {
      what: 'one that succeeded, on a paid invoice',
      status: 'paid',
      data: [intent('succeeded')],
      processing: false,
    },
    {
      what: 'a processing one beside one that succeeded',
      data: [intent('succeeded'), intent('processing')],
      processing: true,
    },
  ])(
    'retrieve with $what answers $processing for a processing payment',
    async ({ status = 'open', data, hasMore = false, processing }) => {
      const payments = { object: 'list', data, has_more: hasMore };
      stubFetch(() => stripeResponse({ ...STRIPE_INVOICE, status, payments }));
      const invoice = await stripeGateway(NO_DATABASE).invoices.retrieve('in_1');
      expect(invoice.paymentProcessing).toBe(processing);
    },
  );
});

describe('test-only functions, without IS_TEST "true"', () => {
  test('testing:readStripeCalls, testing:reset, testing:setFakeCheckoutSession, and the fake record functions refuse to run', async () => {
    const t = convexTest(schema, modules);
    betterAuthTest.register(t, 'betterAuth');

    await expect(t.query(internal.testing.readStripeCalls)).rejects.toThrow(/IS_TEST/);
    await expect(t.action(internal.testing.reset)).rejects.toThrow(/IS_TEST/);
    await expect(
      t.mutation(internal.stripe.fakeGateway.recordCall, { operation: 'accounts.retrieve' }),
    ).rejects.toThrow(/IS_TEST/);
    await expect(
      t.query(internal.stripe.fakeGateway.checkoutSession, {
        sessionId: `cs_fake_${PAYMENT}`,
        account: 'acct_a',
      }),
    ).rejects.toThrow(/IS_TEST/);
    await expect(
      t.mutation(internal.testing.setFakeCheckoutSession, {
        sessionId: `cs_fake_${PAYMENT}`,
        status: 'expired',
        paymentStatus: 'unpaid',
      }),
    ).rejects.toThrow(/IS_TEST/);
    const {
      createInvoice,
      createInvoiceItem,
      expireCheckoutSession,
      finalizeInvoice,
      retrieveInvoice,
    } = internal.stripe.fakeGateway;
    const invoiceId = ITEM.stripeInvoiceId;
    for (const refused of [
      t.mutation(createInvoice, { platformBillId: BILL, account: 'acct_a', ...INVOICE_REQUEST }),
      t.mutation(createInvoiceItem, { ...ITEM, ...ITEM_REQUEST }),
      t.mutation(finalizeInvoice, { invoiceId, ...FINALIZE_REQUEST }),
      t.query(retrieveInvoice, { invoiceId }),
      t.mutation(expireCheckoutSession, { sessionId: `cs_fake_${PAYMENT}` }),
    ]) {
      await expect(refused).rejects.toThrow(/IS_TEST/);
    }
  });
});
