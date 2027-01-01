/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { SELF_PARTICIPANT, type ParticipantName } from './lib/individualRegistration';
import { insertTrainingSeriesRegistration } from './lib/trainingRegistrationWrites';
import { deleteUserRecord } from './lib/users';
import {
  addPlatformBill,
  checkoutEvent,
  deliver,
  disputeEvent,
  NOW,
  refundEvent,
  refusal,
  removeAccount,
  sendBillEvent,
  stubPaymentEnv,
} from './paymentWorld.setup';
import {
  CAMP_SLUGS,
  REGISTRATIONS,
  registrationIdOf,
  registrationWorld,
  SAM,
  TRAINING_SLUGS,
  type Registration,
  type RegistrationWorld,
  type RegistrationWorldOptions,
} from './registrationWorld.setup';
import { fieldsOf } from './test.setup';
import { participantNamed } from './lib/minors';
import { storedParticipant } from './savedMinors.setup';

const FLOOR = 200;
const NOTHING = { fees: [], groups: [] };
const PAUSED = { code: 'platform_bill_past_due' };
const NAMES = { camp: 'Gulf Skills Camp', series: 'Serving Clinic', class: 'Serving Clinic' };
const LEO: ParticipantName = { kind: 'minor', minorName: 'Leo R.' };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const freeWorld = (options: RegistrationWorldOptions = {}) =>
  registrationWorld({ priced: false, ...options });

/** A training program with these prices, `0` for none. */
async function clinic({
  seriesPriceCents = 0,
  classPriceCents = 0,
  ...options
}: RegistrationWorldOptions & { seriesPriceCents?: number; classPriceCents?: number } = {}) {
  const world = await freeWorld({ kind: 'series', ...options });
  await world.t.run((ctx) =>
    ctx.db.patch('trainings', world.trainingId, {
      seriesPriceCents: seriesPriceCents || undefined,
      classPriceCents: classPriceCents || undefined,
    }),
  );
  return world;
}

const programFields = (world: RegistrationWorld, kind = world.kind) =>
  kind === 'camp' ? { campId: world.campId } : { trainingId: world.trainingId };

const refOf = (registration: Registration) =>
  'campRegistrationId' in registration
    ? { campRegistrationId: registration.campRegistrationId }
    : { trainingRegistrationId: registration.trainingRegistrationId };

const totals = ({ groups }: Awaited<ReturnType<RegistrationWorld['billed']>>) =>
  groups.map(({ count, amountCents, status }) => ({ count, amountCents, status }));

const pendingTotals = (count: number) => [
  { count, amountCents: count * FLOOR, status: 'pending' as const },
];

const registerClass = (world: RegistrationWorld, index = 0, participant = SAM) =>
  world.register(world.guardian, participant, 'class', world.classIds[index]);

/** Everything a registration, a waitlist, or a fee writes. */
const written = ({ t }: RegistrationWorld) =>
  t.run(async (ctx) => ({
    campRegistrations: await ctx.db.query('campRegistrations').collect(),
    trainingRegistrations: await ctx.db.query('trainingRegistrations').collect(),
    campWaitlistEntries: await ctx.db.query('campWaitlistEntries').collect(),
    trainingWaitlistEntries: await ctx.db.query('trainingWaitlistEntries').collect(),
    campSessions: await ctx.db.query('campSessions').collect(),
    trainingClasses: await ctx.db.query('trainingClasses').collect(),
    payments: await ctx.db.query('payments').collect(),
    billedFees: await ctx.db.query('billedFees').collect(),
    billedFeeGroups: await ctx.db.query('billedFeeGroups').collect(),
  }));

async function pay(world: RegistrationWorld, registration: Registration): Promise<Doc<'payments'>> {
  await world.start(registration);
  const opened = (await world.payments()).at(-1)!;
  const session = { payment_intent: `pi_${opened._id}` };
  await deliver(world, checkoutEvent(opened, 'completed', { session }));
  return (await world.payments()).find(({ _id }) => _id === opened._id)!;
}

const seriesRow = ({ t }: RegistrationWorld) =>
  t.run(async (ctx) =>
    (await ctx.db.query('trainingRegistrations').collect()).find(
      ({ classId }) => classId === undefined,
    ),
  );

const nextBill = (world: RegistrationWorld) =>
  world.as(world.admin).query(api.billing.nextBill, { organizationId: world.a });

/** Waits for what `kind` is, which has a place free again. `fill` takes the last place before that. */
async function waiting(
  world: RegistrationWorld,
  fill: () => Promise<unknown> = () => world.register(world.captain, SELF_PARTICIPANT),
) {
  await world.setPlaces(1);
  await fill();
  const entry = await world.wait(world.guardian, SAM);
  await world.setPlaces(3);
  return entry;
}

/** The last class is full, so the whole series is. */
const fillLastClass = (world: RegistrationWorld) => () =>
  world.register(world.captain, SELF_PARTICIPANT, 'class', world.classIds[2]);

describe.each(REGISTRATIONS)('a free %s', (kind) => {
  test('bills the floor once for each person, in one group of its program', async () => {
    const world = await freeWorld({ kind });

    const registration = await world.register();

    const { fees, groups } = await world.billed();
    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({
      organizationId: world.a,
      ...programFields(world),
      ...refOf(registration),
      reason: 'free_season',
      ...{ base: 0, bps: 500, floorCents: FLOOR, count: 1, amountCents: FLOOR },
      groupId: groups[0]._id,
      billedAt: expect.any(Number) as number,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      organizationId: world.a,
      ...programFields(world),
      reason: 'free_season',
      ...pendingTotals(1)[0],
    });
    for (const row of [fees[0], groups[0]]) {
      expect(
        [row.seasonId, row.tournamentId, row.campId, row.trainingId].filter(Boolean),
      ).toHaveLength(1);
    }

    await world.register(world.guardian, SELF_PARTICIPANT);
    await world.register(world.captain, SELF_PARTICIPANT);
    expect(totals(await world.billed())).toEqual(pendingTotals(3));
  });

  test('keeps one group and both fees when two people register at once', async () => {
    const world = await freeWorld({ kind });
    await Promise.all([world.register(), world.register(world.captain, SELF_PARTICIPANT)]);
    const { fees, groups } = await world.billed();
    expect(totals({ fees, groups })).toEqual(pendingTotals(2));
    expect(fees.map(({ groupId }) => groupId)).toEqual([groups[0]._id, groups[0]._id]);
  });

  test('bills one of two equal presses', async () => {
    const world = await freeWorld({ kind });
    const answers = await Promise.allSettled([world.register(), world.register()]);
    expect(answers.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(totals(await world.billed())).toEqual(pendingTotals(1));
  });

  test('opens another group once the first is on a bill', async () => {
    const world = await freeWorld({ kind });
    await world.register();
    await world.t.mutation(internal.platformBills.closeBill, {
      organizationId: world.a,
      period: '2030-04',
    });
    await world.register(world.captain, SELF_PARTICIPANT);
    expect(totals(await world.billed())).toEqual([
      { count: 1, amountCents: FLOOR, status: 'invoiced' },
      { count: 1, amountCents: FLOOR, status: 'pending' },
    ]);
  });

  test('bills nothing for a waitlist entry until it is promoted', async () => {
    const world = await freeWorld({ kind });
    const entry = await waiting(world);
    expect(totals(await world.billed())).toEqual(pendingTotals(1));

    const { registrationId } = await world.promote(entry);

    const { fees, groups } = await world.billed();
    expect(totals({ fees, groups })).toEqual(pendingTotals(2));
    expect(fees[1].campRegistrationId ?? fees[1].trainingRegistrationId).toBe(registrationId);
  });

  test('bills nothing when its program copied no fee settings, also with a past-due bill', async () => {
    const world = await freeWorld({ kind });
    const none = { feePercentBps: undefined, feeFloorCents: undefined, feeShownToPayer: undefined };
    await world.t.run(async (ctx) => {
      await ctx.db.patch('camps', world.campId, none);
      await ctx.db.patch('trainings', world.trainingId, none);
    });
    await addPlatformBill(world);
    await world.register();
    expect(await world.billed()).toEqual(NOTHING);
  });

  test.each(['no', 'a restricted'] as const)(
    'bills the fee of an organization with %s Stripe account, which waits',
    async (account) => {
      const world = await freeWorld({ kind });
      if (account === 'no') await removeAccount(world);
      else await world.setAccountStatus('restricted');
      await world.register();
      await world.t.mutation(internal.platformBills.closeBills, {});
      expect(totals(await world.billed())).toMatchObject([{ count: 1, amountCents: FLOOR }]);
    },
  );

  test('keeps the fee and the total when the registrant deletes their account', async () => {
    const world = await freeWorld({ kind });
    await world.register();
    await world.register(world.guardian, SELF_PARTICIPANT);
    const billed = await world.billed();

    await world.t.run((ctx) => deleteUserRecord(ctx, world.guardian.authUserId));

    expect(await world.registrations()).toEqual([]);
    expect(await world.billed()).toEqual(billed);
    expect((await nextBill(world)).totalCents).toBe(2 * FLOOR);
  });

  test('goes on the monthly bill as one item with the program’s name', async () => {
    const world = await freeWorld({ kind });
    await world.register();
    await world.register(world.guardian, SELF_PARTICIPANT);
    await world.register(world.captain, SELF_PARTICIPANT);
    const names = {
      leagueName: 'Org A',
      seasonName: NAMES[kind],
      programName: NAMES[kind],
    };
    expect(await nextBill(world)).toEqual({
      groups: [{ ...names, reason: 'free_season', count: 3, amountCents: 600 }],
      totalCents: 600,
      more: false,
      firstBillLimit: { capCents: 10_000, owedCents: 600 },
    });

    await world.t.mutation(internal.platformBills.closeBills, {});
    await world.t.finishAllScheduledFunctions(vi.runAllTimers);

    const invoices = await world.t.run((ctx) => ctx.db.query('testInvoices').collect());
    expect(invoices).toHaveLength(1);
    expect(
      invoices[0].items.map(({ description, amountCents }) => [description, amountCents]),
    ).toEqual([[`${NAMES[kind]} · Free registration: 3 registrants`, 600]]);
    expect((await nextBill(world)).groups).toEqual([]);
  });
});

describe.each(REGISTRATIONS)('a %s with a price', (kind) => {
  test('bills nothing, for a registration, a paid one, or a promotion', async () => {
    const world = await registrationWorld({ kind });
    const entry = await waiting(world);
    await world.promote(entry);
    await pay(world, await world.register(world.guardian, SELF_PARTICIPANT));
    expect(await world.billed()).toEqual(NOTHING);
  });
});

test('fees of a camp, a training program, a season, and a tournament stay apart', async () => {
  const world = await freeWorld();
  const { seasonId, tournamentId } = await world.t.run(async (ctx) => {
    const waitingGroup = {
      ...{ organizationId: world.a, reason: 'free_season' as const, count: 1, amountCents: FLOOR },
      ...{ status: 'pending' as const, updatedAt: NOW },
    };
    await ctx.db.insert('billedFeeGroups', { ...waitingGroup, seasonId: world.season });
    await ctx.db.insert('billedFeeGroups', { ...waitingGroup, tournamentId: world.gulf });
    return { seasonId: world.season, tournamentId: world.gulf };
  });

  await world.register(world.guardian, SAM, 'camp');
  await world.register(world.guardian, SAM, 'series');
  await world.register(world.captain, SELF_PARTICIPANT, 'camp');

  const { groups } = await world.billed();
  expect(
    groups.map(({ seasonId, tournamentId, campId, trainingId, count }) => ({
      parent: seasonId ?? tournamentId ?? campId ?? trainingId,
      count,
    })),
  ).toEqual([
    { parent: seasonId, count: 1 },
    { parent: tournamentId, count: 1 },
    { parent: world.campId, count: 2 },
    { parent: world.trainingId, count: 1 },
  ]);
});

test('another camp, and another organization’s, has a group and a next bill of its own', async () => {
  const world = await freeWorld();
  await world.register();
  const [ownCamp, foreignCamp] = await world.t.run(async (ctx) => {
    const camp = (await ctx.db.get('camps', world.campId))!;
    const session = (await ctx.db.get('campSessions', world.sessionId))!;
    const program = (await ctx.db.get('programs', camp.programId))!;
    const copyOf = async (organizationId: typeof world.a, name: string) => {
      const programId = await ctx.db.insert('programs', {
        ...fieldsOf(program),
        ...{ organizationId, name, sortName: name.toLowerCase(), slug: name.toLowerCase() },
      });
      const campId = await ctx.db.insert('camps', {
        ...fieldsOf(camp),
        ...{ organizationId, programId },
      });
      const sessionId = await ctx.db.insert('campSessions', {
        ...fieldsOf(session),
        ...{ organizationId, campId, registeredCount: 0 },
      });
      return { campId, sessionId };
    };
    return [await copyOf(world.a, 'Autumn'), await copyOf(world.b, 'Elsewhere')];
  });
  for (const { sessionId } of [ownCamp, foreignCamp]) {
    await world.as(world.captain).mutation(api.campRegistrations.register, {
      ...{ sessionId, participant: SELF_PARTICIPANT, ageConfirmed: true },
    });
  }

  const { groups } = await world.billed();
  expect(
    groups.map(({ organizationId, campId, count }) => [organizationId, campId, count]),
  ).toEqual([
    [world.a, world.campId, 1],
    [world.a, ownCamp.campId, 1],
    [world.b, foreignCamp.campId, 1],
  ]);
  const namesFor = async (who: typeof world.admin, organizationId: typeof world.a) =>
    (await world.as(who).query(api.billing.nextBill, { organizationId })).groups.map(
      ({ programName }) => programName,
    );
  expect(await namesFor(world.admin, world.a)).toEqual(['Autumn', NAMES.camp]);
  expect(await namesFor(world.foreignAdmin, world.b)).toEqual(['Elsewhere']);
  expect(
    await refusal(
      world.as(world.foreignAdmin).query(api.billing.nextBill, { organizationId: world.a }),
    ),
  ).toMatchObject({ code: FORBIDDEN_CODE });
});

describe('a series in place of single classes', () => {
  test.each([1, 3])(
    'bills nothing more after %i free classes, whose fees stay',
    async (classCount) => {
      const world = await clinic();
      for (let index = 0; index < classCount; index++) await registerClass(world, index);
      const billed = await world.billed();
      expect(totals(billed)).toEqual(pendingTotals(classCount));

      await world.register();

      expect(await world.billed()).toEqual(billed);
      expect(await world.registrations()).toHaveLength(1);
      expect(await seriesRow(world)).toMatchObject({ floorCovered: true });
    },
  );

  test('bills nothing more for someone promoted from the waitlist after a free class', async () => {
    const world = await clinic();
    await registerClass(world);
    const entry = await waiting(world, fillLastClass(world));
    const billed = await world.billed();
    await world.promote(entry);
    expect(await world.billed()).toEqual(billed);
  });

  test('bills another child of the same guardian, who took no class', async () => {
    const world = await clinic();
    await registerClass(world);
    await world.register(world.guardian, LEO);
    expect(totals(await world.billed())).toEqual(pendingTotals(2));
    expect(await seriesRow(world)).not.toHaveProperty('floorCovered');
  });

  test.each([
    { fees: 'taken out of the price', feeShownToPayer: false, amount: 250, item: {} },
    {
      ...{ fees: 'added to the price', feeShownToPayer: true, amount: 263 },
      item: { platformFeeCents: 13 },
    },
  ])(
    'at 250 cents with fees $fees carries the percentage alone after a free class, as the page says',
    async ({ feeShownToPayer, amount, item }) => {
      const world = await clinic({ seriesPriceCents: 250, feeShownToPayer });
      await registerClass(world);
      const billed = await world.billed();
      const payment = { priceCents: 250, amountCents: amount, ...item };
      expect(await world.registerPage()).toMatchObject({
        credits: [{ participant: storedParticipant(SAM), creditCents: 0, payment }],
      });

      const series = await world.register();
      expect(await world.homePayment()).toMatchObject({ state: 'due', ...payment });
      expect(await world.homePayment()).not.toHaveProperty('creditCents');
      await world.start(series);

      expect(await world.onlyPayment()).toMatchObject({ amount, count: 0, owed: 13, carried: 13 });
      expect(await seriesRow(world)).toMatchObject({ floorCovered: true });
      expect(await world.billed()).toEqual(billed);
    },
  );

  test('at $2.50 carries the whole floor after a priced class that was never paid', async () => {
    const world = await clinic({ seriesPriceCents: 250, classPriceCents: 2_000 });
    await registerClass(world);
    const series = await world.register();
    await world.start(series);
    expect(await world.onlyPayment()).toMatchObject({ count: 1, owed: FLOOR });
    expect(await seriesRow(world)).not.toHaveProperty('floorCovered');
    expect(await world.billed()).toEqual(NOTHING);
  });

  test('with no price bills the floor after a priced class that was never paid', async () => {
    const world = await clinic({ classPriceCents: 2_000 });
    await registerClass(world);
    const series = await world.register();
    const { fees, groups } = await world.billed();
    expect(totals({ fees, groups })).toEqual(pendingTotals(1));
    expect(fees[0]).toMatchObject(refOf(series));
  });

  test.each([
    { payment: 'paid', change: () => null },
    { payment: 'refunded', change: (paid: Doc<'payments'>) => refundEvent(paid, {}) },
    {
      payment: 'lost to a dispute',
      change: (paid: Doc<'payments'>) => disputeEvent(paid, 'closed', { status: 'lost' }),
    },
  ])(
    'with no price bills nothing after a class whose payment was $payment, and stores that the floor is covered',
    async ({ change }) => {
      const world = await clinic({ classPriceCents: 2_000 });
      const paid = await pay(world, await registerClass(world));
      const event = change(paid);
      if (event) await deliver(world, event);

      await world.t.run(async (ctx) => {
        const replaced = await ctx.db.query('trainingRegistrations').collect();
        const training = (await ctx.db.get('trainings', world.trainingId))!;
        const classes = await ctx.db.query('trainingClasses').collect();
        await insertTrainingSeriesRegistration(
          ctx,
          training,
          classes,
          {
            userId: world.guardian.userId,
            participant: await participantNamed(ctx, world.guardian.userId, SAM),
          },
          replaced,
        );
      });

      expect(await world.billed()).toEqual(NOTHING);
      expect(await seriesRow(world)).toMatchObject({ floorCovered: true });
    },
  );

  test('one free class and one of another child cover only the one who moves', async () => {
    const world = await clinic();
    await registerClass(world, 0, SAM);
    await registerClass(world, 0, LEO);
    const billed = await world.billed();
    await world.register(world.guardian, LEO);
    expect(await world.billed()).toEqual(billed);
    expect(await seriesRow(world)).toMatchObject({
      participant: storedParticipant(LEO),
      floorCovered: true,
    });
  });

  test('someone in the series takes no class after it, so nothing more is billed', async () => {
    const world = await clinic();
    await world.register();
    const billed = await world.billed();
    expect(await refusal(registerClass(world))).toMatchObject({ code: 'alreadyRegistered' });
    expect(await world.billed()).toEqual(billed);
  });
});

async function expectPaused(world: RegistrationWorld, press: () => Promise<unknown>) {
  const before = await written(world);
  expect(await refusal(press())).toEqual(PAUSED);
  expect(await written(world)).toEqual(before);
}

describe.each(REGISTRATIONS)('with a past-due bill, a free %s', (kind) => {
  test('refuses a registration with nothing written, until the bill is paid', async () => {
    const world = await freeWorld({ kind });
    const platformBillId = await addPlatformBill(world);

    await expectPaused(world, () => world.register());

    expect(await sendBillEvent(world, platformBillId, 'paid')).toBe('applied');
    await world.register();
    expect(totals(await world.billed())).toEqual(pendingTotals(1));
  });

  test('refuses a promotion, and the entry keeps its position, until the bill is paid', async () => {
    const world = await freeWorld({ kind });
    const entry = await waiting(world);
    const platformBillId = await addPlatformBill(world);

    await expectPaused(world, () => world.promote(entry));

    expect(await sendBillEvent(world, platformBillId, 'paid')).toBe('applied');
    await world.promote(entry);
    expect(totals(await world.billed())).toEqual(pendingTotals(2));
  });

  test('takes a waitlist entry', async () => {
    const world = await freeWorld({ kind });
    await world.setPlaces(1);
    await world.register(world.captain, SELF_PARTICIPANT);
    await addPlatformBill(world);
    await world.wait(world.guardian, SAM);
    expect(totals(await world.billed())).toEqual(pendingTotals(1));
  });

  test('refuses a full one as full, and someone registered as registered', async () => {
    const world = await freeWorld({ kind });
    await world.register();
    await addPlatformBill(world);
    expect(await refusal(world.register())).toMatchObject({ code: 'alreadyRegistered' });
    await world.setPlaces(1);
    expect(await refusal(world.register(world.captain, SELF_PARTICIPANT))).toMatchObject({
      code: kind === 'camp' ? 'sessionFull' : 'classFull',
    });
  });

  test('refuses a caller with no access as before', async () => {
    const world = await freeWorld({ kind });
    const entry = await waiting(world);
    await addPlatformBill(world);
    const { t, as, guardian } = world;
    const callers = [
      ['a signed-out caller', t, 'Sign in required'],
      ['the registrant', as(guardian), 'Not allowed'],
      ['an admin of another organization', as(world.foreignAdmin), 'Not allowed'],
    ] as const;
    for (const [who, caller, message] of callers) {
      const promoted =
        'campWaitlistEntryId' in entry
          ? caller.mutation(api.campWaitlist.promote, entry)
          : caller.mutation(api.trainingWaitlist.promote, entry);
      await expect(promoted, who).rejects.toThrow(message);
    }
    const request = { participant: SELF_PARTICIPANT, ageConfirmed: true };
    await expect(
      kind === 'camp'
        ? t.mutation(api.campRegistrations.register, { sessionId: world.sessionId, ...request })
        : t.mutation(api.trainingRegistrations.register, {
            trainingId: world.trainingId,
            ...request,
          }),
    ).rejects.toThrow('Sign in required');
  });

  test('of another organization goes on', async () => {
    const world = await freeWorld({ kind });
    await addPlatformBill(world, { organizationId: world.b });
    await world.register();
    expect(totals(await world.billed())).toEqual(pendingTotals(1));
  });
});

describe('with a past-due bill', () => {
  test.each(REGISTRATIONS)('a %s with a price goes on, to its Checkout', async (kind) => {
    const world = await registrationWorld({ kind });
    const entry = await waiting(world);
    await addPlatformBill(world);
    await world.promote(entry);
    expect(await pay(world, await world.register(world.guardian, LEO))).toMatchObject({
      status: 'paid',
    });
  });

  test('a series whose floor is covered goes on, by registration and by promotion', async () => {
    const world = await clinic();
    await registerClass(world, 0, SAM);
    await registerClass(world, 0, LEO);
    const entry = await waiting(world, fillLastClass(world));
    const billed = await world.billed();
    await addPlatformBill(world);

    await world.promote(entry);
    await world.register(world.guardian, LEO);

    expect(await world.billed()).toEqual(billed);
  });

  test('a series after a priced class that was never paid is refused', async () => {
    const world = await clinic({ classPriceCents: 2_000 });
    await registerClass(world);
    await addPlatformBill(world);
    await expectPaused(world, () => world.register());
  });

  test('the public pages say nothing of the bill', async () => {
    const world = await freeWorld();
    await addPlatformBill(world);
    const { as, guardian, sessionId } = world;
    const camp = await as(guardian).query(api.campRegistrations.getForRegistration, {
      ...CAMP_SLUGS,
      sessionId,
    });
    const training = await as(guardian).query(
      api.trainingRegistrations.getForRegistration,
      TRAINING_SLUGS,
    );
    expect(JSON.stringify([camp, training])).not.toMatch(/bill|due/i);
  });
});

/** A small seeded generator, so a failing sequence runs again the same way. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
}

describe('any order of registrations and payments', () => {
  const SEEDS = Array.from({ length: 12 }, (_, seed) => seed + 1);

  test.each(SEEDS)('collects each place’s floor once (sequence %i)', async (seed) => {
    const pick = randomFrom(seed);
    const seriesPriceCents = pick(2) * 1_000;
    const classPriceCents = pick(2) * 1_000;
    const world = await clinic({ seriesPriceCents, classPriceCents });
    const people = [world.guardian, world.captain, world.player];
    const participants = [SELF_PARTICIPANT, SAM, LEO];
    /** What each registration was, by id, since a series deletes the classes it replaces. */
    const made = new Map<string, { kind: string; who: string; isPaid: boolean }>();
    const mayFail = (call: Promise<unknown>) => call.catch(() => undefined);

    for (let step = 0; step < 25; step++) {
      vi.advanceTimersByTime(1_000);
      const who = people[pick(people.length)];
      const participant = participants[pick(participants.length)];
      const kind = pick(3) === 0 ? 'series' : 'class';
      await mayFail(
        world
          .register(who, participant, kind, world.classIds[pick(3)])
          .then(async (registration) => {
            const id = registrationIdOf(registration);
            made.set(id, {
              kind,
              who: `${who.name} ${JSON.stringify(participant)}`,
              isPaid: false,
            });
            if ((kind === 'series' ? seriesPriceCents : classPriceCents) === 0 || pick(2) === 0)
              return;
            if (pick(2) === 0) {
              await world.as(world.admin).mutation(api.payments.markOffline, refOf(registration));
            } else {
              await world.start(registration, who);
              await deliver(world, checkoutEvent((await world.payments()).at(-1)!, 'completed'));
            }
            made.get(id)!.isPaid = true;
          }),
      );
    }

    expect(made.size).toBeGreaterThan(5);
    const { fees, groups } = await world.billed();
    const paid = [
      ...(await world.payments()).filter(({ status }) => status === 'paid'),
      ...(await world.t.run((ctx) => ctx.db.query('offlinePayments').collect())),
    ];
    const free = fees.filter(({ reason }) => reason === 'free_season');
    const collected = [
      ...free.map(({ trainingRegistrationId }) => trainingRegistrationId!),
      ...paid.flatMap(({ count, trainingRegistrationId }) =>
        count === 1 ? [trainingRegistrationId!] : [],
      ),
    ];
    expect(new Set(collected).size).toBe(collected.length);
    expect(
      groups.map(({ reason, count, amountCents }) => [reason, count, amountCents]).sort(),
    ).toEqual(
      (['free_season', 'offline'] as const).flatMap((reason) => {
        const inGroup = fees.filter((fee) => fee.reason === reason);
        const amountCents = inGroup.reduce((sum, fee) => sum + fee.amountCents, 0);
        return inGroup.length === 0 ? [] : [[reason, inGroup.length, amountCents]];
      }),
    );
    for (const [id, { kind, who, isPaid }] of made) {
      const isFree = (kind === 'series' ? seriesPriceCents : classPriceCents) === 0;
      const classesOf = [...made].filter((row) => row[1].kind === 'class' && row[1].who === who);
      const isCovered =
        kind === 'series' &&
        classesOf.some(([classId]) => collected.some((row) => row === classId));
      expect(collected.some((row) => row === id)).toBe((isFree || isPaid) && !isCovered);
    }
  });
});
