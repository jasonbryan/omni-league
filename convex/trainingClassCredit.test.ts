/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { SELF_PARTICIPANT, type ParticipantName } from './lib/individualRegistration';
import {
  checkoutEvent,
  deliver,
  disputeEvent,
  NOW,
  refundEvent,
  stubPaymentEnv,
} from './paymentWorld.setup';
import {
  registrationWorld,
  SAM,
  TRAINING_SLUGS,
  type Registration,
  type RegistrationWorld,
  type RegistrationWorldOptions,
} from './registrationWorld.setup';
import { asked, storedParticipant } from './savedMinors.setup';

const SERIES_CENTS = 12_000;
const CLASS_CENTS = 2_000;

type Caller = Parameters<RegistrationWorld['as']>[0];

const minor = (minorName: string): ParticipantName => ({ kind: 'minor', minorName });

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  if (!(failure instanceof ConvexError)) throw new Error(`Not refused: ${String(failure)}`);
  return (failure.data as { code: unknown }).code;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** A training program whose series and class have these prices. */
async function clinic({
  seriesPriceCents = SERIES_CENTS,
  classPriceCents = CLASS_CENTS,
  ...options
}: RegistrationWorldOptions & { seriesPriceCents?: number | null; classPriceCents?: number } = {}) {
  const world = await registrationWorld({ kind: 'series', ...options });
  await world.t.run((ctx) =>
    ctx.db.patch('trainings', world.trainingId, {
      seriesPriceCents: seriesPriceCents ?? undefined,
      classPriceCents,
    }),
  );
  return world;
}

const paymentOf = async (world: RegistrationWorld, id: Id<'payments'>) =>
  (await world.payments()).find(({ _id }) => _id === id)!;

async function pay(world: RegistrationWorld, registration: Registration, who?: Caller) {
  await world.start(registration, who);
  const opened = (await world.payments()).at(-1)!;
  // Each charge is its own at Stripe, which is what a later refund is matched by.
  const session = { payment_intent: `pi_${opened._id}` };
  await deliver(world, checkoutEvent(opened, 'completed', { session }));
  return paymentOf(world, opened._id);
}

/** Registers for the class at `index` and pays for it. */
async function payClass(
  world: RegistrationWorld,
  { who = world.guardian, participant = SAM, index = 0 } = {},
) {
  const registration = await world.register(who, participant, 'class', world.classIds[index]);
  return pay(world, registration, who);
}

const seriesRows = async (world: RegistrationWorld) =>
  world.t.run(async (ctx) =>
    (await ctx.db.query('trainingRegistrations').collect()).filter(
      ({ classId }) => classId === undefined,
    ),
  );

const creditsOf = async (world: RegistrationWorld, who?: Caller | null) => {
  const page = await world.registerPage(who);
  return 'credits' in page ? page.credits : undefined;
};

const everything = ({ t }: RegistrationWorld) =>
  t.run(async (ctx) => ({
    registrations: await ctx.db.query('trainingRegistrations').collect(),
    waiting: await ctx.db.query('trainingWaitlistEntries').collect(),
    classes: await ctx.db.query('trainingClasses').collect(),
    payments: await ctx.db.query('payments').collect(),
  }));

const registeredCounts = async (world: RegistrationWorld) =>
  (await everything(world)).classes.map(({ registeredCount }) => registeredCount);

/** What the organizer reads beside the registrant in the class at `index`. */
const listedPayments = async ({ as, admin, classIds }: RegistrationWorld, index = 0) =>
  (
    await as(admin).query(api.trainingRegistrations.listForClass, {
      trainingClassId: classIds[index],
    })
  ).map(({ payment }) => payment);

const lineOnTrainingPage = ({ as, guardian }: RegistrationWorld) =>
  as(guardian).query(api.trainingRegistrations.listMineForTraining, TRAINING_SLUGS);

describe('a series in place of a paid class', () => {
  test('costs the series price less the class on the page, in Checkout, and on Home, until it is paid', async () => {
    const world = await clinic();
    await payClass(world);
    const charge = { priceCents: SERIES_CENTS, amountCents: 10_000 };
    expect(await world.registerPage()).toMatchObject({
      payment: { priceCents: SERIES_CENTS, amountCents: SERIES_CENTS },
      credits: [{ participant: storedParticipant(SAM), creditCents: CLASS_CENTS, payment: charge }],
    });

    const series = await world.register();
    expect(await world.homeRows()).toMatchObject([
      { kind: 'series', payment: { state: 'due', creditCents: CLASS_CENTS, ...charge } },
    ]);
    expect(await listedPayments(world)).toEqual([{ state: 'due' }]);
    expect(await lineOnTrainingPage(world)).toMatchObject({ paymentDue: true });

    await world.start(series);
    const payment = (await world.payments()).at(-1)!;
    expect((await world.calls()).at(-1)).toMatchObject({ amount: 10_000, fee: 500 });
    expect(payment).toMatchObject({
      ...series,
      base: 10_000,
      amount: 10_000,
      count: 0,
      floorPart: 0,
      owed: 500,
      checkoutLineItems: [{ name: 'Serving Clinic: series', amount: 10_000 }],
    });
    expect(await world.homePayment()).toMatchObject({ state: 'pending', ...charge });

    await deliver(world, checkoutEvent(payment, 'completed'));
    expect(await world.homePayment()).toMatchObject({
      state: 'paid',
      creditCents: CLASS_CENTS,
      ...charge,
    });
    expect(await listedPayments(world)).toEqual([{ state: 'paid' }]);
    expect(await lineOnTrainingPage(world)).not.toHaveProperty('paymentDue');
    expect(await refusal(world.start(series))).toBe('already_paid');
  });

  test('leaves the class payment paid and naming the series, and the class its place count', async () => {
    const world = await clinic();
    const paid = await payClass(world);
    expect(await registeredCounts(world)).toEqual([1, 0, 0]);

    await world.register();

    const [series] = await seriesRows(world);
    expect(series.creditCents).toBe(CLASS_CENTS);
    expect(await world.onlyPayment()).toEqual({ ...paid, creditedToRegistrationId: series._id });
    expect(await registeredCounts(world)).toEqual([1, 1, 1]);
  });

  test('adds up every paid class of the participant, a past one included, and no unpaid one', async () => {
    const world = await clinic();
    await payClass(world, { index: 0 });
    await payClass(world, { index: 1 });
    await world.register(undefined, undefined, 'class', world.classIds[2]);
    await world.t.run((ctx) =>
      ctx.db.patch('trainingClasses', world.classIds[0], { date: '2030-01-01' }),
    );
    expect(await creditsOf(world)).toMatchObject([{ creditCents: 4_000 }]);

    const series = await world.register();
    await world.start(series);

    expect((await world.calls()).at(-1)).toMatchObject({ amount: 8_000, fee: 400 });
    expect(await world.registrations()).toHaveLength(1);
  });

  test('gives the credit once: the class is gone, and its payment opens no Checkout', async () => {
    const world = await clinic();
    const paid = await payClass(world);
    await world.register();
    const { trainingRegistrationId } = paid;

    expect(await creditsOf(world)).toBeUndefined();
    expect(
      await refusal(
        world.start({
          kind: 'registration',
          trainingRegistrationId: trainingRegistrationId!,
        }),
      ),
    ).toBe(FORBIDDEN_CODE);
    expect(await refusal(world.register())).toBe('alreadyRegistered');
  });

  test.each([
    { covers: 'the whole price', classPriceCents: 12_000 },
    { covers: 'more than the price', classPriceCents: 14_000 },
    { covers: 'all but $0.99', classPriceCents: 11_901 },
  ])('owes nothing when the class covers $covers', async ({ classPriceCents }) => {
    const world = await clinic({ classPriceCents });
    await payClass(world);
    expect(await creditsOf(world)).toEqual([
      { participant: storedParticipant(SAM), creditCents: classPriceCents },
    ]);
    const callsBefore = await world.calls();

    const series = await world.register();

    expect(await refusal(world.start(series))).toBe('already_paid');
    expect(await world.calls()).toEqual(callsBefore);
    expect(await world.payments()).toHaveLength(1);
    expect(await world.homePayment()).toMatchObject({
      state: 'paid',
      paymentId: null,
      priceCents: SERIES_CENTS,
      creditCents: classPriceCents,
      amountCents: 0,
    });
    expect(await listedPayments(world)).toEqual([{ state: 'paid' }]);
    expect(await lineOnTrainingPage(world)).not.toHaveProperty('paymentDue');
  });

  test('charges the last $1.00, with its fee', async () => {
    const world = await clinic({ classPriceCents: 11_900 });
    await payClass(world);

    await world.start(await world.register());

    expect((await world.calls()).at(-1)).toMatchObject({ amount: 100, fee: 5 });
  });

  test('takes the credit off the price alone when the platform fee is added on top', async () => {
    const world = await clinic({ feeShownToPayer: true });
    expect(await payClass(world)).toMatchObject({ base: 2_000, amount: 2_200 });
    const charge = { priceCents: SERIES_CENTS, amountCents: 10_500, platformFeeCents: 500 };
    expect(await creditsOf(world)).toEqual([
      { participant: storedParticipant(SAM), creditCents: 2_000, payment: charge },
    ]);

    await world.start(await world.register());

    expect((await world.calls()).at(-1)).toMatchObject({ amount: 10_500, fee: 500 });
    expect(await world.homePayment()).toMatchObject(charge);
  });

  test('keeps one Checkout open at a time, for the same amount after a failure or an expiry', async () => {
    const world = await clinic();
    await payClass(world);
    const series = await world.register();

    for (const closes of ['async_payment_failed', 'expired'] as const) {
      const [first, second] = await Promise.all([world.start(series), world.start(series)]);
      expect(second).toEqual(first);
      const open = (await world.payments()).filter(({ status }) => status === 'pending');
      expect(open).toMatchObject([{ amount: 10_000, owed: 500 }]);
      await deliver(world, checkoutEvent(open[0], closes));
      expect(await world.homePayment()).toMatchObject({
        state: closes === 'expired' ? 'due' : 'failed',
        amountCents: 10_000,
      });
    }

    await world.start(series);
    expect((await world.payments()).at(-1)).toMatchObject({ status: 'pending', amount: 10_000 });
  });

  test('a page from before the credit, which shows the full price, charges what is left', async () => {
    const world = await clinic();
    await payClass(world);
    const { as, guardian, trainingId } = world;

    const answer = await as(guardian).mutation(api.trainingRegistrations.register, {
      trainingId,
      participant: await asked(as(guardian), SAM),
      ageConfirmed: true,
    });
    expect(Object.keys(answer)).toEqual(['registrationId']);
    await world.start({ kind: 'registration', trainingRegistrationId: answer.registrationId });

    expect((await world.calls()).at(-1)).toMatchObject({ amount: 10_000 });
  });
});

describe('the credit of a class whose payment changed', () => {
  type Paid = Awaited<ReturnType<typeof payClass>>;
  const lost = (paid: Paid) => disputeEvent(paid, 'closed', { status: 'lost' });

  test.each([
    {
      change: 'partly refunded',
      events: (paid: Paid) => [refundEvent(paid, { amount_refunded: 500 })],
      ...{ creditCents: 1_500, amount: 10_500, fee: 525 },
    },
    {
      change: 'refunded in full',
      events: (paid: Paid) => [refundEvent(paid, {})],
      ...{ creditCents: 0, amount: 12_000, fee: 600 },
    },
    {
      change: 'lost to a dispute',
      events: (paid: Paid) => [lost(paid)],
      ...{ creditCents: 0, amount: 12_000, fee: 600 },
    },
    {
      change: 'partly refunded, then lost to a dispute',
      events: (paid: Paid) => [refundEvent(paid, { amount_refunded: 500 }), lost(paid)],
      ...{ creditCents: 0, amount: 12_000, fee: 600 },
    },
    {
      change: 'disputed, with no answer yet',
      events: (paid: Paid) => [disputeEvent(paid, 'created')],
      ...{ creditCents: 2_000, amount: 10_000, fee: 500 },
    },
    {
      change: 'disputed, and the dispute won',
      events: (paid: Paid) => [disputeEvent(paid, 'closed', { status: 'won' })],
      ...{ creditCents: 2_000, amount: 10_000, fee: 500 },
    },
  ])('$change: $creditCents cents', async ({ events, creditCents, amount, fee }) => {
    const world = await clinic();
    const paid = await payClass(world);
    for (const event of events(paid)) {
      expect(await deliver(world, event)).toMatchObject({ text: 'applied' });
    }
    expect(await creditsOf(world)).toEqual([
      {
        participant: storedParticipant(SAM),
        creditCents,
        payment: { priceCents: SERIES_CENTS, amountCents: amount },
      },
    ]);

    await world.start(await world.register());

    expect((await seriesRows(world))[0].creditCents).toBe(creditCents);
    expect((await world.calls()).at(-1)).toMatchObject({ amount, fee });
  });

  test('takes no second per-player floor after a full refund', async () => {
    const world = await clinic({ seriesPriceCents: 2_500 });
    await deliver(world, refundEvent(await payClass(world), {}));

    await world.start(await world.register());

    expect((await world.calls()).at(-1)).toMatchObject({ amount: 2_500, fee: 125 });
  });

  test('is never below zero when the refund returned an added fee too', async () => {
    const world = await clinic({ feeShownToPayer: true });
    await deliver(world, refundEvent(await payClass(world), { amount_refunded: 2_200 }));

    expect(await creditsOf(world)).toMatchObject([{ creditCents: 0 }]);
  });

  test('stays as it was at the switch when the class is refunded later', async () => {
    const world = await clinic();
    const paid = await payClass(world);
    const series = await world.register();

    expect(await deliver(world, refundEvent(paid, {}))).toMatchObject({ text: 'applied' });

    expect(await world.homePayment()).toMatchObject({ state: 'due', amountCents: 10_000 });
    await world.start(series);
    expect((await world.calls()).at(-1)).toMatchObject({ amount: 10_000 });
  });
});

describe('a series with nothing to credit', () => {
  test('replaces an unpaid class at the full price, with the fee of one person', async () => {
    const world = await clinic();
    await world.register(undefined, undefined, 'class');
    expect(await creditsOf(world)).toBeUndefined();

    await world.start(await world.register());

    expect((await seriesRows(world))[0]).not.toHaveProperty('creditCents');
    expect(await world.onlyPayment()).toMatchObject({ amount: 12_000, count: 1, owed: 600 });
    expect(await world.homePayment()).not.toHaveProperty('creditCents');
  });

  test('stores no credit with no price of its own, and the class payment still names it', async () => {
    const world = await clinic({ seriesPriceCents: null });
    await payClass(world);
    expect(await creditsOf(world)).toBeUndefined();

    await world.register();

    const [series] = await seriesRows(world);
    expect(series).not.toHaveProperty('creditCents');
    expect(await world.onlyPayment()).toMatchObject({ creditedToRegistrationId: series._id });
    expect(await world.homePayment()).toBeUndefined();
  });
});

describe('whose credit it is', () => {
  test('one child’s class gives nothing to another child or to the guardian', async () => {
    const world = await clinic();
    const paid = await payClass(world);
    expect(await creditsOf(world)).toMatchObject([{ participant: storedParticipant(SAM) }]);

    for (const participant of [minor('Mia R.'), SELF_PARTICIPANT]) {
      await world.start(await world.register(undefined, participant));
      expect((await world.calls()).at(-1)).toMatchObject({ amount: 12_000, fee: 600 });
    }

    expect(await world.registrations()).toHaveLength(3);
    expect(await paymentOf(world, paid._id)).not.toHaveProperty('creditedToRegistrationId');
  });

  test('a minor keeps their credit after the guardian renames them', async () => {
    const world = await clinic();
    await payClass(world);
    const guardian = world.as(world.guardian);
    const [{ minorId }] = await guardian.query(api.minors.listMine, {});
    await guardian.mutation(api.minors.rename, { minorId, name: 'Sam Rivera' });
    const renamed = { kind: 'minor', minorId, minorName: 'Sam Rivera' } as const;
    expect(await creditsOf(world)).toMatchObject([{ participant: renamed, creditCents: 2_000 }]);

    await world.start(await world.register(undefined, renamed));

    expect((await world.calls()).at(-1)).toMatchObject({ amount: 10_000 });
  });

  test('each of the account holder and their minors has their own', async () => {
    const world = await clinic();
    await payClass(world, { participant: SELF_PARTICIPANT });
    await payClass(world, { participant: SAM, index: 0 });
    await payClass(world, { participant: SAM, index: 1 });

    const credits = (await creditsOf(world))!;
    expect(
      credits.map(({ participant, creditCents }) => [participant.kind, creditCents]).sort(),
    ).toEqual([
      ['minor', 4_000],
      ['self', 2_000],
    ]);
  });

  test('no one reads another account’s, and a signed-out visitor or a class’s page reads none', async () => {
    const world = await clinic();
    await payClass(world);

    expect(await creditsOf(world, world.captain)).toBeUndefined();
    expect(await creditsOf(world, world.admin)).toBeUndefined();
    expect(await creditsOf(world, null)).toBeUndefined();
    const ofClass = await world
      .as(world.guardian)
      .query(api.trainingRegistrations.getForRegistration, {
        ...TRAINING_SLUGS,
        classId: world.classIds[1],
      });
    expect(ofClass).toMatchObject({ payment: { amountCents: CLASS_CENTS } });
    expect(ofClass).not.toHaveProperty('credits');

    // The same child's name under another guardian is another child.
    await world.start(await world.register(world.captain, SAM), world.captain);
    expect((await world.calls()).at(-1)).toMatchObject({ amount: 12_000 });
  });
});

/** The guardian's child, who has paid for the first class, waits for the series, and every class then has room. */
async function waitingWithPaidClass(options?: Parameters<typeof clinic>[0]) {
  const world = await clinic(options);
  await payClass(world);
  await world.setPlaces(1);
  await world.register(world.captain, SELF_PARTICIPANT, 'class', world.classIds[1]);
  const entry = await world.wait(world.guardian, SAM);
  await world.setPlaces(3);
  return { world, entry };
}

describe('promotion of a waiting participant who has paid for a class', () => {
  test('leaves the series price less the class due', async () => {
    const { world, entry } = await waitingWithPaidClass();

    const { registrationId } = await world.promote(entry);

    expect(await world.homePayment()).toMatchObject({ state: 'due', amountCents: 10_000 });
    expect(await world.payments()).toMatchObject([
      { status: 'paid', creditedToRegistrationId: registrationId },
    ]);
  });

  test.each([
    [
      'an organizer who is not assigned to the program',
      (w: RegistrationWorld) => w.as(w.assignedOrganizer),
    ],
    ['an admin of another organization', (w: RegistrationWorld) => w.as(w.foreignAdmin)],
    ['a signed-out caller', (w: RegistrationWorld) => w.t],
  ])('is refused to %s, and credits nothing', async (_, callerOf) => {
    const { world, entry } = await waitingWithPaidClass();
    const before = await everything(world);

    await expect(
      callerOf(world).mutation(api.trainingWaitlist.promote, entry as never),
    ).rejects.toThrow(/Sign in required|Not allowed/);

    expect(await everything(world)).toEqual(before);
  });
});

describe('while the organization cannot take payments', () => {
  test('refuses to register or promote someone with $20.00 left to pay, and writes nothing', async () => {
    const { world, entry } = await waitingWithPaidClass({ classPriceCents: 10_000 });
    await world.setAccountStatus('restricted');
    const before = await everything(world);

    expect(await refusal(world.promote(entry))).toBe('payments_unavailable');
    expect(await everything(world)).toEqual(before);

    const open = await clinic({ classPriceCents: 10_000 });
    await payClass(open);
    await open.setAccountStatus('restricted');
    const untouched = await everything(open);
    expect(await refusal(open.register())).toBe('payments_unavailable');
    expect(await everything(open)).toEqual(untouched);
  });

  test('registers and promotes someone whose classes cover the series', async () => {
    const { world, entry } = await waitingWithPaidClass({ classPriceCents: 12_000 });
    await world.setAccountStatus('restricted');
    await world.promote(entry);
    expect(await world.homePayment()).toMatchObject({ state: 'paid' });

    const open = await clinic({ classPriceCents: 12_000 });
    await payClass(open);
    await open.setAccountStatus('restricted');
    expect(await open.registerPage()).toMatchObject({
      payments: 'unavailable',
      credits: [{ creditCents: 12_000 }],
    });
    await open.register();
    expect(await open.homePayment()).toMatchObject({ state: 'paid' });
  });
});
