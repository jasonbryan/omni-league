/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import type { FunctionArgs } from 'convex/server';
import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import type { PaymentRefusal } from './lib/paymentRefusal';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import {
  addRosterEntry,
  insertTeamWithCaptain,
  insertTournamentTeamWithCaptain,
} from './lib/rosterWrites';
import { deleteUserRecord } from './lib/users';
import {
  ACCOUNT,
  checkoutEvent,
  deliver,
  disputeEvent,
  MINUTE,
  NOW,
  paymentWorld,
  refundEvent,
  SITE_URL,
  stubPaymentEnv,
  waitingChecks,
  type PaymentWorld,
} from './paymentWorld.setup';
import schema from './schema';
import { stripeGateway, type StripeCheckoutSession, type StripeGateway } from './stripe/gateway';
import { modules } from './test.setup';
import type { Person } from './tournamentWorld.setup';

vi.mock('./stripe/gateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./stripe/gateway')>();
  return { ...actual, stripeGateway: vi.fn(actual.stripeGateway) };
});

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

async function setup() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert('users', { authUserId: 'auth-a', name: 'A', adultConfirmedAt: 0 });
    await ctx.db.insert('users', { authUserId: 'auth-b', name: 'B', adultConfirmedAt: 0 });
  });
  return { t, a: t.withIdentity(identity('auth-a')), b: t.withIdentity(identity('auth-b')) };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('payments.configured', () => {
  test('is not configured with no key and no IS_TEST', async () => {
    for (const key of [undefined, '']) {
      vi.stubEnv('STRIPE_SECRET_KEY', key);
      const { a } = await setup();
      expect(await a.query(api.payments.configured, {})).toEqual({
        configured: false,
        simulated: false,
      });
    }
  });

  test('is configured and not simulated under IS_TEST, with no key', async () => {
    vi.stubEnv('IS_TEST', 'true');
    const { a } = await setup();
    expect(await a.query(api.payments.configured, {})).toEqual({
      configured: true,
      simulated: false,
    });
  });

  test('is configured and not simulated when the key is set', async () => {
    // Clearly fake and too short for Stripe's key format, so secret scanning never flags it.
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
    const { a } = await setup();
    expect(await a.query(api.payments.configured, {})).toEqual({
      configured: true,
      simulated: false,
    });
  });

  test('answers every signed-in user the same, since it takes no tenant', async () => {
    const { a, b } = await setup();
    expect(await b.query(api.payments.configured, {})).toEqual(
      await a.query(api.payments.configured, {}),
    );
  });

  test('throws Sign in required for an unauthenticated caller', async () => {
    const { t } = await setup();
    await expect(t.query(api.payments.configured, {})).rejects.toThrow('Sign in required');
  });

  test('throws Sign in required for an identity with no user row', async () => {
    const { t } = await setup();
    await expect(
      t.withIdentity(identity('auth-unknown')).query(api.payments.configured, {}),
    ).rejects.toThrow('Sign in required');
  });
});

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? (failure.data as { code?: unknown }).code : failure;
}

const refusalCode = (code: PaymentRefusal) => code;

/** The next Checkout Session create ends only when the test says so. */
function holdNextCreate() {
  let finish!: (session: StripeCheckoutSession) => void;
  const session = new Promise<StripeCheckoutSession>((resolve) => {
    finish = resolve;
  });
  const create = vi.fn<StripeGateway['checkout']['sessions']['create']>(() => session);
  vi.mocked(stripeGateway).mockReturnValueOnce({
    checkout: { sessions: { create, retrieve: vi.fn() } },
  } as unknown as StripeGateway);
  return { create, finish };
}

function stubStripeFetch(respond: (paymentId: string) => { status: number; body: unknown }) {
  const fetchSpy = vi.fn<typeof fetch>((_, init) => {
    const { status, body } = respond(
      new URLSearchParams(init?.body as string).get('client_reference_id') ?? '',
    );
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', 'Request-Id': 'req_fixture' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetchSpy);
  return fetchSpy;
}

function useRealGateway() {
  vi.stubEnv('IS_TEST', undefined);
  // Clearly fake and too short for Stripe's key format, so secret scanning never flags it.
  vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
}

describe('team payments', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ now: NOW });
    stubPaymentEnv();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const actual = await vi.importActual<typeof import('./stripe/gateway')>('./stripe/gateway');
    vi.mocked(stripeGateway).mockReset().mockImplementation(actual.stripeGateway);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('payments.start', () => {
    test('reserves one place for the captain and three slots, and opens one Checkout on the organization account', async () => {
      const world = await paymentWorld();

      const { url } = await world.start();

      const payment = await world.onlyPayment();
      expect(url).toBe(`${SITE_URL}/app/teams/${world.teamId}?payment=${payment._id}`);
      expect(await world.calls()).toEqual([
        {
          operation: 'checkout.sessions.create',
          account: ACCOUNT,
          idempotencyKey: `checkout:${payment._id}`,
          amount: 40_000,
          fee: 2_000,
        },
      ]);
      expect(payment).toMatchObject({
        organizationId: world.a,
        seasonId: world.season,
        teamId: world.teamId,
        payerUserId: world.captain.userId,
        kind: 'team',
        status: 'pending',
        stripeAccountId: ACCOUNT,
        amount: 40_000,
        currency: 'usd',
        base: 40_000,
        bps: 500,
        floorCents: 200,
        count: 4,
        shownToPayer: false,
        percentPart: 2_000,
        floorPart: 800,
        owed: 2_000,
        carried: 2_000,
        shortfall: 0,
        entriesCarried: 1,
        slotsCarried: 3,
        checkoutLineItems: [{ name: 'Summer 2030 team price: Sand Sharks', amount: 40_000 }],
        checkoutSuccessUrl: url,
        checkoutCancelUrl: `${SITE_URL}/app/teams/${world.teamId}?payment=cancelled`,
        checkoutExpiresAt: payment.createdAt + 35 * MINUTE,
        checkoutSessionId: `cs_fake_${payment._id}`,
        checkoutUrl: url,
      });
      expect(payment.checkoutCustomerEmail).toBeUndefined();
      expect(await world.places()).toEqual([
        'entry reserved',
        'slot reserved',
        'slot reserved',
        'slot reserved',
      ]);
      expect(await waitingChecks(world)).toEqual([payment.createdAt + 50 * MINUTE]);
    });

    test('adds the platform fee as a line when the season shows it to the payer', async () => {
      const world = await paymentWorld({ feeShownToPayer: true });

      await world.start();

      expect(await world.calls()).toMatchObject([{ amount: 42_000, fee: 2_000 }]);
      expect((await world.onlyPayment()).checkoutLineItems).toEqual([
        { name: 'Summer 2030 team price: Sand Sharks', amount: 40_000 },
        { name: 'Platform fee', amount: 2_000 },
      ]);
    });

    test('counts every rostered entry over the minimum, and stores what Checkout cannot carry', async () => {
      const world = await paymentWorld({ teamPriceCents: 850, rostered: 6 });

      await world.start();

      expect(await world.onlyPayment()).toMatchObject({
        count: 6,
        owed: 1_200,
        carried: 800,
        shortfall: 400,
        entriesCarried: 6,
        slotsCarried: 0,
      });
      expect(await world.places()).toEqual(Array(6).fill('entry reserved'));
    });

    test('leaves out an entry whose fee is already paid, and never releases that place', async () => {
      const world = await paymentWorld({ rostered: 6 });
      await world.start();
      const first = await world.onlyPayment();
      await world.t.run(async (ctx) => {
        const row = await ctx.db.query('feeAssessments').first();
        await ctx.db.patch('feeAssessments', row!._id, { status: 'carried' });
      });

      await deliver(world, checkoutEvent(first, 'async_payment_failed'));
      expect(await world.places()).toEqual(['entry carried']);
      await world.start();

      const [, second] = await world.payments();
      expect(second).toMatchObject({ count: 5, entriesCarried: 5, slotsCarried: 0 });
      expect(await world.places(second._id)).toEqual(Array(5).fill('entry reserved'));
    });

    test('opens the same Checkout on a second press, with no second call to Stripe', async () => {
      const world = await paymentWorld();

      const first = await world.start();
      vi.setSystemTime(NOW + 34 * MINUTE);
      const second = await world.start();

      expect(second).toEqual(first);
      expect(await world.calls()).toHaveLength(1);
      expect(await world.payments()).toHaveLength(1);
    });

    test('reserves once for two presses at the same time', async () => {
      const world = await paymentWorld();

      const [first, second] = await Promise.all([world.start(), world.start()]);

      const payment = await world.onlyPayment();
      expect(second).toEqual(first);
      expect(new Set((await world.calls()).map(({ idempotencyKey }) => idempotencyKey))).toEqual(
        new Set([`checkout:${payment._id}`]),
      );
      expect(await world.places()).toHaveLength(4);
      expect(await waitingChecks(world)).toHaveLength(1);
    });

    test('sends Stripe an identical request when a failed create is retried after a rename', async () => {
      const world = await paymentWorld({ feeShownToPayer: true });
      useRealGateway();
      const answers = [
        { status: 400, body: { error: { type: 'invalid_request_error', message: 'No' } } },
        { status: 200, body: { id: 'cs_1', url: 'https://checkout.example.test/cs_1' } },
      ];
      const fetchSpy = stubStripeFetch(() => answers.shift()!);

      expect(await refusal(world.start())).toBe(refusalCode('checkout_failed'));
      await world.t.run((ctx) =>
        ctx.db.patch('teams', world.teamId, { name: 'Renamed Sharks', sortName: 'renamed sharks' }),
      );
      vi.setSystemTime(NOW + 2 * MINUTE);
      const retry = await world.start();

      const { _id: paymentId } = await world.onlyPayment();
      const [first, second] = fetchSpy.mock.calls.map(([, init]) => ({
        body: init?.body,
        key: new Headers(init?.headers).get('Idempotency-Key'),
      }));
      expect(retry).toEqual({ url: 'https://checkout.example.test/cs_1' });
      expect(first?.key).toBe(`checkout:${paymentId}`);
      expect(first?.body).toContain('Sand%20Sharks');
      expect(first?.body).toContain('customer_email=captain%40example.test');
      expect(second).toEqual(first);
    });

    test('logs a failed create by payment, error type, and error code only', async () => {
      const world = await paymentWorld();
      useRealGateway();
      stubStripeFetch(() => ({
        status: 400,
        body: {
          error: {
            type: 'invalid_request_error',
            code: 'parameter_invalid_empty',
            message: 'captain@example.test',
          },
        },
      }));

      await refusal(world.start());

      const { _id: paymentId } = await world.onlyPayment();
      expect(vi.mocked(console.error).mock.calls).toEqual([
        [
          `Checkout Session not created for payment ${paymentId}: StripeInvalidRequestError parameter_invalid_empty`,
        ],
      ]);
    });

    test('replaces a payment with no session that is too close to its expiry for Stripe', async () => {
      const world = await paymentWorld();
      vi.mocked(stripeGateway).mockImplementationOnce(() => {
        throw new Error('Stripe is down');
      });
      expect(await refusal(world.start())).toBe(refusalCode('checkout_failed'));
      const { _id: firstId, createdAt } = await world.onlyPayment();

      vi.setSystemTime(createdAt + 4 * MINUTE + 1);
      await world.start();

      const [first, second] = await world.payments();
      expect(first).toMatchObject({ _id: firstId, status: 'expired' });
      expect(first.checkoutCustomerEmail).toBeUndefined();
      expect(await world.places(firstId)).toEqual([]);
      expect(second.status).toBe('pending');
      expect(await world.places(second._id)).toHaveLength(4);
      expect(await world.calls()).toMatchObject([{ idempotencyKey: `checkout:${second._id}` }]);
    });

    test('returns no address for a create that ends after its payment was replaced, and rejects its paid event', async () => {
      const world = await paymentWorld();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { create, finish } = holdNextCreate();
      const slowStart = refusal(world.start());
      await vi.waitFor(() => {
        expect(create).toHaveBeenCalled();
      });

      vi.setSystemTime(NOW + 5 * MINUTE);
      await world.start();
      const [replaced] = await world.payments();
      finish({ id: 'cs_slow', url: 'https://checkout.example.test/cs_slow' });

      expect(await slowStart).toBe(refusalCode('checkout_replaced'));
      const [first, second] = await world.payments();
      expect(first).toEqual(replaced);
      expect(first.status).toBe('expired');
      const event = checkoutEvent(first, 'completed', { session: { id: 'cs_slow' } });
      expect(await deliver(world, event)).toEqual({ status: 200, text: 'rejected_mismatch' });
      expect(await world.payments()).toEqual([first, second]);
    });

    test('refuses a Checkout past its expiry until it has closed', async () => {
      const world = await paymentWorld();
      await world.start();

      vi.setSystemTime((await world.onlyPayment()).checkoutExpiresAt);

      expect(await refusal(world.start())).toBe(refusalCode('checkout_expiring'));
      expect(await world.calls()).toHaveLength(1);
    });

    describe('when the payer deletes their account and a teammate becomes captain', () => {
      async function worldWithTeammate() {
        const world = await paymentWorld();
        const teammate = world.stranger;
        await world.t.run(async (ctx) => {
          await addRosterEntry(ctx, (await ctx.db.get('teams', world.teamId))!, {
            userId: teammate.userId,
            source: 'invite',
            addedByUserId: world.captain.userId,
          });
        });
        const deletePayer = () =>
          world.t.run((ctx) => deleteUserRecord(ctx, world.captain.authUserId));
        return { world, teammate, deletePayer };
      }

      test("refuses the teammate while the payer's Checkout is open, then takes their own payment", async () => {
        const { world, teammate, deletePayer } = await worldWithTeammate();
        await world.start();
        const payment = await world.onlyPayment();
        await deletePayer();

        vi.setSystemTime(NOW + 10 * MINUTE);
        expect(await refusal(world.start(teammate))).toBe(refusalCode('checkout_expiring'));
        expect(await world.onlyPayment()).toEqual(payment);
        expect(await world.calls()).toHaveLength(1);

        await deliver(world, checkoutEvent(payment, 'expired'));
        await world.start(teammate);
        const [, second] = await world.payments();
        expect(second).toMatchObject({ status: 'pending', payerUserId: teammate.userId });
      });

      test("replaces a payment that has no session, and sends Stripe the teammate's email", async () => {
        const { world, teammate, deletePayer } = await worldWithTeammate();
        useRealGateway();
        const answers = [
          { status: 400, body: { error: { type: 'invalid_request_error', message: 'No' } } },
          { status: 200, body: { id: 'cs_1', url: 'https://checkout.example.test/cs_1' } },
        ];
        const fetchSpy = stubStripeFetch(() => answers.shift()!);
        expect(await refusal(world.start())).toBe(refusalCode('checkout_failed'));
        await deletePayer();

        vi.setSystemTime(NOW + MINUTE);
        await world.start(teammate);

        const [first, second] = await world.payments();
        expect(first).toMatchObject({ status: 'expired', payerUserId: world.captain.userId });
        expect(first.checkoutCustomerEmail).toBeUndefined();
        expect(await world.places(first._id)).toEqual([]);
        expect(second).toMatchObject({
          status: 'pending',
          payerUserId: teammate.userId,
          checkoutSessionId: 'cs_1',
        });
        const body = fetchSpy.mock.calls[1]?.[1]?.body;
        expect(body).toContain('customer_email=stranger%40example.test');
        expect(body).not.toContain('captain%40example.test');
      });
    });

    test('refuses while a bank payment is in progress, with no call to Stripe', async () => {
      const world = await paymentWorld();
      await world.start();
      await world.patchPayment((await world.onlyPayment())._id, { checkoutCompletedAt: NOW });

      expect(await refusal(world.start())).toBe(refusalCode('payment_processing'));
      expect(await world.calls()).toHaveLength(1);
    });

    test('refuses a team that has paid', async () => {
      const world = await paymentWorld();
      await world.start();
      await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));

      expect(await refusal(world.start())).toBe(refusalCode('already_paid'));
      expect(await world.payments()).toHaveLength(1);
    });

    test('refuses a season with no team price and a tournament team', async () => {
      const world = await paymentWorld();
      const tournamentTeam = await insertTournamentTeam(world);
      await world.t.run((ctx) =>
        ctx.db.patch('seasons', world.season, { teamPriceCents: undefined }),
      );

      for (const teamId of [world.teamId, tournamentTeam]) {
        const captain = world.as(world.captain);
        expect(await refusal(captain.action(api.payments.start, { kind: 'team', teamId }))).toBe(
          refusalCode('not_priced'),
        );
        expect(await captain.query(api.payments.teamPayment, { teamId })).toBeNull();
      }
      expect(await world.payments()).toEqual([]);
    });

    test('refuses with SITE_URL unset, before anything is reserved', async () => {
      vi.stubEnv('SITE_URL', undefined);
      const world = await paymentWorld();

      expect(await refusal(world.start())).toBe(refusalCode('site_url_unset'));

      expect(await world.payments()).toEqual([]);
      expect(await world.places()).toEqual([]);
      expect(await world.calls()).toEqual([]);
    });

    test.each(['creating', 'onboarding', 'restricted'] as const)(
      'refuses an organization whose account is %s',
      async (status) => {
        const world = await paymentWorld();
        await world.setAccountStatus(status);

        expect(await refusal(world.start())).toBe(refusalCode('payments_unavailable'));
        expect(await world.teamPayment()).toMatchObject({ availability: 'unavailable' });
        expect(await world.payments()).toEqual([]);
      },
    );

    test('refuses an organization with no account', async () => {
      const world = await paymentWorld();
      await world.t.run(async (ctx) => {
        for (const row of await ctx.db.query('connectedAccounts').collect()) {
          await ctx.db.delete('connectedAccounts', row._id);
        }
      });

      expect(await refusal(world.start())).toBe(refusalCode('payments_unavailable'));
      expect(await world.teamPayment()).toMatchObject({ availability: 'unavailable' });
    });

    test.each([
      ['a preview', { PREVIEW_ORIGIN_PATTERN }, 'payments_not_configured', 'not_configured'],
      ['any other deployment', {}, 'payments_unavailable', 'unavailable'],
    ] as const)(
      'with no Stripe key on %s, refuses with no request',
      async (_, variables, code, availability) => {
        const world = await paymentWorld();
        vi.stubEnv('IS_TEST', undefined);
        for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);
        const fetchSpy = vi.fn<typeof fetch>();
        vi.stubGlobal('fetch', fetchSpy);

        expect(await refusal(world.start())).toBe(code);
        expect(await world.teamPayment()).toMatchObject({ availability });
        expect(await world.payments()).toEqual([]);
        expect(fetchSpy).not.toHaveBeenCalled();
      },
    );

    test('takes only what is paid for: never an amount, a fee, a count, or an account', () => {
      expectTypeOf<FunctionArgs<typeof api.payments.start>>().toEqualTypeOf<{
        kind: 'team' | 'player';
        teamId?: Id<'teams'>;
        rosterEntryId?: Id<'rosterEntries'>;
      }>();
    });
  });

  describe('access', () => {
    test('refuses everyone but the captain, and a team that is gone', async () => {
      const world = await paymentWorld({ rostered: 2 });
      const member = { name: 'player-1', authUserId: 'auth-player-1' };
      const others = [
        member,
        world.admin,
        world.leagueOrganizer,
        world.foreignAdmin,
        world.stranger,
      ];

      for (const who of others) {
        expect(await refusal(world.start(who))).toBe(FORBIDDEN_CODE);
        expect(await refusal(world.teamPayment(who))).toBe(FORBIDDEN_CODE);
      }
      expect(await refusal(world.t.query(api.payments.teamPayment, { teamId: world.teamId }))).toBe(
        FORBIDDEN_CODE,
      );
      await expect(
        world.t.action(api.payments.start, { kind: 'team', teamId: world.teamId }),
      ).rejects.toThrow('Sign in required');
      await world.t.run((ctx) => ctx.db.delete('teams', world.teamId));
      expect(await refusal(world.start())).toBe(FORBIDDEN_CODE);
      expect(await world.payments()).toEqual([]);
      expect(await world.calls()).toEqual([]);
    });
  });

  describe('the team page', () => {
    const hasTeamPayment = async (world: PaymentWorld, who: Person, teamId = world.teamId) =>
      (await world.as(who).query(api.teams.getForMember, { teamId }))?.hasTeamPayment;

    test('has a payment only for the captain of a team in a priced season', async () => {
      const world = await paymentWorld();
      const tournamentTeam = await insertTournamentTeam(world);

      expect(await hasTeamPayment(world, world.captain)).toBe(true);
      expect(await hasTeamPayment(world, world.admin)).toBeUndefined();
      expect(await hasTeamPayment(world, world.captain, tournamentTeam)).toBeUndefined();
      await world.t.run((ctx) =>
        ctx.db.patch('seasons', world.season, { teamPriceCents: undefined }),
      );
      expect(await hasTeamPayment(world, world.captain)).toBeUndefined();
    });
  });

  describe('payments.teamPayment', () => {
    test('is due for the current team, with the fee only when the season shows it', async () => {
      expect(await (await paymentWorld()).teamPayment()).toEqual({
        state: 'due',
        paymentId: null,
        priceCents: 40_000,
        amountCents: 40_000,
        availability: 'available',
      });
      expect(await (await paymentWorld({ feeShownToPayer: true })).teamPayment()).toMatchObject({
        amountCents: 42_000,
        platformFeeCents: 2_000,
      });
    });

    test('keeps the amount of an open Checkout when players join after it opened', async () => {
      const world = await paymentWorld({ teamPriceCents: 1_000, feeShownToPayer: true });
      await world.start();
      const payment = await world.onlyPayment();
      await world.t.run((ctx) => ctx.db.patch('seasons', world.season, { minimumRosterSize: 6 }));

      expect(await world.teamPayment()).toEqual({
        state: 'pending',
        paymentId: payment._id,
        priceCents: 1_000,
        amountCents: 1_800,
        platformFeeCents: 800,
        availability: 'available',
      });
    });

    test('follows a payment through processing to paid', async () => {
      const world = await paymentWorld();
      await world.start();
      const payment = await world.onlyPayment();

      await deliver(
        world,
        checkoutEvent(payment, 'completed', { session: { payment_status: 'unpaid' } }),
      );
      expect(await world.teamPayment()).toMatchObject({
        state: 'processing',
        paymentId: payment._id,
      });
      await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));
      expect(await world.teamPayment()).toMatchObject({ state: 'paid', paymentId: payment._id });
    });

    test('is failed until the next press, and due after an expiry', async () => {
      const world = await paymentWorld();
      await world.start();
      const failed = await world.onlyPayment();
      await deliver(world, checkoutEvent(failed, 'async_payment_failed'));
      expect(await world.teamPayment()).toMatchObject({ state: 'failed', paymentId: null });

      await world.start();
      const [, retried] = await world.payments();
      expect(retried._id).not.toBe(failed._id);
      expect((await world.calls()).map(({ idempotencyKey }) => idempotencyKey)).toEqual([
        `checkout:${failed._id}`,
        `checkout:${retried._id}`,
      ]);
      await deliver(world, checkoutEvent(retried, 'expired'));
      expect(await world.teamPayment()).toMatchObject({ state: 'due', paymentId: null });
    });
  });

  describe('a refund or a dispute of the team’s payment', () => {
    const SEASON = { orgSlug: 'org-a', leagueSlug: 'coed-4s', seasonSlug: 'summer-2030' };

    async function paidWorld() {
      const world = await paymentWorld({ rostered: 2 });
      await world.start();
      await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
      await world.t.run(async (ctx) => {
        await insertTeamWithCaptain(ctx, (await ctx.db.get('seasons', world.season))!, {
          name: 'Net Results',
          captainUserId: world.rival.userId,
        });
      });
      const seasonRows = async (who: Person) =>
        (await world.as(who).query(api.seasons.getOrganizerView, SEASON))!.teams.map(
          ({ name, teamPriceAdjustment }) => [name, teamPriceAdjustment],
        );
      return { world, payment: await world.onlyPayment(), seasonRows };
    }

    test('is on the team’s row for organizers, and beside Paid for the captain', async () => {
      const { world, payment, seasonRows } = await paidWorld();
      expect(await seasonRows(world.leagueOrganizer)).toEqual([
        ['Net Results', undefined],
        ['Sand Sharks', undefined],
      ]);
      expect(await world.teamPayment()).not.toHaveProperty('adjustments');

      await deliver(world, refundEvent(payment, { amount_refunded: 2_000 }));
      for (const who of [world.leagueOrganizer, world.admin]) {
        expect(await seasonRows(who)).toEqual([
          ['Net Results', undefined],
          ['Sand Sharks', 'Team price: Partly refunded ($20.00)'],
        ]);
      }
      await deliver(world, disputeEvent(payment, 'created'));
      const words = 'Partly refunded ($20.00) · Disputed';
      expect(await seasonRows(world.leagueOrganizer)).toEqual([
        ['Net Results', undefined],
        ['Sand Sharks', `Team price: ${words}`],
      ]);
      expect(await world.teamPayment()).toMatchObject({ state: 'paid', adjustments: [words] });
    });

    test('is in no read of a teammate or an opponent', async () => {
      const { world, payment } = await paidWorld();
      await deliver(world, disputeEvent(payment, 'created'));
      const teammate = { name: 'player-1', authUserId: 'auth-player-1' };
      const team = { teamId: world.teamId };
      for (const who of [teammate, world.rival]) {
        const page = await world.as(who).query(api.teams.getForMember, team);
        expect(page!.roster).toHaveLength(2);
        expect(JSON.stringify(page)).not.toMatch(/refund|dispute/i);
        expect(await refusal(world.teamPayment(who))).toBe(FORBIDDEN_CODE);
        expect(await refusal(world.as(who).query(api.seasons.getOrganizerView, SEASON))).toBe(
          FORBIDDEN_CODE,
        );
      }
    });
  });

  test("deleting the payer's account leaves the payment and its places", async () => {
    const world = await paymentWorld({ rostered: 2 });
    await world.start();
    const payment = await world.onlyPayment();

    await world.t.run((ctx) => deleteUserRecord(ctx, world.captain.authUserId));

    expect(await world.onlyPayment()).toEqual(payment);
    expect(payment.checkoutCustomerEmail).toBeUndefined();
    expect(await world.places()).toHaveLength(4);
  });

  test('storing the same session again changes nothing', async () => {
    const world = await paymentWorld();
    const { url } = await world.start();
    const payment = await world.onlyPayment();
    const store = (sessionId: string) =>
      world.t.mutation(internal.payments.storeCheckoutSession, {
        paymentId: payment._id,
        sessionId,
        url,
      });

    expect(await store(payment.checkoutSessionId!)).toBe(true);
    expect(await store('cs_another')).toBe(false);
    expect(await world.onlyPayment()).toEqual(payment);
  });
});

function insertTournamentTeam(world: PaymentWorld): Promise<Id<'teams'>> {
  return world.t.run(async (ctx) =>
    insertTournamentTeamWithCaptain(ctx, (await ctx.db.get('tournaments', world.gulf))!, {
      name: 'Sand Crabs',
      captainUserId: world.captain.userId,
    }),
  );
}
