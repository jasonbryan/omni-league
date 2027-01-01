/// <reference types="vite/client" />
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { SELF_PARTICIPANT, type ParticipantName } from './lib/individualRegistration';
import { feesOf } from './lib/priceWrites';
import {
  insertCampSession,
  insertDraftCamp,
  insertDraftTraining,
  insertTrainingClasses,
  publishCamp,
  publishTraining,
} from './lib/tenantWrites';
import {
  connectAccounts,
  freeAgentOf,
  paymentRecords,
  PARENTS,
  paymentWorld,
  startFreeAgent,
} from './paymentWorld.setup';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import { asked } from './savedMinors.setup';
import { tournamentWorld, type Person } from './tournamentWorld.setup';

/** What one registration pays for. */
export const REGISTRATIONS = ['camp', 'series', 'class'] as const;
export type RegistrationKind = (typeof REGISTRATIONS)[number];

export const LISTED_PRICES = { camp: 15_000, series: 12_000, class: 2_000 } as const;

/** As Checkout names each one. */
export const ITEMS = {
  camp: 'Gulf Skills Camp: Week 1',
  series: 'Serving Clinic: series',
  class: 'Serving Clinic: class on Tue, Jun 4, 2030',
} as const;

export const CAMP_SLUGS = { orgSlug: 'org-a', campSlug: 'gulf-skills-camp' };
export const TRAINING_SLUGS = { orgSlug: 'org-a', trainingSlug: 'serving-clinic' };
export const SAM: ParticipantName = { kind: 'minor', minorName: 'Sam R.' };

type Caller = Pick<Person, 'authUserId' | 'name'>;

export interface RegistrationWorldOptions {
  /** What `register` and `start` are about. */
  kind?: RegistrationKind;
  /** `false` for a free camp and training program. */
  priced?: boolean;
  feeShownToPayer?: boolean;
  places?: number;
}

/** A camp session and a training program of organization A, whose Stripe account is active, that nobody has registered for. */
export async function registrationWorld({
  kind = 'camp',
  priced = true,
  feeShownToPayer = false,
  places = 12,
}: RegistrationWorldOptions = {}) {
  const world = await tournamentWorld();
  const { t, as, guardian } = world;
  const ids = await t.run(async (ctx) => {
    await connectAccounts(ctx, world);
    return insertPrograms(ctx, world.a, { priced, feeShownToPayer, places });
  });
  const { sessionId, trainingId, classIds } = ids;

  const register = async (
    who: Caller = guardian,
    participant: ParticipantName = SAM,
    of: RegistrationKind = kind,
    classId = classIds[0],
  ): Promise<Registration> => {
    const request = { participant: await asked(as(who), participant), ageConfirmed: true };
    if (of === 'camp') {
      const { registrationId } = await as(who).mutation(api.campRegistrations.register, {
        sessionId,
        ...request,
      });
      return { kind: 'registration', campRegistrationId: registrationId };
    }
    const { registrationId } = await as(who).mutation(api.trainingRegistrations.register, {
      trainingId,
      ...(of === 'class' && { classId }),
      ...request,
    });
    return { kind: 'registration', trainingRegistrationId: registrationId };
  };
  const start = (registration: Registration, who: Caller = guardian) =>
    as(who).action(api.payments.start, registration);
  const homeRows = async (who: Caller = guardian) => {
    const [camps, trainings] = await Promise.all([
      as(who).query(api.campRegistrations.listMine, {}),
      as(who).query(api.trainingRegistrations.listMine, {}),
    ]);
    return [...camps, ...trainings];
  };
  return {
    ...world,
    ...paymentRecords(world),
    ...ids,
    kind,
    register,
    start,
    homeRows,
    homePayment: async (who?: Caller) => (await homeRows(who))[0]?.payment,
    /** `null` is a signed-out visitor. */
    registerPage: async (who: Caller | null = guardian) => {
      const caller = who ? as(who) : t;
      const page =
        kind === 'camp'
          ? await caller.query(api.campRegistrations.getForRegistration, {
              ...CAMP_SLUGS,
              sessionId,
            })
          : await caller.query(api.trainingRegistrations.getForRegistration, {
              ...TRAINING_SLUGS,
              ...(kind === 'class' && { classId: classIds[0] }),
            });
      return page!;
    },
    registrations: () =>
      t.run(async (ctx) => [
        ...(await ctx.db.query('campRegistrations').collect()),
        ...(await ctx.db.query('trainingRegistrations').collect()),
      ]),
    /** Raises or lowers the places of the session and of every class. */
    setPlaces: (count: number) =>
      t.run(async (ctx) => {
        await ctx.db.patch('campSessions', sessionId, { places: count });
        for (const id of classIds) await ctx.db.patch('trainingClasses', id, { places: count });
      }),
    /** Joins the waitlist of what `kind` is, which must be full. */
    wait: async (who: Caller, participant: ParticipantName = SELF_PARTICIPANT): Promise<Entry> => {
      const request = { participant: await asked(as(who), participant), ageConfirmed: true };
      if (kind === 'camp') {
        const joined = await as(who).mutation(api.campWaitlist.join, { sessionId, ...request });
        return { campWaitlistEntryId: joined.campWaitlistEntryId };
      }
      const joined = await as(who).mutation(api.trainingWaitlist.join, {
        trainingId,
        ...(kind === 'class' && { classId: classIds[0] }),
        ...request,
      });
      return { trainingWaitlistEntryId: joined.trainingWaitlistEntryId };
    },
    promote: (entry: Entry, who: Caller = world.admin) =>
      'campWaitlistEntryId' in entry
        ? as(who).mutation(api.campWaitlist.promote, entry)
        : as(who).mutation(api.trainingWaitlist.promote, entry),
  };
}

export type RegistrationWorld = Awaited<ReturnType<typeof registrationWorld>>;

/** As `payments.start` takes it. */
export type Registration = { kind: 'registration' } & (
  | { campRegistrationId: Id<'campRegistrations'> }
  | { trainingRegistrationId: Id<'trainingRegistrations'> }
);

export const registrationIdOf = (registration: Registration): string =>
  'campRegistrationId' in registration
    ? registration.campRegistrationId
    : registration.trainingRegistrationId;

/** Everything a Checkout is opened for: a team of each parent, with one player and a minimum of four, a free agent, and each registration. */
export const CHECKOUT_SUBJECTS = [...PARENTS, 'free agent', ...REGISTRATIONS] as const;
export type CheckoutSubject = (typeof CHECKOUT_SUBJECTS)[number];

const isRegistration = (subject: CheckoutSubject): subject is RegistrationKind =>
  REGISTRATIONS.some((kind) => kind === subject);

/** One opened Checkout, and the places a paid one carries: a registration and a waiting free agent have none. */
export async function checkoutWorld(subject: CheckoutSubject) {
  if (isRegistration(subject)) {
    const world = await registrationWorld({ kind: subject });
    const registration = await world.register();
    const start = () => world.start(registration);
    await start();
    return { world, start, payment: await world.onlyPayment(), reserved: [], carried: [] };
  }
  if (subject === 'free agent') {
    const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 6_000 });
    const freeAgentId = await freeAgentOf(world, world.player);
    const start = () => startFreeAgent(world, world.player, freeAgentId);
    await start();
    return { world, start, payment: await world.onlyPayment(), reserved: [], carried: [] };
  }
  const world = await paymentWorld({ parent: subject, minimumRosterSize: 4 });
  await world.start();
  return {
    world,
    start: () => world.start(),
    payment: await world.onlyPayment(),
    reserved: ['entry reserved', 'slot reserved', 'slot reserved', 'slot reserved'],
    carried: ['entry carried', 'slot prepaid_slot', 'slot prepaid_slot', 'slot prepaid_slot'],
  };
}

type Entry =
  | { campWaitlistEntryId: Id<'campWaitlistEntries'> }
  | { trainingWaitlistEntryId: Id<'trainingWaitlistEntries'> };

async function insertPrograms(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  { priced, feeShownToPayer, places }: Required<Omit<RegistrationWorldOptions, 'kind'>>,
) {
  const locationIds = [
    (await ctx.db
      .query('locations')
      .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', organizationId))
      .first())!._id,
  ];
  const fees = feesOf({ ...TEST_FEE_SETTINGS, shownToPayer: feeShownToPayer });
  const sport = 'beachVolleyball' as const;

  const campId = await insertDraftCamp(ctx, organizationId, {
    ...{ name: 'Gulf Skills Camp', slug: CAMP_SLUGS.campSlug, sport, locationIds },
    ...{ minimumAge: 9, maximumAge: 99 },
  });
  const sessionId = await insertCampSession(ctx, (await ctx.db.get('camps', campId))!, {
    ...{ name: 'Week 1', startDate: '2030-06-10', endDate: '2030-06-14' },
    ...{ places, registrationDeadline: '2030-06-03' },
    ...(priced && { priceCents: LISTED_PRICES.camp }),
  });
  await publishCamp(ctx, (await ctx.db.get('camps', campId))!, fees);

  const trainingId = await insertDraftTraining(ctx, organizationId, {
    ...{ name: 'Serving Clinic', slug: TRAINING_SLUGS.trainingSlug, sport, locationIds },
    coachName: 'Dana Ruiz',
  });
  await insertTrainingClasses(ctx, (await ctx.db.get('trainings', trainingId))!, {
    ...{ weekday: 2, startTime: '18:00', endTime: '19:00', firstDate: '2030-06-04', weeks: 3 },
    ...{
      placesPerClass: places,
      registrationDeadline: '2030-06-03',
      allowSingleRegistration: true,
    },
  });
  if (priced) {
    await ctx.db.patch('trainings', trainingId, {
      seriesPriceCents: LISTED_PRICES.series,
      classPriceCents: LISTED_PRICES.class,
    });
  }
  await publishTraining(ctx, (await ctx.db.get('trainings', trainingId))!, fees);
  const classes = await ctx.db
    .query('trainingClasses')
    .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', trainingId))
    .collect();
  return { campId, sessionId, trainingId, classIds: classes.map(({ _id }) => _id) };
}
