/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import type { Doc } from '../_generated/dataModel';
import { FORBIDDEN_CODE } from '../lib/forbidden';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from '../lib/previewOrigin';
import {
  ACCOUNT,
  MINUTE,
  NOW,
  PARENTS,
  paymentWorld,
  stubPaymentEnv,
  waitingChecks,
  type PaymentWorld,
} from '../paymentWorld.setup';

// Clearly fake and too short for Stripe's key format, so secret scanning never flags it.
const TEST_KEY = 'sk_test_fixture';
const PRODUCTION_ORIGIN = 'https://charming-longma-28c00d.netlify.app';
const SECOND = 1_000;
const PAST_EARLY_CHECK_MS = 9 * SECOND;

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

const RESERVED = ['entry reserved', 'slot reserved', 'slot reserved', 'slot reserved'];

const fetchSpy = vi.fn<typeof fetch>();

function stripeAnswers(status: number, body: unknown) {
  fetchSpy.mockImplementation(() => Promise.resolve(Response.json(body, { status })));
}

const recordedCalls = ({ t }: PaymentWorld) =>
  t.run((ctx) => ctx.db.query('testStripeCalls').collect());

const check = ({ t }: PaymentWorld, { _id }: Doc<'payments'>) =>
  t.action(internal.payments.checkCheckout, { paymentId: _id });

async function advance({ t }: PaymentWorld, ms: number) {
  vi.advanceTimersByTime(ms);
  await t.finishInProgressScheduledFunctions();
}

async function stagingWithCheckout() {
  const world = await paymentWorld();
  await world.start();
  return { world, payment: await world.onlyPayment() };
}

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? (failure.data as { code?: unknown }).code : failure;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  deploymentWith({});
  fetchSpy.mockReset().mockRejectedValue(new Error('the network was called'));
  vi.stubGlobal('fetch', fetchSpy);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a Checkout on staging, with no key', () => {
  test('is not closed, and still ends as paid, when the account is restricted', async () => {
    const { world, payment } = await stagingWithCheckout();
    await world.setAccountStatus('restricted');

    await world.t.mutation(internal.payments.expireOpenCheckouts, { organizationId: world.a });
    await advance(world, 1);
    await advance(world, 1);
    expect(vi.mocked(console.error).mock.calls.flat()).toEqual([
      `Checkout of payment ${payment._id} was not closed: checkout_not_open`,
    ]);
    await advance(world, PAST_EARLY_CHECK_MS);

    expect((await world.onlyPayment()).status).toBe('paid');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test.each(PARENTS)(
    'is paid by itself 8 seconds after the press in a %s, with every place carried and no network',
    async (parent) => {
      const world = await paymentWorld({ parent, minimumRosterSize: 4 });
      expect(await world.teamPayment()).toMatchObject({ state: 'due', availability: 'available' });

      const { url } = await world.start();

      const payment = await world.onlyPayment();
      expect(url).toBe(`${STAGING_ORIGIN}/app/teams/${world.teamId}?payment=${payment._id}`);
      await advance(world, 7 * SECOND);
      expect(await world.teamPayment()).toMatchObject({ state: 'pending', paymentId: payment._id });
      expect(await world.places()).toEqual(RESERVED);

      await advance(world, 2 * SECOND);

      expect(await world.teamPayment()).toMatchObject({ state: 'paid', paymentId: payment._id });
      expect(await world.onlyPayment()).toMatchObject({
        status: 'paid',
        paymentIntentId: `pi_fake_${payment._id}`,
      });
      expect(await world.places()).toEqual([
        'entry carried',
        'slot prepaid_slot',
        'slot prepaid_slot',
        'slot prepaid_slot',
      ]);
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  test('takes a guardian’s payment for their minor from Pay to paid, on the page they came from', async () => {
    const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 6_000 });
    const entryId = await world.join(world.guardian, 'Leo Ray');
    expect(await world.playerPayments(world.guardian)).toMatchObject({
      own: [{ state: 'due', amountCents: 6_000 }],
      availability: 'available',
    });

    const { url } = await world.startPlayer(world.guardian, entryId);

    const { _id: paymentId } = await world.onlyPayment();
    expect(url).toBe(`${STAGING_ORIGIN}/app/teams/${world.teamId}?playerPayment=${paymentId}`);
    await advance(world, PAST_EARLY_CHECK_MS);
    expect(await world.playerPayments(world.guardian)).toMatchObject({
      own: [{ state: 'paid', paymentId }],
    });
    expect(await world.places()).toEqual(['entry carried']);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test('bills the organization the part of the fee the payment could not carry, once', async () => {
    const world = await paymentWorld({ teamPriceCents: 850, rostered: 6 });
    await world.start();
    const payment = await world.onlyPayment();
    await advance(world, PAST_EARLY_CHECK_MS);
    expect((await world.onlyPayment()).status).toBe('paid');

    await check(world, payment);

    const { fees, groups } = await world.billed();
    expect(fees.map(({ paymentId, amountCents }) => [paymentId, amountCents])).toEqual([
      [payment._id, 400],
    ]);
    expect(groups.map(({ count, amountCents }) => [count, amountCents])).toEqual([[1, 400]]);
  });

  test('stays as it is when the check runs again', async () => {
    const { world, payment } = await stagingWithCheckout();
    await advance(world, PAST_EARLY_CHECK_MS);
    const paid = await world.onlyPayment();
    const places = await world.places();
    expect(paid.status).toBe('paid');

    await check(world, payment);
    await world.t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(await world.onlyPayment()).toEqual(paid);
    expect(await world.places()).toEqual(places);
    expect(await waitingChecks(world)).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  test('leaves nothing behind when the data is reset before its check', async () => {
    const { world, payment } = await stagingWithCheckout();
    await world.t.action(internal.testing.reset, {});

    await check(world, payment);
    await world.t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(await world.payments()).toEqual([]);
    expect(await recordedCalls(world)).toEqual([]);
    expect(await waitingChecks(world)).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
  });

  test('stays pending for a session id that no create returned', async () => {
    const { world, payment } = await stagingWithCheckout();
    await world.patchPayment(payment._id, { checkoutSessionId: 'cs_fake_unknown' });

    await advance(world, PAST_EARLY_CHECK_MS);

    expect((await world.onlyPayment()).status).toBe('pending');
    expect(await world.places()).toEqual(RESERVED);
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [`Checkout check failed for payment ${payment._id}: resource_missing`],
    ]);
  });

  test('is refused to everyone but the captain, with nothing reserved', async () => {
    const world = await paymentWorld({ rostered: 2 });
    const teammate = { name: 'player-1', authUserId: 'auth-player-1' };

    for (const who of [teammate, world.admin, world.leagueOrganizer, world.stranger]) {
      expect(await refusal(world.start(who))).toBe(FORBIDDEN_CODE);
    }
    await expect(
      world.t.action(api.payments.start, { kind: 'team', teamId: world.teamId }),
    ).rejects.toThrow('Sign in required');

    expect(await world.payments()).toEqual([]);
    expect(await recordedCalls(world)).toEqual([]);
  });
});

test('with IS_TEST and the staging values, a Checkout stays open and gets no early check', async () => {
  deploymentWith({ IS_TEST: 'true' });
  const { world, payment } = await stagingWithCheckout();

  expect(await waitingChecks(world)).toEqual([payment.createdAt + 50 * MINUTE]);
  await check(world, payment);

  expect(await world.onlyPayment()).toEqual(payment);
  expect(
    await world.t.query(internal.stripe.fakeGateway.checkoutSession, {
      sessionId: payment.checkoutSessionId!,
      account: ACCOUNT,
    }),
  ).toMatchObject({ status: 'open', paymentStatus: 'unpaid' });
});

test('with a key and the staging values, Stripe opens the Checkout and it gets no early check', async () => {
  deploymentWith({ STRIPE_SECRET_KEY: TEST_KEY });
  stripeAnswers(200, { id: 'cs_1', url: 'https://checkout.example.test/cs_1' });
  const world = await paymentWorld();

  expect(await world.start()).toEqual({ url: 'https://checkout.example.test/cs_1' });

  expect(fetchSpy).toHaveBeenCalledOnce();
  const payment = await world.onlyPayment();
  expect(payment.checkoutSessionId).toBe('cs_1');
  expect(await waitingChecks(world)).toEqual([payment.createdAt + 50 * MINUTE]);
  expect(await recordedCalls(world)).toEqual([]);
});

const NO_KEY_ELSEWHERE = [
  ['the production SITE_URL', { SITE_URL: PRODUCTION_ORIGIN }, 'payments_not_configured'],
  ['no SITE_URL', { SITE_URL: undefined }, 'payments_not_configured'],
  ['no PREVIEW_ORIGIN_PATTERN', { PREVIEW_ORIGIN_PATTERN: undefined }, 'payments_unavailable'],
  [
    'another PREVIEW_ORIGIN_PATTERN',
    { PREVIEW_ORIGIN_PATTERN: '^https://.*$' },
    'payments_unavailable',
  ],
  ['no AUTH_EMAIL_DISABLED', { AUTH_EMAIL_DISABLED: undefined }, 'payments_not_configured'],
  ['AUTH_EMAIL_DISABLED "false"', { AUTH_EMAIL_DISABLED: 'false' }, 'payments_not_configured'],
] as const;

describe('a simulated Checkout is never paid once the deployment is not staging', () => {
  async function expectStillPending(world: PaymentWorld, payment: Doc<'payments'>) {
    await check(world, payment);

    expect(await world.onlyPayment()).toEqual(payment);
    expect(await world.places()).toEqual(RESERVED);
    await expect(
      world.t.query(internal.stripe.fakeGateway.checkoutSession, {
        sessionId: payment.checkoutSessionId!,
        account: payment.stripeAccountId,
      }),
    ).rejects.toThrow(/Fake Stripe gateway refused/);
  }

  test.each(NO_KEY_ELSEWHERE)('with no key and %s', async (_, variables) => {
    const { world, payment } = await stagingWithCheckout();
    deploymentWith(variables);

    await expectStillPending(world, payment);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [`Checkout check failed for payment ${payment._id}: stripe_not_configured`],
    ]);
  });

  test.each([
    ['the staging values', {}],
    ['the production SITE_URL', { SITE_URL: PRODUCTION_ORIGIN }],
  ])('with a key and %s', async (_, variables) => {
    const { world, payment } = await stagingWithCheckout();
    deploymentWith({ ...variables, STRIPE_SECRET_KEY: TEST_KEY });
    stripeAnswers(404, { error: { type: 'invalid_request_error', code: 'resource_missing' } });

    await expectStillPending(world, payment);

    expect(fetchSpy).toHaveBeenCalled();
  });
});

test.each(NO_KEY_ELSEWHERE)(
  'with no key and %s, Pay is refused and reserves nothing',
  async (_, variables, code) => {
    deploymentWith(variables);
    const world = await paymentWorld();

    expect(await refusal(world.start())).toBe(code);

    expect(await world.payments()).toEqual([]);
    expect(await world.places()).toEqual([]);
    expect(await waitingChecks(world)).toEqual([]);
    expect(await recordedCalls(world)).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  },
);
