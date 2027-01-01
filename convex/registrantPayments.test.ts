/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { SELF_PARTICIPANT, type ParticipantName } from './lib/individualRegistration';
import { insertCampSession } from './lib/tenantWrites';
import {
  checkoutEvent,
  deliver,
  disputeEvent,
  NOW,
  refundEvent,
  stubPaymentEnv,
} from './paymentWorld.setup';
import {
  CAMP_SLUGS,
  LISTED_PRICES,
  registrationWorld,
  SAM,
  TRAINING_SLUGS,
  type Registration,
  type RegistrationWorld,
} from './registrationWorld.setup';

type Caller = Parameters<RegistrationWorld['as']>[0];

const minor = (minorName: string): ParticipantName => ({ kind: 'minor', minorName });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Opens the Checkout of a registration, and gives its payment. */
async function openCheckout(world: RegistrationWorld, registration: Registration, who?: Caller) {
  await world.start(registration, who);
  return (await world.payments()).at(-1)!;
}

const paymentOf = async (world: RegistrationWorld, id: Id<'payments'>) =>
  (await world.payments()).find(({ _id }) => _id === id)!;

async function pay(world: RegistrationWorld, registration: Registration, who?: Caller) {
  const payment = await openCheckout(world, registration, who);
  await deliver(world, checkoutEvent(payment, 'completed'));
  return paymentOf(world, payment._id);
}

/** Finishes Checkout with a bank payment that has not settled. */
async function payByBank(world: RegistrationWorld, registration: Registration, who?: Caller) {
  const payment = await openCheckout(world, registration, who);
  await deliver(
    world,
    checkoutEvent(payment, 'completed', { session: { payment_status: 'unpaid' } }),
  );
}

const sessionList = ({ as, admin, sessionId }: RegistrationWorld, who: Caller = admin) =>
  as(who).query(api.campRegistrations.listForSession, { sessionId });

const classList = (
  { as, admin, classIds }: RegistrationWorld,
  { who = admin, index = 0 }: { who?: Caller; index?: number } = {},
) => as(who).query(api.trainingRegistrations.listForClass, { trainingClassId: classIds[index] });

type Rows = Awaited<ReturnType<typeof sessionList>> | Awaited<ReturnType<typeof classList>>;

const paymentsByName = (rows: Rows) =>
  Object.fromEntries(rows.map(({ name, payment }) => [name, payment]));

describe('the payment of each registrant of a camp session', () => {
  test('is paid, processing, or due, and changes with the payment', async () => {
    const world = await registrationWorld();
    await pay(world, await world.register(world.guardian, minor('Ana R.')));
    await payByBank(world, await world.register(world.guardian, minor('Ben R.')));
    const cal = await world.register(world.guardian, minor('Cal R.'));
    await openCheckout(world, await world.register(world.guardian, minor('Dee R.')));
    const eli = await openCheckout(world, await world.register(world.guardian, minor('Eli R.')));
    await deliver(world, checkoutEvent(eli, 'async_payment_failed'));

    expect(paymentsByName(await sessionList(world))).toEqual({
      'Ana R.': { state: 'paid' },
      'Ben R.': { state: 'processing' },
      'Cal R.': { state: 'due' },
      'Dee R.': { state: 'due' },
      'Eli R.': { state: 'due' },
    });

    await pay(world, cal);
    expect(paymentsByName(await sessionList(world))['Cal R.']).toEqual({ state: 'paid' });
  });

  test('is absent where the session has no price', async () => {
    const world = await registrationWorld({ priced: false });
    await world.register();
    const rows = await sessionList(world);
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty('payment');
  });
});

describe('the payment of each registrant of a training class', () => {
  test('is that of the series for a series registrant, and that of the class for a single-class one', async () => {
    const world = await registrationWorld();
    await pay(world, await world.register(world.guardian, minor('Ana R.'), 'series'));
    const ben = await world.register(world.guardian, minor('Ben R.'), 'class');

    expect(paymentsByName(await classList(world))).toEqual({
      'Ana R.': { state: 'paid' },
      'Ben R.': { state: 'due' },
    });
    expect(paymentsByName(await classList(world, { index: 1 }))).toEqual({
      'Ana R.': { state: 'paid' },
    });

    await pay(world, ben);
    expect(paymentsByName(await classList(world))['Ben R.']).toEqual({ state: 'paid' });
  });

  test('is absent on both kinds with no price, and on a series registrant of a free series with a priced class', async () => {
    const world = await registrationWorld({ priced: false });
    await world.register(world.guardian, minor('Ana R.'), 'series');
    await world.register(world.guardian, minor('Ben R.'), 'class');
    const free = await classList(world);
    expect(free).toHaveLength(2);
    for (const row of free) expect(row).not.toHaveProperty('payment');

    await world.t.run((ctx) =>
      ctx.db.patch('trainings', world.trainingId, { classPriceCents: LISTED_PRICES.class }),
    );
    const [series, single] = await classList(world);
    expect(series).toMatchObject({ name: 'Ana R.', kind: 'series' });
    expect(series).not.toHaveProperty('payment');
    expect(single).toMatchObject({ name: 'Ben R.', payment: { state: 'due' } });
  });
});

describe.each(['camp', 'series', 'class'] as const)(
  'a paid %s registration in the list',
  (kind) => {
    const listed = async (world: RegistrationWorld) =>
      kind === 'camp' ? await sessionList(world) : await classList(world);

    test('stays paid when it is refunded or disputed, with the words for it', async () => {
      const world = await registrationWorld({ kind });
      const payment = await pay(world, await world.register());

      await deliver(world, refundEvent(payment, { amount_refunded: 500 }));
      expect((await listed(world))[0]?.payment).toEqual({
        state: 'paid',
        adjustments: ['Partly refunded ($5.00)'],
      });

      await deliver(world, disputeEvent(payment, 'created'));
      expect((await listed(world))[0]?.payment).toEqual({
        state: 'paid',
        adjustments: ['Partly refunded ($5.00) · Disputed'],
      });
    });

    test.each([
      [
        'an organizer who is not assigned to the program',
        (w: RegistrationWorld) => w.as(w.assignedOrganizer),
      ],
      ['an admin of another organization', (w: RegistrationWorld) => w.as(w.foreignAdmin)],
      ['the registrant', (w: RegistrationWorld) => w.as(w.guardian)],
      ['a signed-out caller', (w: RegistrationWorld) => w.t],
    ])('is refused to %s', async (_, callerOf) => {
      const world = await registrationWorld({ kind });
      await pay(world, await world.register());
      const caller = callerOf(world);
      const asked =
        kind === 'camp'
          ? caller.query(api.campRegistrations.listForSession, { sessionId: world.sessionId })
          : caller.query(api.trainingRegistrations.listForClass, {
              trainingClassId: world.classIds[0],
            });
      await expect(asked).rejects.toThrow(/Sign in required|Not allowed/);
    });
  },
);

describe('campRegistrations.listPaymentDueForCamp', () => {
  const dueFor = (
    { as, t }: RegistrationWorld,
    who: Caller | null,
    campSlug: string = CAMP_SLUGS.campSlug,
  ): Promise<Id<'campSessions'>[]> =>
    (who ? as(who) : t).query(api.campRegistrations.listPaymentDueForCamp, {
      ...CAMP_SLUGS,
      campSlug,
    });

  /** A second session of the camp. */
  const addWeek2 = (world: RegistrationWorld) =>
    world.t.run(async (ctx) =>
      insertCampSession(ctx, (await ctx.db.get('camps', world.campId))!, {
        ...{ name: 'Week 2', startDate: '2030-06-17', endDate: '2030-06-21' },
        ...{ places: 12, registrationDeadline: '2030-06-03', priceCents: LISTED_PRICES.camp },
      }),
    );

  test('gives each account only its own sessions with a payment due', async () => {
    const world = await registrationWorld();
    const week2 = await addWeek2(world);
    await world.register(world.stranger, SELF_PARTICIPANT);
    await world.as(world.guardian).mutation(api.campRegistrations.register, {
      ...{ sessionId: week2, participant: SELF_PARTICIPANT, ageConfirmed: true },
    });

    expect(await dueFor(world, world.stranger)).toEqual([world.sessionId]);
    expect(await dueFor(world, world.guardian)).toEqual([week2]);
    expect(await dueFor(world, world.captain)).toEqual([]);
    expect(await dueFor(world, world.admin)).toEqual([]);
  });

  test('gives a guardian the session of a minor whose payment is due, until every one is paid', async () => {
    const world = await registrationWorld();
    await pay(world, await world.register(world.guardian, SELF_PARTICIPANT));
    const sam = await world.register(world.guardian, SAM);
    expect(await dueFor(world, world.guardian)).toEqual([world.sessionId]);

    await pay(world, sam);
    expect(await dueFor(world, world.guardian)).toEqual([]);
  });

  test('leaves out a bank payment in progress, and a session with no price', async () => {
    const world = await registrationWorld();
    await payByBank(world, await world.register());
    expect(await dueFor(world, world.guardian)).toEqual([]);

    const free = await registrationWorld({ priced: false });
    await free.register();
    expect(await dueFor(free, free.guardian)).toEqual([]);
  });

  test('leaves out a session once it has ended, as Home does', async () => {
    const world = await registrationWorld();
    await world.register();
    const { endDate } = (await world.t.run((ctx) => ctx.db.get('campSessions', world.sessionId)))!;
    const lastMoment = Date.parse(`${endDate}T12:00:00Z`) + 24 * 60 * 60 * 1000 - 1;
    vi.setSystemTime(lastMoment);
    expect(await dueFor(world, world.guardian)).toEqual([world.sessionId]);
    vi.setSystemTime(lastMoment + 1);
    expect(await dueFor(world, world.guardian)).toEqual([]);
  });

  test('is empty signed out, and for an unknown or a draft camp', async () => {
    const world = await registrationWorld();
    await world.register();
    expect(await dueFor(world, null)).toEqual([]);
    expect(await dueFor(world, world.guardian, 'no-such-camp')).toEqual([]);

    await world.t.run(async (ctx) => {
      const { programId } = (await ctx.db.get('camps', world.campId))!;
      await ctx.db.patch('programs', programId, { status: 'draft' });
    });
    expect(await dueFor(world, world.guardian)).toEqual([]);
  });
});

describe('trainingRegistrations.listMineForTraining with prices', () => {
  const mine = ({ as, t }: RegistrationWorld, who: Caller | null) =>
    (who ? as(who) : t).query(api.trainingRegistrations.listMineForTraining, TRAINING_SLUGS);

  test('says a series payment is due until each of the caller’s is paid, and to nobody else', async () => {
    const world = await registrationWorld({ kind: 'series' });
    await pay(world, await world.register(world.guardian, SELF_PARTICIPANT));
    const sam = await world.register(world.guardian, SAM);
    const held = { self: true, minorNames: ['Sam R.'], classes: [] };
    const none = { self: false, minorNames: [], classes: [] };

    expect(await mine(world, world.guardian)).toEqual({ ...held, paymentDue: true });
    expect(await mine(world, world.stranger)).toEqual(none);
    expect(await mine(world, null)).toEqual(none);

    await payByBank(world, sam);
    expect(await mine(world, world.guardian)).toEqual(held);
  });

  test('says it on each class whose payment is due, and not on the series', async () => {
    const world = await registrationWorld({ kind: 'class' });
    const [first, second] = world.classIds;
    await pay(world, await world.register(world.guardian, SAM, 'class', first));
    await world.register(world.guardian, minor('Ava R.'), 'class', second);
    await pay(world, await world.register(world.guardian, SAM, 'class', second));

    expect(await mine(world, world.guardian)).toEqual({
      self: false,
      minorNames: [],
      classes: [
        { classId: first, self: false, minorNames: ['Sam R.'] },
        { classId: second, self: false, minorNames: ['Ava R.', 'Sam R.'], paymentDue: true },
      ],
    });
  });

  test('says nothing where nothing is charged', async () => {
    const world = await registrationWorld({ priced: false });
    await world.register(world.guardian, SAM, 'series');
    await world.register(world.guardian, minor('Ava R.'), 'class');
    const answer = await mine(world, world.guardian);
    expect(answer).not.toHaveProperty('paymentDue');
    expect(answer.classes[0]).not.toHaveProperty('paymentDue');
  });
});
