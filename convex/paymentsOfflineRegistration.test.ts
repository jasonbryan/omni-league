/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { SELF_PARTICIPANT, type ParticipantName } from './lib/individualRegistration';
import { insertCampSession, insertDraftCamp, publishCamp } from './lib/tenantWrites';
import { feesOf } from './lib/priceWrites';
import { deleteUserRecord } from './lib/users';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import {
  addPlatformBill,
  checkoutEvent,
  deliver,
  NOW,
  refusal,
  removeAccount,
  sendBillEvent,
  stubPaymentEnv,
} from './paymentWorld.setup';
import {
  CAMP_SLUGS,
  LISTED_PRICES,
  REGISTRATIONS,
  registrationIdOf,
  registrationWorld,
  SAM,
  TRAINING_SLUGS,
  type Registration,
  type RegistrationWorld,
  type RegistrationWorldOptions,
} from './registrationWorld.setup';
import type { Person } from './tournamentWorld.setup';
import { asked, storedParticipant } from './savedMinors.setup';

const FEES = { camp: 750, series: 600, class: 200 } as const;
const UNSETTLED = { session: { payment_status: 'unpaid' } };
const LEO: ParticipantName = { kind: 'minor', minorName: 'Leo R.' };

type Caller = Pick<Person, 'authUserId' | 'name'>;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const refOf = (registration: Registration) =>
  'campRegistrationId' in registration
    ? { campRegistrationId: registration.campRegistrationId }
    : { trainingRegistrationId: registration.trainingRegistrationId };

const mark = (world: RegistrationWorld, registration: Registration, who: Caller = world.admin) =>
  world.as(who).mutation(api.payments.markOffline, refOf(registration));

const quote = (world: RegistrationWorld, registration: Registration, who: Caller = world.admin) =>
  world.as(who).query(api.payments.offlineQuote, refOf(registration));

const marks = (world: RegistrationWorld) =>
  world.t.run((ctx) => ctx.db.query('offlinePayments').collect());

const parentOf = ({ campId, trainingId, kind }: RegistrationWorld) =>
  kind === 'camp' ? { campId } : { trainingId };

const newest = async (world: RegistrationWorld) => (await world.payments()).at(-1)!;

async function pay(world: RegistrationWorld, registration: Registration) {
  await world.start(registration);
  const payment = await newest(world);
  const session = { payment_intent: `pi_${payment._id}` };
  await deliver(world, checkoutEvent(payment, 'completed', { session }));
}

/** What the organizer reads beside each registrant of the session, or of the class at `index`. */
async function listed(world: RegistrationWorld, index = 0) {
  const caller = world.as(world.admin);
  const rows =
    world.kind === 'camp'
      ? await caller.query(api.campRegistrations.listForSession, { sessionId: world.sessionId })
      : await caller.query(api.trainingRegistrations.listForClass, {
          trainingClassId: world.classIds[index],
        });
  return rows.map(({ payment }) => payment);
}

/** Everything a mark, a registration, or a Checkout writes. */
const stored = ({ t }: RegistrationWorld) =>
  t.run(async (ctx) => ({
    marks: await ctx.db.query('offlinePayments').collect(),
    payments: await ctx.db.query('payments').collect(),
    fees: await ctx.db.query('billedFees').collect(),
    groups: await ctx.db.query('billedFeeGroups').collect(),
    assessments: await ctx.db.query('feeAssessments').collect(),
    campRegistrations: await ctx.db.query('campRegistrations').collect(),
    trainingRegistrations: await ctx.db.query('trainingRegistrations').collect(),
  }));

/** Lets one manager of the organization run the camp and the training program, and nothing else. */
async function organizerOfPrograms(world: RegistrationWorld): Promise<Person> {
  await world.t.run(async (ctx) => {
    const camp = (await ctx.db.get('camps', world.campId))!;
    const training = (await ctx.db.get('trainings', world.trainingId))!;
    const membership = (await ctx.db.query('memberships').collect()).find(
      ({ userId }) => userId === world.otherOrganizer.userId,
    )!;
    await ctx.db.patch('memberships', membership._id, {
      programIds: [camp.programId, training.programId],
    });
  });
  return world.otherOrganizer;
}

/** A training program whose series and class have these prices, `0` for none. */
async function clinic({
  seriesPriceCents = LISTED_PRICES.series,
  classPriceCents = LISTED_PRICES.class,
  ...options
}: RegistrationWorldOptions & { seriesPriceCents?: number; classPriceCents?: number } = {}) {
  const world = await registrationWorld({ kind: 'series', ...options });
  await world.t.run((ctx) =>
    ctx.db.patch('trainings', world.trainingId, {
      seriesPriceCents: seriesPriceCents || undefined,
      classPriceCents: classPriceCents || undefined,
    }),
  );
  return world;
}

const registerClass = (world: RegistrationWorld, index = 0, participant = SAM) =>
  world.register(world.guardian, participant, 'class', world.classIds[index]);

const seriesRow = async (world: RegistrationWorld): Promise<Doc<'trainingRegistrations'>> =>
  (await stored(world)).trainingRegistrations.find(({ classId }) => classId === undefined)!;

describe.each(REGISTRATIONS)('a %s registration marked paid offline', (kind) => {
  test('bills the fee of its price once, and reads paid offline to the organizers and on Home', async () => {
    const world = await registrationWorld({ kind });
    const registration = await world.register();
    const organizer = await organizerOfPrograms(world);
    expect(await listed(world)).toEqual([{ state: 'due' }]);

    expect(await mark(world, registration, organizer)).toEqual({ feeCents: FEES[kind] });

    const { fees, groups } = await world.billed();
    const [marked, ...others] = await marks(world);
    expect(others).toEqual([]);
    expect(marked).toEqual({
      _id: marked._id,
      _creationTime: marked._creationTime,
      organizationId: world.a,
      ...parentOf(world),
      ...refOf(registration),
      kind: 'registration',
      base: LISTED_PRICES[kind],
      bps: 500,
      floorCents: 200,
      count: 1,
      percentPart: LISTED_PRICES[kind] / 20,
      floorPart: 200,
      owed: FEES[kind],
      entriesBilled: 0,
      slotsBilled: 0,
      billedFeeId: fees[0]._id,
      markedByUserId: organizer.userId,
      markedAt: expect.any(Number) as number,
    });
    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({
      ...parentOf(world),
      organizationId: world.a,
      reason: 'offline',
      offlinePaymentId: marked._id,
      amountCents: FEES[kind],
      ...{ base: LISTED_PRICES[kind], bps: 500, floorCents: 200, count: 1 },
    });
    expect(groups).toMatchObject([
      {
        ...parentOf(world),
        ...{ reason: 'offline', count: 1, amountCents: FEES[kind], status: 'pending' },
      },
    ]);
    expect((await stored(world)).assessments).toEqual([]);
    expect(await world.calls()).toEqual([]);

    expect(await listed(world)).toEqual([{ state: 'paid', paidOffline: true }]);
    expect(await world.homePayment()).toEqual({
      registrationId: registrationIdOf(registration),
      state: 'paid',
      paidOffline: true,
      paymentId: null,
      priceCents: LISTED_PRICES[kind],
      amountCents: LISTED_PRICES[kind],
      availability: 'available',
    });
    expect(await refusal(world.start(registration))).toEqual({ code: 'already_paid' });
  });

  test('is quoted with the name, the price, and the fee before it is made', async () => {
    const world = await registrationWorld({ kind });
    const organizer = await organizerOfPrograms(world);
    const sam = await world.register();
    const answer = { priceCents: LISTED_PRICES[kind], feeCents: FEES[kind], refusal: null };
    expect(await quote(world, sam)).toEqual({
      name: 'Sam R.',
      ...answer,
      viewer: { viewsPayments: true, mayConnect: false, mayPay: false },
    });
    const adult = await world.register(world.captain, SELF_PARTICIPANT);
    expect(await quote(world, adult, organizer)).toEqual({
      name: 'Name captain',
      ...answer,
      viewer: { viewsPayments: false, mayConnect: false, mayPay: false },
    });
  });

  test.each([
    { priceCents: LISTED_PRICES[kind], feeShownToPayer: false, bps: 500, floorCents: 200 },
    { priceCents: LISTED_PRICES[kind], feeShownToPayer: true, bps: 500, floorCents: 200 },
    { priceCents: 251, feeShownToPayer: false, bps: 500, floorCents: 200 },
    { priceCents: 1_010, feeShownToPayer: true, bps: 500, floorCents: 0 },
    { priceCents: 3_333, feeShownToPayer: false, bps: 0, floorCents: 150 },
    { priceCents: 3_333, feeShownToPayer: false, bps: 0, floorCents: 0 },
  ])(
    'owes what a Checkout of the same registration owes (%o)',
    async ({ priceCents, feeShownToPayer, bps, floorCents }) => {
      const open = async () => {
        const world = await registrationWorld({ kind });
        await world.t.run(async (ctx) => {
          const fees = feesOf({ bps, floorCents, shownToPayer: feeShownToPayer });
          await ctx.db.patch('camps', world.campId, fees);
          await ctx.db.patch('campSessions', world.sessionId, { priceCents });
          await ctx.db.patch('trainings', world.trainingId, {
            ...fees,
            ...(kind === 'class'
              ? { classPriceCents: priceCents }
              : { seriesPriceCents: priceCents }),
          });
        });
        return { world, registration: await world.register() };
      };
      const online = await open();
      await online.world.start(online.registration);
      const { base, count, percentPart, floorPart, owed } = await online.world.onlyPayment();
      const { world, registration } = await open();

      expect((await quote(world, registration)).feeCents).toBe(owed);
      expect(await mark(world, registration)).toEqual({ feeCents: owed });

      expect(await marks(world)).toMatchObject([{ base, count, percentPart, floorPart, owed }]);
      const { fees } = await world.billed();
      expect(fees.map(({ amountCents }) => amountCents)).toEqual(owed === 0 ? [] : [owed]);
      expect(await listed(world)).toEqual([{ state: 'paid', paidOffline: true }]);
    },
  );

  test('keeps the mark and its fee when the registrant and the organizer delete their accounts', async () => {
    const world = await registrationWorld({ kind });
    const organizer = await organizerOfPrograms(world);
    await mark(world, await world.register(), organizer);
    const { marks: marked, fees, groups } = await stored(world);

    await world.t.run((ctx) => deleteUserRecord(ctx, world.guardian.authUserId));
    await world.t.run((ctx) => deleteUserRecord(ctx, organizer.authUserId));

    expect(await world.registrations()).toEqual([]);
    expect(await stored(world)).toMatchObject({ marks: marked, fees, groups });
  });

  test('goes on the next platform bill under the name of the program', async () => {
    const world = await registrationWorld({ kind });
    await mark(world, await world.register());
    await mark(world, await world.register(world.captain, SELF_PARTICIPANT));
    const { groups } = await world
      .as(world.admin)
      .query(api.billing.nextBill, { organizationId: world.a });
    const programName = kind === 'camp' ? 'Gulf Skills Camp' : 'Serving Clinic';
    expect(groups).toMatchObject([
      { programName, reason: 'offline', count: 2, amountCents: 2 * FEES[kind] },
    ]);
  });

  test('leaves another person’s registration due, and tells nobody else of the mark', async () => {
    const world = await registrationWorld({ kind });
    const sam = await world.register();
    await world.register(world.guardian, LEO);
    await world.register(world.captain, SELF_PARTICIPANT);
    await mark(world, sam);

    const states = (await listed(world)).map((payment) => payment?.state).sort();
    expect(states).toEqual(['due', 'due', 'paid']);
    expect(await world.homePayment(world.captain)).toMatchObject({ state: 'due' });
    expect(JSON.stringify(await world.homeRows(world.captain))).not.toMatch(/offline/i);
  });
});

describe.each(REGISTRATIONS)(
  'marking a %s registration is refused, and writes nothing,',
  (kind) => {
    async function expectRefused(
      world: RegistrationWorld,
      registration: Registration,
      code: string,
      priceCents: number | null = LISTED_PRICES[kind],
    ) {
      const before = await stored(world);
      expect(await quote(world, registration)).toMatchObject({
        priceCents,
        feeCents: null,
        refusal: { code },
      });
      expect(await refusal(mark(world, registration))).toEqual({ code });
      expect(await stored(world)).toEqual(before);
    }

    test('with no price, whose fee is billed already', async () => {
      const world = await registrationWorld({ kind, priced: false });
      const registration = await world.register();
      expect((await world.billed()).fees).toHaveLength(1);
      await expectRefused(world, registration, 'not_priced', null);
    });

    test('while a Checkout is open or its bank payment is processing, and once it is paid', async () => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      await world.start(registration);
      await expectRefused(world, registration, 'payment_in_progress');
      await deliver(world, checkoutEvent(await newest(world), 'completed', UNSETTLED));
      await expectRefused(world, registration, 'payment_processing');
      await deliver(world, checkoutEvent(await newest(world), 'async_payment_succeeded'));
      await expectRefused(world, registration, 'already_paid');
    });

    test('a second time', async () => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      await mark(world, registration);
      await expectRefused(world, registration, 'already_paid');
    });

    test('while the organization has no Stripe account to bill', async () => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      for (const status of ['creating', 'onboarding'] as const) {
        await world.setAccountStatus(status);
        await expectRefused(world, registration, 'billing_unavailable');
      }
      await removeAccount(world);
      await expectRefused(world, registration, 'billing_unavailable');
    });

    test('while a platform bill is past due, until it is paid', async () => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      const platformBillId = await addPlatformBill(world);
      await expectRefused(world, registration, 'platform_bill_past_due');

      expect(await sendBillEvent(world, platformBillId, 'paid')).toBe('applied');
      expect(await mark(world, registration)).toEqual({ feeCents: FEES[kind] });
    });

    test('in the order the first reason to refuse comes', async () => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      await addPlatformBill(world);
      await expectRefused(world, registration, 'platform_bill_past_due');
      await world.start(registration);
      await world.setAccountStatus('onboarding');
      await expectRefused(world, registration, 'payment_in_progress');
      await deliver(world, checkoutEvent(await newest(world), 'expired'));
      await expectRefused(world, registration, 'billing_unavailable');
    });

    test('but not while Stripe has only paused the account’s card payments', async () => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      await world.setAccountStatus('restricted');
      expect(await mark(world, registration)).toEqual({ feeCents: FEES[kind] });
    });
  },
);

describe.each(REGISTRATIONS)('a mark and a Checkout of the same %s registration', (kind) => {
  test.each([
    ['marks', 'starts'],
    ['starts', 'marks'],
    ['marks', 'marks'],
  ] as const)('at once: of %s and %s, one takes effect', async (...order) => {
    const world = await registrationWorld({ kind });
    const registration = await world.register();
    const steps = {
      marks: () => mark(world, registration),
      starts: () => world.start(registration),
    };

    const outcomes = await Promise.allSettled(order.map((step) => steps[step]()));

    const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toBeInstanceOf(ConvexError);
    const { marks: written, payments, fees } = await stored(world);
    expect(written.length + payments.length).toBe(1);
    expect(fees).toHaveLength(written.length);
  });

  test.each(['async_payment_failed', 'expired'] as const)(
    'a Checkout that closed as %s can be marked, and its late events change nothing',
    async (closes) => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      await world.start(registration);
      const payment = await newest(world);
      await deliver(world, checkoutEvent(payment, closes));

      expect(await mark(world, registration)).toEqual({ feeCents: FEES[kind] });
      const after = await stored(world);
      await deliver(world, checkoutEvent(payment, 'completed'));
      await deliver(world, checkoutEvent(payment, 'expired'));

      expect(await stored(world)).toEqual(after);
      expect(await listed(world)).toEqual([{ state: 'paid', paidOffline: true }]);
    },
  );
});

describe.each(REGISTRATIONS)('who may mark a %s registration', (kind) => {
  test('admins and the organizers of its program, and nobody else', async () => {
    const world = await registrationWorld({ kind });
    const registration = await world.register();
    const organizer = await organizerOfPrograms(world);
    const before = await stored(world);
    for (const who of [
      world.guardian,
      world.stranger,
      world.assignedOrganizer,
      world.leagueOrganizer,
      world.foreignAdmin,
    ]) {
      expect(await refusal(mark(world, registration, who)), who.name).toEqual({
        code: FORBIDDEN_CODE,
      });
      expect(await refusal(quote(world, registration, who)), who.name).toEqual({
        code: FORBIDDEN_CODE,
      });
    }
    const ref = refOf(registration);
    await expect(world.t.mutation(api.payments.markOffline, ref)).rejects.toThrow(
      'Sign in required',
    );
    await expect(world.t.query(api.payments.offlineQuote, ref)).rejects.toThrow('Sign in required');
    expect(await stored(world)).toEqual(before);

    expect(await mark(world, registration, organizer)).toEqual({ feeCents: FEES[kind] });
  });

  test('an unknown registration looks like someone else’s', async () => {
    const world = await registrationWorld({ kind });
    const registration = await world.register();
    await world.t.run((ctx) => deleteUserRecord(ctx, world.guardian.authUserId));
    expect(await refusal(mark(world, registration))).toEqual({ code: FORBIDDEN_CODE });
    expect(await refusal(quote(world, registration))).toEqual({ code: FORBIDDEN_CODE });
  });
});

test('a mark is for one registration, and for nothing beside it', async () => {
  const world = await registrationWorld();
  const camp = refOf(await world.register());
  const training = refOf(await world.register(world.guardian, SAM, 'series'));
  for (const both of [{ ...camp, ...training }, {}]) {
    await expect(world.as(world.admin).mutation(api.payments.markOffline, both)).rejects.toThrow(
      /one team, one roster entry, one free agent, or one registration/,
    );
    await expect(world.as(world.admin).query(api.payments.offlineQuote, both)).rejects.toThrow(
      /one team, one roster entry, one free agent, or one registration/,
    );
  }
  expect(await marks(world)).toEqual([]);
});

test('the marks of two camps, a training program, and a season are in a group each', async () => {
  const world = await registrationWorld();
  const { groupOfSeason, otherSession } = await world.t.run(async (ctx) => {
    const camp = (await ctx.db.get('camps', world.campId))!;
    const { locationIds } = (await ctx.db.get('programs', camp.programId))!;
    const otherCamp = await insertDraftCamp(ctx, world.a, {
      ...{ name: 'Winter Camp', slug: 'winter-camp', sport: 'beachVolleyball', locationIds },
      ...{ minimumAge: 9, maximumAge: 99 },
    });
    const session = await insertCampSession(ctx, (await ctx.db.get('camps', otherCamp))!, {
      ...{ name: 'Week 1', startDate: '2030-06-10', endDate: '2030-06-14', places: 5 },
      ...{ registrationDeadline: '2030-06-03', priceCents: 10_000 },
    });
    await publishCamp(ctx, (await ctx.db.get('camps', otherCamp))!, feesOf(TEST_FEE_SETTINGS));
    const group = await ctx.db.insert('billedFeeGroups', {
      ...{ organizationId: world.a, seasonId: world.season, reason: 'offline' },
      ...{ count: 1, amountCents: 2_000, status: 'pending', updatedAt: NOW },
    });
    return { groupOfSeason: (await ctx.db.get('billedFeeGroups', group))!, otherSession: session };
  });
  await mark(world, await world.register());
  const { registrationId } = await world
    .as(world.guardian)
    .mutation(api.campRegistrations.register, {
      ...{
        sessionId: otherSession,
        participant: await asked(world.as(world.guardian), SAM),
        ageConfirmed: true,
      },
    });
  await mark(world, { kind: 'registration', campRegistrationId: registrationId });
  await mark(world, await world.register(world.guardian, SAM, 'series'));

  const { groups } = await world.billed();
  expect(groups[0]).toEqual(groupOfSeason);
  expect(groups.map(({ count, amountCents }) => [count, amountCents])).toEqual([
    [1, 2_000],
    [1, 750],
    [1, 500],
    [1, 600],
  ]);
});

describe('after a mark, the registrant’s other pages', () => {
  test('no longer say that a camp payment is due', async () => {
    const world = await registrationWorld();
    const registration = await world.register();
    const due = () =>
      world.as(world.guardian).query(api.campRegistrations.listPaymentDueForCamp, CAMP_SLUGS);
    expect(await due()).toEqual([world.sessionId]);
    await mark(world, registration);
    expect(await due()).toEqual([]);
  });

  test.each(['series', 'class'] as const)(
    'no longer say that a training %s payment is due',
    async (kind) => {
      const world = await registrationWorld({ kind });
      const registration = await world.register();
      const mine = async () =>
        JSON.stringify(
          await world
            .as(world.guardian)
            .query(api.trainingRegistrations.listMineForTraining, TRAINING_SLUGS),
        );
      expect(await mine()).toContain('paymentDue');
      await mark(world, registration);
      expect(await mine()).not.toContain('paymentDue');
    },
  );
});

describe('a class marked paid offline', () => {
  test('comes off the series price with its floor, and the series is then marked for what is left', async () => {
    const world = await clinic();
    await mark(world, await registerClass(world));
    const { fees: classFees } = await world.billed();
    const charge = { priceCents: 12_000, amountCents: 10_000 };
    expect(await world.registerPage()).toMatchObject({
      credits: [{ participant: storedParticipant(SAM), creditCents: 2_000, payment: charge }],
    });

    const series = await world.register();

    const row = await seriesRow(world);
    expect(row).toMatchObject({ creditCents: 2_000, floorCovered: true });
    expect(await marks(world)).toMatchObject([{ creditedToRegistrationId: row._id }]);
    expect((await world.billed()).fees).toEqual(classFees);
    expect(await world.homePayment()).toMatchObject({
      state: 'due',
      creditCents: 2_000,
      ...charge,
    });
    expect(await quote(world, series)).toMatchObject({ priceCents: 10_000, feeCents: 500 });

    expect(await mark(world, series)).toEqual({ feeCents: 500 });

    expect((await marks(world)).at(-1)).toMatchObject({ base: 10_000, count: 0, owed: 500 });
    expect(await world.homePayment()).toMatchObject({
      ...{ state: 'paid', paidOffline: true, creditCents: 2_000 },
      ...charge,
    });
    for (const index of [0, 1, 2]) {
      expect(await listed(world, index)).toEqual([{ state: 'paid', paidOffline: true }]);
    }
    const { fees, groups } = await world.billed();
    expect(fees.map(({ amountCents }) => amountCents)).toEqual([200, 500]);
    expect(groups).toMatchObject([{ count: 2, amountCents: 700 }]);
  });

  test('comes off what a Checkout of the series charges', async () => {
    const world = await clinic();
    await mark(world, await registerClass(world));
    await world.start(await world.register());
    expect(await world.onlyPayment()).toMatchObject({ amount: 10_000, count: 0, owed: 500 });
  });

  test('adds to a class paid online, and to no other person’s series', async () => {
    const world = await clinic();
    await mark(world, await registerClass(world, 0));
    await pay(world, await registerClass(world, 1));
    await mark(world, await registerClass(world, 0, LEO));

    await world.register();

    const { _id, creditCents } = await seriesRow(world);
    expect(creditCents).toBe(4_000);
    expect(await world.onlyPayment()).toMatchObject({ creditedToRegistrationId: _id });
    const [sams, leos] = await marks(world);
    expect(sams.creditedToRegistrationId).toBe(_id);
    expect(leos).not.toHaveProperty('creditedToRegistrationId');
  });

  test('that covers the series leaves nothing to mark', async () => {
    const world = await clinic({ classPriceCents: 12_000 });
    await mark(world, await registerClass(world));
    const series = await world.register();
    const before = await stored(world);

    expect((await quote(world, series)).refusal).toEqual({ code: 'already_paid' });
    expect(await refusal(mark(world, series))).toEqual({ code: 'already_paid' });

    expect(await stored(world)).toEqual(before);
    expect(await listed(world)).toEqual([{ state: 'paid' }]);
    expect(await world.homePayment()).toMatchObject({ state: 'paid', amountCents: 0 });
  });

  /** The guardian's child waits for the series, and every class then has room. */
  async function waitingAfterMark(world: RegistrationWorld) {
    await mark(world, await registerClass(world));
    await world.setPlaces(1);
    await world.register(world.captain, SELF_PARTICIPANT, 'class', world.classIds[1]);
    const entry = await world.wait(world.guardian, SAM);
    await world.setPlaces(3);
    return entry;
  }

  test.each(['registers for', 'is promoted to'] as const)(
    'adds nothing to the bill when its participant %s a series with no price, also with a past-due bill',
    async (how) => {
      const world = await clinic({ seriesPriceCents: 0 });
      const entry = how === 'is promoted to' ? await waitingAfterMark(world) : null;
      if (entry === null) await mark(world, await registerClass(world));
      const billed = await world.billed();
      await addPlatformBill(world);

      await (entry === null ? world.register() : world.promote(entry));

      expect(await world.billed()).toEqual(billed);
      const series = await seriesRow(world);
      expect(series).toMatchObject({ floorCovered: true });
      expect(series).not.toHaveProperty('creditCents');
      expect((await marks(world))[0].creditedToRegistrationId).toBe(series._id);
    },
  );

  test('leaves the series less the class due for someone promoted', async () => {
    const world = await clinic();
    const { registrationId } = await world.promote(await waitingAfterMark(world));
    expect(await seriesRow(world)).toMatchObject({ _id: registrationId, creditCents: 2_000 });
    expect(await world.homePayment()).toMatchObject({ state: 'due', amountCents: 10_000 });
  });

  test('is gone with the move, so its own id marks and pays nothing more', async () => {
    const world = await clinic();
    const single = await registerClass(world);
    await world.register();
    expect(await refusal(mark(world, single))).toEqual({ code: FORBIDDEN_CODE });
    expect(await marks(world)).toEqual([]);
  });
});

test('a mark of a class and its move to the series at once bill and credit it alike', async () => {
  for (const order of ['mark first', 'move first'] as const) {
    const world = await clinic();
    const single = await registerClass(world);
    const steps = [() => mark(world, single), () => world.register()];
    if (order === 'move first') steps.reverse();
    await Promise.allSettled(steps.map((step) => step()));

    const { creditCents = 0 } = await seriesRow(world);
    const written = await marks(world);
    expect(creditCents, order).toBe(written.reduce((sum, { base }) => sum + base, 0));
    expect((await world.billed()).fees, order).toHaveLength(written.length);
  }
});

test('a guardian’s children in one class are marked one by one', async () => {
  const world = await clinic({ kind: 'class' });
  const [sam, leo] = [await registerClass(world, 0, SAM), await registerClass(world, 0, LEO)];
  await mark(world, sam);
  expect(await listed(world)).toEqual([{ state: 'due' }, { state: 'paid', paidOffline: true }]);
  await mark(world, leo);
  const { trainingRegistrations, marks: written } = await stored(world);
  expect(written.map(({ trainingRegistrationId }) => trainingRegistrationId)).toEqual(
    trainingRegistrations.map(({ _id }) => _id),
  );
});
