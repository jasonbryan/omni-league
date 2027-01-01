/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { SELF_PARTICIPANT } from './lib/individualRegistration';
import type { PaymentRefusal } from './lib/paymentRefusal';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import { deleteUserRecord } from './lib/users';
import {
  ACCOUNT,
  checkoutEvent,
  connectAgain,
  deliver,
  disconnect,
  disputeEvent,
  MINUTE,
  NOW,
  refundEvent,
  removeAccount,
  SITE_URL,
  stubPaymentEnv,
  waitingChecks,
} from './paymentWorld.setup';
import {
  ITEMS,
  LISTED_PRICES,
  registrationIdOf,
  REGISTRATIONS,
  registrationWorld,
  SAM,
  type RegistrationKind,
  type RegistrationWorld,
  type RegistrationWorldOptions,
} from './registrationWorld.setup';
import { storedMinor, storedParticipant } from './savedMinors.setup';
import { stripeGateway } from './stripe/gateway';

vi.mock('./stripe/gateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./stripe/gateway')>();
  return { ...actual, stripeGateway: vi.fn(actual.stripeGateway) };
});

const FEES = { camp: 750, series: 600, class: 200 } as const;

async function refusalData(call: Promise<unknown>): Promise<Record<string, unknown>> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  if (!(failure instanceof ConvexError)) throw new Error(`Not refused: ${String(failure)}`);
  return failure.data as Record<string, unknown>;
}

const refusal = async (call: Promise<unknown>) => (await refusalData(call))['code'];
const refusalCode = (code: PaymentRefusal) => code;

async function registered(options: RegistrationWorldOptions = {}) {
  const world = await registrationWorld(options);
  return { world, registration: await world.register() };
}

/** The guardian's child holds a place, and its Checkout is open. */
async function withCheckout(options: RegistrationWorldOptions = {}) {
  const { world, registration } = await registered(options);
  await world.start(registration);
  return { world, registration, payment: (await world.payments()).at(-1)! };
}

/** What a payment writes nothing to when it has no team. */
const teamRecords = ({ t }: RegistrationWorld) =>
  t.run(async (ctx) => ({
    assessments: await ctx.db.query('feeAssessments').collect(),
    billedFees: await ctx.db.query('billedFees').collect(),
    billedFeeGroups: await ctx.db.query('billedFeeGroups').collect(),
    teams: await ctx.db.query('teams').collect(),
  }));
const NO_TEAM_RECORDS = { assessments: [], billedFees: [], billedFeeGroups: [], teams: [] };

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const actual = await vi.importActual<typeof import('./stripe/gateway')>('./stripe/gateway');
  vi.mocked(stripeGateway).mockReset().mockImplementation(actual.stripeGateway);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(REGISTRATIONS)('the payment of a %s registration', (kind) => {
  const price = LISTED_PRICES[kind];
  const fee = FEES[kind];

  test('opens one Checkout on the organization account, with the fee of one place', async () => {
    const { world, registration } = await registered({ kind });

    const { url } = await world.start(registration);

    const payment = await world.onlyPayment();
    expect(url).toBe(`${SITE_URL}/app?registrationPayment=${payment._id}`);
    expect(await world.calls()).toEqual([
      {
        operation: 'checkout.sessions.create',
        account: ACCOUNT,
        idempotencyKey: `checkout:${payment._id}`,
        amount: price,
        fee,
      },
    ]);
    expect(payment).toMatchObject({
      organizationId: world.a,
      ...registration,
      payerUserId: world.guardian.userId,
      status: 'pending',
      base: price,
      count: 1,
      owed: fee,
      carried: fee,
      shortfall: 0,
      entriesCarried: 0,
      slotsCarried: 0,
      checkoutLineItems: [{ name: ITEMS[kind], amount: price }],
      checkoutCancelUrl: `${SITE_URL}/app?registrationPayment=cancelled&registration=${registrationIdOf(registration)}`,
      checkoutExpiresAt: payment.createdAt + 35 * MINUTE,
    });
    for (const field of ['teamId', 'seasonId', 'tournamentId', 'rosterEntryId']) {
      expect(payment).not.toHaveProperty(field);
    }
    expect(await teamRecords(world)).toEqual(NO_TEAM_RECORDS);
    expect(await waitingChecks(world)).toEqual([payment.createdAt + 50 * MINUTE]);
  });

  test('adds the platform fee when the price shows it to the payer, on the page and in Checkout', async () => {
    const { world, registration } = await registered({ kind, feeShownToPayer: true });
    const shown = { priceCents: price, amountCents: price + fee, platformFeeCents: fee };

    expect(await world.registerPage(world.stranger)).toMatchObject({ payment: shown });
    expect(await world.homePayment()).toMatchObject(shown);
    await world.start(registration);

    expect(await world.calls()).toMatchObject([{ amount: price + fee, fee }]);
    expect((await world.onlyPayment()).checkoutLineItems).toEqual([
      { name: ITEMS[kind], amount: price },
      { name: 'Platform fee', amount: fee },
    ]);
    expect(await world.homePayment()).toMatchObject({ state: 'pending', ...shown });
  });

  test('sends Stripe no name of the child', async () => {
    const { world, registration } = await registered({ kind });
    vi.stubEnv('IS_TEST', undefined);
    // Clearly fake and too short for Stripe's key format, so secret scanning never flags it.
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
    const fetchSpy = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: 'cs_1', url: 'https://checkout.example.test/cs_1' }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchSpy);

    await world.start(registration);
    vi.unstubAllGlobals();

    expect(fetchSpy).toHaveBeenCalledOnce();
    const body = decodeURIComponent(fetchSpy.mock.calls[0]?.[1]?.body as string);
    expect(body).toContain(ITEMS[kind]);
    expect(body).not.toMatch(/Sam/i);
  });

  test('two presses at once open one Checkout, and so does a later one', async () => {
    const { world, registration } = await registered({ kind });

    const [first, second] = await Promise.all([
      world.start(registration),
      world.start(registration),
    ]);
    vi.setSystemTime(NOW + 30 * MINUTE);
    const later = await world.start(registration);

    const payment = await world.onlyPayment();
    expect(second).toEqual(first);
    expect(later).toEqual(first);
    expect(new Set((await world.calls()).map(({ idempotencyKey }) => idempotencyKey))).toEqual(
      new Set([`checkout:${payment._id}`]),
    );
    expect(await waitingChecks(world)).toHaveLength(1);
  });

  test('refuses a second payment while a bank payment settles, and once it is paid', async () => {
    const { world, registration, payment } = await withCheckout({ kind });
    await deliver(
      world,
      checkoutEvent(payment, 'completed', { session: { payment_status: 'unpaid' } }),
    );
    expect(await refusal(world.start(registration))).toBe(refusalCode('payment_processing'));
    expect(await world.homePayment()).toMatchObject({ state: 'processing' });

    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));

    expect(await refusal(world.start(registration))).toBe(refusalCode('already_paid'));
    expect(await world.homePayment()).toMatchObject({ state: 'paid', paymentId: payment._id });
    expect(await world.payments()).toHaveLength(1);
  });

  test.each([
    ['async_payment_failed', 'failed'],
    ['expired', 'due'],
  ] as const)('keeps the place after %s, and Home can pay again', async (type, state) => {
    const { world, registration, payment } = await withCheckout({ kind });
    const before = await world.registrations();

    await deliver(world, checkoutEvent(payment, type));

    expect(await world.registrations()).toEqual(before);
    expect(await world.homePayment()).toMatchObject({ state, amountCents: price });
    await world.start(registration);
    expect((await world.payments()).at(-1)).toMatchObject({ status: 'pending', owed: fee });
    expect(await teamRecords(world)).toEqual(NO_TEAM_RECORDS);
  });

  test('a page from before payments registers as it did, opens no Checkout, and leaves the price due', async () => {
    const world = await registrationWorld({ kind });
    await world.register();

    expect(await world.registrations()).toHaveLength(1);
    expect(await world.payments()).toEqual([]);
    expect(await world.calls()).toEqual([]);
    expect(await world.homePayment()).toMatchObject({
      state: 'due',
      amountCents: LISTED_PRICES[kind],
    });
  });

  test('keeps the place when Checkout does not open, and the next press opens it', async () => {
    const { world, registration } = await registered({ kind });
    vi.mocked(stripeGateway).mockImplementationOnce(() => {
      throw new Error('Stripe is down');
    });

    expect(await refusal(world.start(registration))).toBe(refusalCode('checkout_failed'));

    expect(await world.registrations()).toHaveLength(1);
    expect(await world.homePayment()).toMatchObject({ state: 'due' });
    await world.start(registration);
    expect(await world.payments()).toHaveLength(1);
  });

  test('refuses everyone but the account holder, before anything is reserved', async () => {
    const { world, registration } = await registered({ kind });

    for (const who of [world.stranger, world.admin, world.foreignAdmin, world.assignedOrganizer]) {
      expect(await refusal(world.start(registration, who))).toBe(FORBIDDEN_CODE);
    }
    await expect(world.t.action(api.payments.start, registration)).rejects.toThrow(
      'Sign in required',
    );
    await world.t.run((ctx) => deleteUserRecord(ctx, world.guardian.authUserId));
    const other = await world.register(world.captain);
    await world.t.run(async (ctx) => {
      for (const { _id } of await ctx.db.query('campRegistrations').collect())
        await ctx.db.delete('campRegistrations', _id);
      for (const { _id } of await ctx.db.query('trainingRegistrations').collect())
        await ctx.db.delete('trainingRegistrations', _id);
    });
    expect(await refusal(world.start(other, world.captain))).toBe(FORBIDDEN_CODE);
    expect(await world.payments()).toEqual([]);
  });

  test('refuses one with no price', async () => {
    const { world, registration } = await registered({ kind, priced: false });

    expect(await refusal(world.start(registration))).toBe(refusalCode('not_priced'));

    expect(await world.homePayment()).toBeUndefined();
    const page = await world.registerPage();
    expect(page).not.toHaveProperty('payment');
    expect(page).not.toHaveProperty('payments');
  });

  test('shows what the organization refunded, and what the payer disputed', async () => {
    const { world, payment } = await withCheckout({ kind });
    await deliver(world, checkoutEvent(payment, 'completed'));
    const paid = await world.onlyPayment();

    await deliver(world, refundEvent(paid, { amount_refunded: 500 }));
    await deliver(world, disputeEvent(paid, 'created'));

    expect(await world.homePayment()).toMatchObject({
      state: 'paid',
      adjustments: ['Partly refunded ($5.00) · Disputed'],
    });
    expect(await teamRecords(world)).toEqual(NO_TEAM_RECORDS);
  });

  test('tells the page and Home when the organization takes no payments', async () => {
    const { world } = await registered({ kind });
    expect(await world.registerPage()).toMatchObject({ payments: 'available' });
    expect(await world.homePayment()).toMatchObject({ state: 'due', availability: 'available' });

    await world.setAccountStatus('restricted');

    expect(await world.registerPage()).toMatchObject({ payments: 'unavailable' });
    expect(await world.homePayment()).toMatchObject({ state: 'due', availability: 'unavailable' });
  });

  test('is on nobody else’s Home, and the page says nothing about it to a signed-out visitor', async () => {
    const { world } = await registered({ kind });
    await world.register(world.captain, SELF_PARTICIPANT);

    const [mine] = await world.homeRows();
    const [theirs] = await world.homeRows(world.captain);

    expect(mine.payment?.registrationId).toBe(mine.rowId);
    expect(theirs.payment?.registrationId).toBe(theirs.rowId);
    expect(mine.rowId).not.toBe(theirs.rowId);
    expect(await world.homeRows(world.stranger)).toEqual([]);
    const page = await world.registerPage(null);
    expect(page).not.toHaveProperty('payment');
    expect(page).not.toHaveProperty('payments');
  });

  test('a guardian pays once for each minor', async () => {
    const { world, registration } = await registered({ kind });
    const mia = await world.register(world.guardian, { kind: 'minor', minorName: 'Mia R.' });

    await world.start(registration);
    await world.start(mia);

    const [first, second] = await world.payments();
    await deliver(world, checkoutEvent(first, 'completed'));
    expect((await world.homeRows()).map((row) => [row.participant, row.payment?.state])).toEqual([
      [storedParticipant(SAM), 'paid'],
      [storedMinor('Mia R.'), 'pending'],
    ]);
    expect(second.checkoutSuccessUrl).toBe(`${SITE_URL}/app?registrationPayment=${second._id}`);
    expect(second.checkoutCancelUrl).toContain(registrationIdOf(mia));
  });

  test('a payment outlives the account that made it, and its event still applies', async () => {
    const { world, payment } = await withCheckout({ kind });

    await world.t.run((ctx) => deleteUserRecord(ctx, world.guardian.authUserId));
    expect(await world.registrations()).toEqual([]);
    const answer = await deliver(world, checkoutEvent(payment, 'completed'));

    expect(answer).toEqual({ status: 200, text: 'applied' });
    expect(await world.onlyPayment()).toMatchObject({ _id: payment._id, status: 'paid' });
  });

  describe('while the organization cannot take payments', () => {
    const breakAccount = {
      missing: (world: RegistrationWorld) => removeAccount(world),
      onboarding: (world: RegistrationWorld) => world.setAccountStatus('onboarding'),
      restricted: (world: RegistrationWorld) => world.setAccountStatus('restricted'),
    };

    test.each(['missing', 'onboarding', 'restricted'] as const)(
      'with its account %s, nobody takes a place, and anyone can still wait for one',
      async (status) => {
        const world = await registrationWorld({ kind, places: 1 });
        await world.register();
        const entry = await world.wait(world.captain);
        await world.setPlaces(3);
        await breakAccount[status](world);
        const everything = () =>
          world.t.run(async (ctx) => ({
            registrations: await ctx.db.query('campRegistrations').collect(),
            trainingRegistrations: await ctx.db.query('trainingRegistrations').collect(),
            sessions: await ctx.db.query('campSessions').collect(),
            classes: await ctx.db.query('trainingClasses').collect(),
            waiting: await ctx.db.query('campWaitlistEntries').collect(),
            trainingWaiting: await ctx.db.query('trainingWaitlistEntries').collect(),
          }));
        const before = await everything();
        const refused = { code: 'payments_unavailable', organizationName: 'Org A' };

        expect(await refusalData(world.promote(entry))).toEqual(refused);
        expect(await everything()).toEqual(before);

        await world.wait(world.stranger);

        const open = await registrationWorld({ kind });
        await breakAccount[status](open);
        expect(await refusalData(open.register())).toEqual(refused);
        expect(await open.registrations()).toEqual([]);
      },
    );

    test('a free one is registered and promoted as before', async () => {
      const world = await registrationWorld({ kind, priced: false, places: 1 });
      await removeAccount(world);
      await world.register();
      const entry = await world.wait(world.captain);
      await world.setPlaces(2);

      await world.promote(entry);

      expect(await world.registrations()).toHaveLength(2);
    });

    test('a preview deployment with no payments registers and promotes as before', async () => {
      const world = await registrationWorld({ kind, places: 1 });
      await removeAccount(world);
      vi.stubEnv('IS_TEST', undefined);
      vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);

      const registration = await world.register();
      const entry = await world.wait(world.captain);
      await world.setPlaces(2);
      await world.promote(entry);

      expect(await world.registrations()).toHaveLength(2);
      expect(await world.homePayment()).toMatchObject({
        state: 'due',
        availability: 'not_configured',
      });
      expect(await refusal(world.start(registration))).toBe(refusalCode('payments_not_configured'));
    });
  });

  test('someone promoted from the waitlist is charged nothing until they press Pay', async () => {
    const world = await registrationWorld({ kind, places: 1 });
    await world.register();
    const entry = await world.wait(world.captain);
    expect(await world.homePayment(world.captain)).toBeUndefined();
    await world.setPlaces(2);

    await world.promote(entry);

    expect(await world.payments()).toEqual([]);
    expect(await world.homePayment(world.captain)).toMatchObject({
      state: 'due',
      amountCents: price,
    });
  });
});

test('refuses a target that names two things, or another kind of thing', async () => {
  const world = await registrationWorld();
  const camp = await world.register();
  const series = await world.register(undefined, undefined, 'series');
  const start = (args: object) =>
    world.as(world.guardian).action(api.payments.start, args as never);

  for (const args of [
    { ...camp, ...series },
    { ...camp, kind: 'team' },
    { ...series, kind: 'player' },
    { kind: 'registration' },
  ]) {
    await expect(start(args)).rejects.toThrow('A payment is for one');
  }
  expect(await world.payments()).toEqual([]);
});

describe('a series in place of single classes', () => {
  const CLASS: RegistrationKind = 'class';
  const classWithCheckout = async () => {
    const world = await registrationWorld({ kind: 'series' });
    const registration = await world.register(undefined, undefined, CLASS);
    await world.start(registration);
    return { world, registration, payment: await world.onlyPayment() };
  };
  const everything = ({ t }: RegistrationWorld) =>
    t.run(async (ctx) => ({
      registrations: await ctx.db.query('trainingRegistrations').collect(),
      waiting: await ctx.db.query('trainingWaitlistEntries').collect(),
      classes: await ctx.db.query('trainingClasses').collect(),
      payments: await ctx.db.query('payments').collect(),
    }));
  const OPEN = {
    code: 'classPaymentOpen',
    message:
      "Your payment for a class isn't finished. Finish it on Home, or try again in about an hour. A bank payment can take a few days.",
  };
  const PAYMENTS_OPEN = ['open', 'settling'] as const;
  const settleLater = (world: RegistrationWorld, payment: Doc<'payments'>) =>
    deliver(world, checkoutEvent(payment, 'completed', { session: { payment_status: 'unpaid' } }));

  test.each(PAYMENTS_OPEN)(
    'is refused while the payment of a class is %s, and nothing changes',
    async (state) => {
      const { world, payment } = await classWithCheckout();
      if (state === 'settling') await settleLater(world, payment);
      const before = await everything(world);

      expect(await refusalData(world.register())).toEqual({ ...OPEN, field: 'minorName' });

      expect(await everything(world)).toEqual(before);
    },
  );

  test.each(PAYMENTS_OPEN)(
    'is refused to an organizer who promotes someone while the payment of a class is %s',
    async (state) => {
      const { world, payment } = await classWithCheckout();
      if (state === 'settling') await settleLater(world, payment);
      await world.setPlaces(1);
      await world.register(world.captain, SELF_PARTICIPANT, CLASS, world.classIds[1]);
      const entry = await world.wait(world.guardian, SAM);
      await world.setPlaces(3);
      const before = await everything(world);

      expect(await refusalData(world.promote(entry))).toEqual({
        code: OPEN.code,
        message: "Sam R.'s payment for a class isn't finished. Try again once it's done.",
      });

      expect(await everything(world)).toEqual(before);
    },
  );

  test('is refused while the payment of a class is unconfirmed, and says who can settle it', async () => {
    const { world } = await classWithCheckout();
    await disconnect(world);

    expect(await refusalData(world.register())).toEqual({
      code: OPEN.code,
      field: 'minorName',
      unconfirmed: true,
      message:
        "Your payment for a class can't be confirmed. Ask the organizer if they received it.",
    });

    await connectAgain(world);
    await world.setPlaces(1);
    await world.register(world.captain, SELF_PARTICIPANT, CLASS, world.classIds[1]);
    const entry = await world.wait(world.guardian, SAM);
    await world.setPlaces(3);
    expect(await refusalData(world.promote(entry))).toEqual({
      code: OPEN.code,
      unconfirmed: true,
      message:
        "Sam R.'s payment for a class can't be confirmed, because its Stripe account is disconnected. Contact support to settle it.",
    });
  });

  test.each([
    { unconfirmed: 'earlier', order: [0, 1] },
    { unconfirmed: 'later', order: [1, 0] },
  ])(
    'names the unconfirmed payment of the $unconfirmed class before one that can still be finished',
    async ({ order: [unconfirmed, open] }) => {
      const world = await registrationWorld({ kind: 'series' });
      const startClass = async (index: number) =>
        world.start(await world.register(world.guardian, SAM, CLASS, world.classIds[index]));
      await startClass(unconfirmed);
      await disconnect(world);
      await connectAgain(world);
      await startClass(open);

      expect(await refusalData(world.register())).toMatchObject({ unconfirmed: true });
    },
  );

  test('names an adult by their account name to the organizer, and says it with no field to them', async () => {
    const world = await registrationWorld({ kind: 'series' });
    const { captain } = world;
    await world.start(await world.register(captain, SELF_PARTICIPANT, CLASS), captain);
    expect(await refusalData(world.register(captain, SELF_PARTICIPANT))).toEqual(OPEN);
    await world.setPlaces(1);
    await world.register(world.stranger, SELF_PARTICIPANT, CLASS, world.classIds[1]);
    const entry = await world.wait(captain);
    await world.setPlaces(3);

    expect((await refusalData(world.promote(entry)))['message']).toBe(
      "Name captain's payment for a class isn't finished. Try again once it's done.",
    );
  });

  test('replaces a class nobody has paid for, and only the series is due', async () => {
    const world = await registrationWorld({ kind: 'series' });
    const single = await world.register(undefined, undefined, CLASS);

    await world.register();

    expect(await world.registrations()).toHaveLength(1);
    expect(await world.homePayment()).toMatchObject({ state: 'due', amountCents: 12_000 });
    expect(await refusal(world.start(single))).toBe(FORBIDDEN_CODE);
  });

  test('replaces a class whose payment failed or expired', async () => {
    const { world, payment } = await classWithCheckout();
    await deliver(world, checkoutEvent(payment, 'expired'));

    await world.register();

    expect(await world.registrations()).toHaveLength(1);
    expect(await world.homePayment()).toMatchObject({ state: 'due', amountCents: 12_000 });
  });
});
