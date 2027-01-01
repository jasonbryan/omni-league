/// <reference types="vite/client" />
import { isDeepStrictEqual } from 'node:util';
import { anyApi } from 'convex/server';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, components } from './_generated/api';
import type { Doc, Id, TableNames } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { isForbidden } from './lib/forbidden';
import { SELF_PARTICIPANT, type ParticipantName } from './lib/individualRegistration';
import { insertMembership } from './lib/memberships';
import { insertTeamInvite, insertTeamWithCaptain } from './lib/rosterWrites';
import {
  insertCampSession,
  insertDraftCamp,
  insertDraftTraining,
  insertTrainingClasses,
} from './lib/tenantWrites';
import { deleteUserRecord } from './lib/users';
import { checkoutEvent, deliver, NOW, refusal, stubPaymentEnv } from './paymentWorld.setup';
import {
  CAMP_SLUGS,
  registrationWorld,
  TRAINING_SLUGS,
  type Registration,
} from './registrationWorld.setup';
import { emailOf, type Person } from './tournamentWorld.setup';
import { asked, participantFields } from './savedMinors.setup';

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const minor = (minorName: string): ParticipantName => ({ kind: 'minor', minorName });

const TUESDAYS = {
  ...{ weekday: 2, startTime: '18:00', endTime: '19:00', firstDate: '2030-06-04', weeks: 3 },
  ...{ placesPerClass: 12, registrationDeadline: '2030-06-03', allowSingleRegistration: true },
};

/** A draft camp with a session and a draft training program with its classes, both named by the slug. */
async function insertCampAndTraining(
  ctx: MutationCtx,
  organizationId: Id<'organizations'>,
  slug: string,
) {
  const shared = { sport: 'beachVolleyball' as const, locationIds: [] };
  const campId = await insertDraftCamp(ctx, organizationId, {
    ...{ ...shared, name: slug, slug: `${slug}-camp`, minimumAge: 9, maximumAge: 14 },
  });
  const camp = (await ctx.db.get('camps', campId))!;
  const sessionId = await insertCampSession(ctx, camp, {
    ...{ name: 'Week 1', startDate: '2030-06-10', endDate: '2030-06-14' },
    ...{ places: 5, registrationDeadline: '2030-06-03' },
  });
  const trainingId = await insertDraftTraining(ctx, organizationId, {
    ...{ ...shared, name: slug, slug: `${slug}-training`, coachName: 'Lee Park' },
  });
  const training = (await ctx.db.get('trainings', trainingId))!;
  await insertTrainingClasses(ctx, training, TUESDAYS);
  const trainingClass = (await ctx.db
    .query('trainingClasses')
    .withIndex('by_trainingId_and_date', (q) => q.eq('trainingId', trainingId))
    .first())!;
  return {
    campId,
    campSlug: `${slug}-camp`,
    campProgram: camp.programId,
    sessionId,
    trainingId,
    trainingSlug: `${slug}-training`,
    trainingProgram: training.programId,
    classId: trainingClass._id,
  };
}

type Coached = Awaited<ReturnType<typeof insertCampAndTraining>>;

/**
 * The stranger of the registration world is on the staff with nothing assigned, and coaches its camp and its training program.
 * Beside them, organization A has a camp and a training program they don't coach, and organization B has a pair of its own.
 */
async function coachWorld() {
  const world = await registrationWorld();
  const { t, as, a, b, campId, trainingId, sessionId, classIds, admin } = world;
  const ids = await t.run(async (ctx) => ({
    coached: {
      campId,
      campSlug: CAMP_SLUGS.campSlug,
      campProgram: (await ctx.db.get('camps', campId))!.programId,
      sessionId,
      trainingId,
      trainingSlug: TRAINING_SLUGS.trainingSlug,
      trainingProgram: (await ctx.db.get('trainings', trainingId))!.programId,
      classId: classIds[0],
    } satisfies Coached,
    other: await insertCampAndTraining(ctx, a, 'other'),
    foreign: await insertCampAndTraining(ctx, b, 'foreign'),
    membershipId: await insertMembership(ctx, world.stranger.userId, a, 'assigned'),
  }));
  const coach = world.stranger;
  const addCoach = (programId: Id<'programs'>, who: Person, name = 'Sam Ortiz') =>
    as(admin).action(api.programCoaches.add, { programId, name, email: emailOf(who.name) });
  const { programCoachId: campCoach } = await addCoach(ids.coached.campProgram, coach);
  await addCoach(ids.coached.trainingProgram, coach);
  return {
    ...{ ...world, ...ids },
    ...{ coach, addCoach, campCoach },
    asCoach: as(coach),
    asAdmin: as(admin),
    coachRows: () => t.run((ctx) => ctx.db.query('programCoaches').collect()),
    assign: (membershipId: Id<'memberships'>, fields: Partial<Doc<'memberships'>>) =>
      t.run((ctx) => ctx.db.patch('memberships', membershipId, fields)),
  };
}

type World = Awaited<ReturnType<typeof coachWorld>>;
type Caller = Pick<World['asCoach'], 'query' | 'mutation' | 'action'>;

const membershipIdOf = (world: World, { userId }: Person) =>
  world.t.run(
    async (ctx) =>
      (await ctx.db.query('memberships').collect()).find((row) => row.userId === userId)!._id,
  );

const makeLeagueDraft = (world: World) =>
  world.t.run(async (ctx) => {
    const league = (await ctx.db.query('leagues').first())!;
    await ctx.db.patch('leagues', league._id, { status: 'draft' });
    await ctx.db.patch('programs', league.programId, { status: 'draft' });
    return league._id;
  });

const campPage = (caller: Caller, campSlug: string, orgSlug = 'org-a') =>
  caller.query(api.camps.getForManagement, { orgSlug, campSlug });
const trainingPage = (caller: Caller, trainingSlug: string, orgSlug = 'org-a') =>
  caller.query(api.trainings.getForManagement, { orgSlug, trainingSlug });

/** Every read a coach gets, of one camp and one training program. */
const reads = (
  caller: Caller,
  of: Coached,
  orgSlug = 'org-a',
): Record<string, Promise<unknown>> => ({
  camp: campPage(caller, of.campSlug, orgSlug),
  sessions: caller.query(api.campSessions.listForCamp, { campId: of.campId }),
  registrants: caller.query(api.campRegistrations.listForSession, { sessionId: of.sessionId }),
  waitlist: caller.query(api.campWaitlist.listForSession, { sessionId: of.sessionId }),
  campCoaches: caller.query(api.programCoaches.listForManagement, { programId: of.campProgram }),
  training: trainingPage(caller, of.trainingSlug, orgSlug),
  classes: caller.query(api.trainingClasses.listForTraining, { trainingId: of.trainingId }),
  classRegistrants: caller.query(api.trainingRegistrations.listForClass, {
    trainingClassId: of.classId,
  }),
  trainingWaitlist: caller.query(api.trainingWaitlist.listForTraining, {
    trainingId: of.trainingId,
  }),
  trainingCoaches: caller.query(api.programCoaches.listForManagement, {
    programId: of.trainingProgram,
  }),
});

type Outcome = { answer: unknown } | { refused: true } | { error: unknown };

async function outcomeOf(call: Promise<unknown>): Promise<Outcome> {
  try {
    return { answer: await call };
  } catch (failure) {
    if (isForbidden(failure)) return { refused: true };
    if (failure instanceof ConvexError) return { error: failure.data };
    const { message } = failure as Error;
    return /Not allowed|Sign in required/.test(message) ? { refused: true } : { error: message };
  }
}

async function outcomesOf(calls: Record<string, Promise<unknown>>) {
  const outcomes: Record<string, Outcome> = {};
  for (const [name, call] of Object.entries(calls)) outcomes[name] = await outcomeOf(call);
  return outcomes;
}

const answered = async (calls: Record<string, Promise<unknown>>) =>
  Object.fromEntries(
    Object.entries(await outcomesOf(calls)).map(([name, outcome]) => [name, 'answer' in outcome]),
  );

const canRead = async (caller: Caller, of: Coached, orgSlug?: string) => {
  const result = await answered(reads(caller, of, orgSlug));
  const values = new Set(Object.values(result));
  // One answer for the whole program, so a read that differs from the rest shows by name.
  return values.size === 1 ? [...values][0] : result;
};

const GUARDIAN = { name: 'Name guardian', email: emailOf('guardian') };

/** Every key and string in a result, at any depth, but for the guardian's own name and address under `guardian`. */
function partsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(partsOf);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    key === 'guardian' && isDeepStrictEqual(inner, GUARDIAN) ? [] : [key, ...partsOf(inner)],
  );
}

const WITHHELD = /payment|price|fee|email|locked|access|@/i;

describe('what a coach reads', () => {
  test('is the camp and the training program they coach, and no other one', async () => {
    const world = await coachWorld();
    expect(await canRead(world.asCoach, world.coached)).toBe(true);
    expect(await canRead(world.asCoach, world.other)).toBe(false);
    expect(await canRead(world.asCoach, world.foreign, 'org-b')).toBe(false);
    expect((await campPage(world.asCoach, world.coached.campSlug))?.role).toBe('coach');
    expect((await trainingPage(world.asCoach, world.coached.trainingSlug))?.role).toBe('coach');
  });

  test('holds a guardian’s email and no other, and no payment, price, or fee at any depth, and a manager’s result holds them', async () => {
    const world = await coachWorld();
    const { as, asAdmin, guardian, player, coached, register, setPlaces } = world;
    const pay = async (registration: Registration) => {
      await world.start(registration);
      await deliver(world, checkoutEvent((await world.payments()).at(-1)!, 'completed'));
    };
    const markOffline = (registration: Registration) =>
      asAdmin.mutation(
        api.payments.markOffline,
        'campRegistrationId' in registration
          ? { campRegistrationId: registration.campRegistrationId }
          : { trainingRegistrationId: registration.trainingRegistrationId },
      );
    for (const kind of ['camp', 'series'] as const) {
      await pay(await register(guardian, minor('Ana R.'), kind));
      await markOffline(await register(guardian, minor('Ben R.'), kind));
      await register(guardian, minor('Cal R.'), kind);
      await register(player, SELF_PARTICIPANT, kind);
    }
    await setPlaces(4);
    const request = {
      participant: await asked(as(guardian), minor('Dee R.')),
      ageConfirmed: true,
    };
    await as(guardian).mutation(api.campWaitlist.join, {
      sessionId: coached.sessionId,
      ...request,
    });
    await as(guardian).mutation(api.trainingWaitlist.join, {
      trainingId: coached.trainingId,
      ...request,
    });

    for (const programId of [coached.campProgram, coached.trainingProgram]) {
      await world.addCoach(programId, world.admin, 'Ada Lane');
      await asAdmin.action(api.programCoaches.add, {
        ...{ programId, name: 'Lee Cole', email: emailOf('newcomer') },
      });
    }

    const forCoach = await outcomesOf(reads(world.asCoach, coached));
    expect(partsOf(forCoach).filter((part) => WITHHELD.test(part))).toEqual([]);
    const child = (name: string) => ({ name, guardian: GUARDIAN });
    const everyone = [child('Ana R.'), child('Ben R.'), child('Cal R.'), { name: 'Name player' }];
    expect(forCoach).toMatchObject({
      registrants: { answer: everyone },
      classRegistrants: { answer: everyone },
      waitlist: { answer: [child('Dee R.')] },
      trainingWaitlist: { answer: [child('Dee R.')] },
    });

    const manager = as(world.assignedOrganizer);
    await world.assign(await membershipIdOf(world, world.assignedOrganizer), {
      programIds: [coached.campProgram, coached.trainingProgram],
    });
    const paid = [
      { ...child('Ana R.'), payment: { state: 'paid' } },
      { ...child('Ben R.'), payment: { state: 'paid' } },
      { ...child('Cal R.'), payment: { state: 'due' } },
      { name: 'Name player', payment: { state: 'due' } },
    ];
    expect(await outcomesOf(reads(manager, coached))).toMatchObject({
      camp: { answer: { role: 'manager', priceLimits: {} } },
      sessions: { answer: [{ priceCents: 15_000, priceLocked: true }] },
      registrants: { answer: paid },
      waitlist: { answer: [child('Dee R.')] },
      training: {
        answer: {
          ...{ role: 'manager', seriesPriceCents: 12_000, classPriceCents: 2_000 },
          ...{ pricesLocked: true, pricesAvailable: true, priceLimits: {} },
        },
      },
      classRegistrants: { answer: paid },
      trainingWaitlist: { answer: [child('Dee R.')] },
    });
  });

  test('holds the guardian’s name alone once their sign-in account is gone', async () => {
    const world = await coachWorld();
    const { t, as, guardian, coached, register, setPlaces } = world;
    for (const kind of ['camp', 'series'] as const) await register(guardian, minor('Ana R.'), kind);
    await setPlaces(1);
    const request = {
      participant: await asked(as(guardian), minor('Dee R.')),
      ageConfirmed: true,
    };
    const { sessionId, trainingId } = coached;
    await as(guardian).mutation(api.campWaitlist.join, { sessionId, ...request });
    await as(guardian).mutation(api.trainingWaitlist.join, { trainingId, ...request });
    await t.run(async (ctx) => {
      await ctx.runMutation(components.betterAuth.adapter.deleteOne, {
        input: { model: 'user', where: [{ field: '_id', value: guardian.authUserId }] },
      } as never);
    });
    const child = (name: string) => ({ name, guardian: { name: GUARDIAN.name, email: '' } });
    expect(await outcomesOf(reads(world.asCoach, coached))).toMatchObject({
      registrants: { answer: [child('Ana R.')] },
      classRegistrants: { answer: [child('Ana R.')] },
      waitlist: { answer: [child('Dee R.')] },
      trainingWaitlist: { answer: [child('Dee R.')] },
    });
  });

  test('includes a draft, marked as one', async () => {
    const world = await coachWorld();
    await world.addCoach(world.other.campProgram, world.coach);
    expect(await campPage(world.asCoach, world.other.campSlug)).toMatchObject({
      ...{ role: 'coach', status: 'draft' },
    });
  });

  test('ends when they are removed, and undoing the removal does not bring it back', async () => {
    const world = await coachWorld();
    const { asAdmin, asCoach, coached, campCoach: programCoachId } = world;
    const programId = coached.campProgram;
    const { name, position, endedAccess } = await asAdmin.mutation(api.programCoaches.remove, {
      ...{ programId, programCoachId },
    });
    expect(endedAccess).toBe(true);
    const campReads = async () => {
      const { camp, sessions, registrants, waitlist, campCoaches } = await answered(
        reads(asCoach, coached),
      );
      return [camp, sessions, registrants, waitlist, campCoaches];
    };
    expect(await campReads()).toEqual([false, false, false, false, false]);
    await expect(campPage(asCoach, coached.campSlug)).rejects.toSatisfy(isForbidden);

    await asAdmin.mutation(api.programCoaches.undoRemove, { programId, name, position });
    expect(await campReads()).toEqual([false, false, false, false, false]);
    expect((await trainingPage(asCoach, coached.trainingSlug))?.role).toBe('coach');
  });

  test('is nothing without a membership in the program’s organization', async () => {
    const world = await coachWorld();
    await world.t.run((ctx) => ctx.db.delete('memberships', world.membershipId));
    expect(await canRead(world.asCoach, world.coached)).toBe(false);
    await world.t.run((ctx) => insertMembership(ctx, world.coach.userId, world.b, 'admin'));
    expect(await canRead(world.asCoach, world.coached)).toBe(false);
  });
});

describe('a person with more than one role', () => {
  const publish = (world: World, caller: Caller) =>
    outcomeOf(caller.mutation(api.camps.publish, { campId: world.other.campId }));

  test('manages a league and coaches a camp: they publish the league and not the camp', async () => {
    const world = await coachWorld();
    const { as, leagueOrganizer, other } = world;
    await world.addCoach(other.campProgram, leagueOrganizer);
    const leagueId = await makeLeagueDraft(world);
    expect(await publish(world, as(leagueOrganizer))).toEqual({ refused: true });
    expect(
      await outcomeOf(as(leagueOrganizer).mutation(api.leagues.publish, { leagueId })),
    ).toHaveProperty('answer');
    expect((await campPage(as(leagueOrganizer), other.campSlug))?.status).toBe('draft');
  });

  test('manages a camp and is added as its coach: they keep a manager’s rights and are listed as a coach', async () => {
    const world = await coachWorld();
    const { as, asAdmin, assignedOrganizer, other } = world;
    const membership = await membershipIdOf(world, assignedOrganizer);
    await world.assign(membership, { programIds: [other.campProgram] });
    await world.addCoach(other.campProgram, assignedOrganizer, 'Kim Lane');
    const both = as(assignedOrganizer);
    expect(await campPage(both, other.campSlug)).toMatchObject({ role: 'manager' });
    expect(
      await both.query(api.programCoaches.listForManagement, { programId: other.campProgram }),
    ).toMatchObject([{ name: 'Kim Lane' }]);
    const { organizationId } = (await campPage(both, other.campSlug))!;
    const staff = await asAdmin.query(api.memberships.listForOrganization, { organizationId });
    expect(staff.find(({ membershipId }) => membershipId === membership)).toMatchObject({
      role: 'assigned',
      campNames: ['other'],
      coaches: [{ type: 'camp', name: 'other', slug: 'other-camp' }],
    });
    expect(await publish(world, both)).toHaveProperty('answer');
  });

  test('loses the manager’s assignment and keeps a coach’s access, or loses the coach’s row and keeps a manager’s rights', async () => {
    const world = await coachWorld();
    const { asAdmin, asCoach, membershipId, coached, campCoach } = world;
    const setPrograms = (programIds: Id<'programs'>[]) =>
      asAdmin.mutation(api.memberships.setRole, {
        ...{ membershipId, fromRole: 'assigned', role: 'assigned', leagueIds: [], programIds },
      });
    const roleOf = async () => (await campPage(asCoach, coached.campSlug))?.role;
    await setPrograms([coached.campProgram]);
    expect(await roleOf()).toBe('manager');
    await setPrograms([]);
    expect(await roleOf()).toBe('coach');
    await setPrograms([coached.campProgram]);
    await asAdmin.mutation(api.programCoaches.remove, {
      ...{ programId: coached.campProgram, programCoachId: campCoach },
    });
    expect(await roleOf()).toBe('manager');
  });

  test('only coaches a camp that someone else manages: the first reads it and the second changes it', async () => {
    const world = await coachWorld();
    const { as, asCoach, assignedOrganizer, other } = world;
    await world.addCoach(other.campProgram, world.coach);
    await world.assign(await membershipIdOf(world, assignedOrganizer), {
      programIds: [other.campProgram],
    });
    const change = (caller: Caller) =>
      outcomeOf(
        caller.mutation(api.campSessions.updatePlaces, {
          ...{ campSessionId: other.sessionId, places: 8 },
        }),
      );
    expect((await campPage(asCoach, other.campSlug))?.role).toBe('coach');
    expect(await change(asCoach)).toEqual({ refused: true });
    expect(await change(as(assignedOrganizer))).toHaveProperty('answer');
  });

  test.each(['owner', 'admin'] as const)(
    'an %s named as a coach keeps every right',
    async (role) => {
      const world = await coachWorld();
      const { as, other } = world;
      await world.addCoach(other.campProgram, world[role]);
      const caller = as(world[role]);
      expect(await campPage(caller, other.campSlug)).toMatchObject({ role, priceLimits: {} });
      expect(await publish(world, caller)).toHaveProperty('answer');
    },
  );
});

describe('giving a coach access', () => {
  test('takes the address of anyone on the staff, the caller’s own too, in any case', async () => {
    const world = await coachWorld();
    const { as, admin, asAdmin, other } = world;
    const { programCoachId } = await asAdmin.action(api.programCoaches.add, {
      ...{ programId: other.campProgram, name: 'Ada Lane' },
      email: ` ${emailOf(admin.name).toUpperCase()} `,
    });
    const nameOnly = await asAdmin.action(api.programCoaches.add, {
      ...{ programId: other.campProgram, name: 'Sam Ortiz' },
    });
    await asAdmin.action(api.programCoaches.giveAccess, {
      ...{ programId: other.campProgram, ...nameOnly, email: emailOf(world.coach.name) },
    });
    expect((await campPage(world.asCoach, other.campSlug))?.role).toBe('coach');
    const listed = (caller: Caller) =>
      caller.query(api.programCoaches.listForManagement, { programId: other.campProgram });
    expect(await listed(asAdmin)).toEqual([
      {
        programCoachId,
        name: 'Ada Lane',
        access: { email: emailOf(admin.name), keeps: 'program' },
      },
      {
        ...nameOnly,
        name: 'Sam Ortiz',
        access: { email: emailOf(world.coach.name), keeps: 'other' },
      },
    ]);
    const names = [
      { programCoachId, name: 'Ada Lane' },
      { ...nameOnly, name: 'Sam Ortiz' },
    ];
    expect(await listed(world.asCoach)).toEqual(names);
    await world.assign(await membershipIdOf(world, world.assignedOrganizer), {
      programIds: [other.campProgram],
    });
    expect(await listed(as(world.assignedOrganizer))).toEqual(names);
  });

  test('refuses an address that is none, and one that coaches the program already', async () => {
    const world = await coachWorld();
    const { asAdmin, coached, other } = world;
    const { programCoachId } = await asAdmin.action(api.programCoaches.add, {
      ...{ programId: coached.campProgram, name: 'Priya Nair' },
    });
    const before = await world.coachRows();
    const attempts = (email: string) => [
      () =>
        asAdmin.action(api.programCoaches.add, {
          ...{ programId: coached.campProgram, name: 'Lee Cole', email },
        }),
      () =>
        asAdmin.action(api.programCoaches.giveAccess, {
          ...{ programId: coached.campProgram, programCoachId, email },
        }),
    ];
    for (const attempt of attempts('sam')) {
      expect(await refusal(attempt())).toMatchObject({ field: 'email', code: 'emailInvalid' });
    }
    for (const attempt of attempts(emailOf(world.coach.name))) {
      expect(await refusal(attempt())).toMatchObject({ field: 'email', code: 'alreadyCoaches' });
    }
    expect(await world.coachRows()).toEqual(before);
    await world.addCoach(other.campProgram, world.coach);
  });

  test('refuses a coach who has access already', async () => {
    const world = await coachWorld();
    const before = await world.coachRows();
    expect(
      await refusal(
        world.asAdmin.action(api.programCoaches.giveAccess, {
          ...{ programId: world.coached.campProgram, programCoachId: world.campCoach },
          email: emailOf(world.admin.name),
        }),
      ),
    ).toMatchObject({ code: 'coachHasAccess' });
    expect(await world.coachRows()).toEqual(before);
  });

  test('is refused, as removing one is, to a coach, a manager of the program, and an admin of another organization', async () => {
    const world = await coachWorld();
    const { as, assignedOrganizer, coached, campCoach } = world;
    const { programCoachId } = await world.asAdmin.action(api.programCoaches.add, {
      ...{ programId: coached.campProgram, name: 'Priya Nair' },
    });
    await world.assign(await membershipIdOf(world, assignedOrganizer), {
      programIds: [coached.campProgram],
    });
    const before = await world.coachRows();
    const email = emailOf(world.owner.name);
    const programId = coached.campProgram;
    for (const caller of [world.asCoach, as(assignedOrganizer), as(world.foreignAdmin)]) {
      for (const attempt of [
        () => caller.action(api.programCoaches.add, { programId, name: 'Lee Cole', email }),
        () => caller.action(api.programCoaches.giveAccess, { programId, programCoachId, email }),
        () => caller.mutation(api.programCoaches.remove, { programId, programCoachId: campCoach }),
        () =>
          caller.mutation(api.programCoaches.endAccess, { programId, programCoachId: campCoach }),
      ]) {
        expect(await outcomeOf(attempt())).toEqual({ refused: true });
      }
    }
    expect(await world.coachRows()).toEqual(before);
  });

  test('ends with the account: the row keeps the name alone, on the public page too', async () => {
    const world = await coachWorld();
    await world.t.run((ctx) => deleteUserRecord(ctx, world.coach.authUserId));
    const rows = (await world.coachRows()).filter(({ name }) => name === 'Sam Ortiz');
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row).not.toHaveProperty('userId');
    const page = await world.t.query(api.camps.getPublicPage, CAMP_SLUGS);
    expect(page?.coachNames).toEqual(['Sam Ortiz']);
  });
});

test('organizations.listMine lists what a coach coaches beside what they manage, and nothing more for an owner', async () => {
  const world = await coachWorld();
  const { as, asCoach, coached, other, membershipId } = world;
  await world.assign(membershipId, { programIds: [coached.campProgram, other.campProgram] });
  const mine = async (caller: Caller) =>
    (await caller.query(api.organizations.listMine, {})).find(({ slug }) => slug === 'org-a');
  expect(await mine(asCoach)).toMatchObject({
    role: 'assigned',
    camps: [
      { name: 'Gulf Skills Camp', slug: 'gulf-skills-camp', coached: true },
      { name: 'other', slug: 'other-camp' },
    ],
    trainings: [{ name: 'Serving Clinic', slug: 'serving-clinic', coached: true }],
  });
  expect((await mine(asCoach))?.camps?.[1]).not.toHaveProperty('coached');
  await world.addCoach(coached.campProgram, world.owner, 'Olive Owner');
  expect(await mine(as(world.owner))).not.toHaveProperty('camps');
});

interface ArgumentType {
  type: string;
  tableName?: TableNames;
  value?: unknown;
}

interface PublicFunction {
  isPublic?: boolean;
  isQuery?: boolean;
  isMutation?: boolean;
  isAction?: boolean;
  exportArgs?: () => string;
}

const SLUG_FIELDS: Record<string, string> = {
  ...{ orgSlug: 'org-a', organizationSlug: 'org-a', slug: 'org-a' },
  ...{ leagueSlug: 'coed-4s', seasonSlug: 'summer-2030' },
  ...{ tournamentSlug: 'gulf-coast-beach-open' },
  ...{ campSlug: CAMP_SLUGS.campSlug, trainingSlug: TRAINING_SLUGS.trainingSlug },
};

/** Arguments of the right types for a function, that name the coach's camp and training program and rows of organization A. */
function argumentsOf(
  name: string,
  fn: PublicFunction,
  ids: Record<string, string>,
): Record<string, unknown> {
  if (name === 'payments.offlineQuote' || name === 'payments.markOffline') {
    return { campRegistrationId: ids['campRegistrations'] };
  }
  const valueOf = (type: ArgumentType, field: string): unknown => {
    switch (type.type) {
      case 'id': {
        const id = ids[type.tableName!];
        if (id === undefined) throw new Error(`The world has no row of ${type.tableName}`);
        return id;
      }
      case 'string':
        return SLUG_FIELDS[field] ?? 'Sample';
      case 'number':
        return 1;
      case 'boolean':
        return true;
      case 'null':
        return null;
      case 'literal':
        return type.value;
      case 'record':
        return {};
      case 'array':
        return [valueOf(type.value as ArgumentType, field)];
      case 'union':
        return valueOf((type.value as ArgumentType[])[0], field);
      case 'object':
        return objectOf(
          type.value as Record<string, { fieldType: ArgumentType; optional: boolean }>,
        );
      default:
        throw new Error(`No sample for an argument of type ${type.type}`);
    }
  };
  const objectOf = (fields: Record<string, { fieldType: ArgumentType; optional: boolean }>) =>
    Object.fromEntries(
      Object.entries(fields)
        .filter(([, { optional }]) => !optional)
        .map(([field, { fieldType }]) => [field, valueOf(fieldType, field)]),
    );
  return valueOf(JSON.parse(fn.exportArgs!()) as ArgumentType, '') as Record<string, unknown>;
}

const functionFiles = import.meta.glob<Record<string, unknown>>(
  ['./*.ts', '!./*.*.ts', '!./schema.ts'],
  { eager: true },
);

/** The public functions of the files, as `file.name`. */
function publicFunctions(files: readonly string[]): [string, PublicFunction][] {
  return files.flatMap((file) =>
    Object.entries(functionFiles[`./${file}.ts`]).flatMap(([name, value]) => {
      const fn = value as PublicFunction | null;
      return fn?.isPublic === true ? [[`${file}.${name}`, fn] as [string, PublicFunction]] : [];
    }),
  );
}

function callFunction(
  caller: Caller,
  name: string,
  fn: PublicFunction,
  args: Record<string, unknown>,
): Promise<unknown> {
  const [file, exported] = name.split('.');
  const reference = anyApi[file][exported];
  if (fn.isQuery) return caller.query(reference, args);
  if (fn.isMutation) return caller.mutation(reference, args);
  return caller.action(reference, args);
}

/** A row of each table that a function can name: of the coach's own programs where they have one, or else of organization A. */
async function sampleIds(world: World): Promise<Record<string, string>> {
  const { t, a, season: seasonId, gulf, captain, guardian, player, coached, register } = world;
  await register(guardian, minor('Ana R.'), 'camp');
  await register(guardian, minor('Ana R.'), 'series');
  return t.run(async (ctx) => {
    const season = (await ctx.db.get('seasons', seasonId))!;
    const location = (await ctx.db.query('locations').first())!;
    const teamId = await insertTeamWithCaptain(ctx, season, {
      ...{ name: 'Sand Sharks', captainUserId: captain.userId },
    });
    const team = (await ctx.db.get('teams', teamId))!;
    const pending = { tokenHash: 'hash', expiresAt: NOW + 86_400_000 };
    const waiting = {
      ...{ organizationId: a, userId: guardian.userId, requestedAt: NOW },
      ...(await participantFields(ctx, guardian.userId, minor('Dee R.'))),
      status: 'waiting' as const,
    };
    const inserted = {
      freeAgents: await ctx.db.insert('freeAgents', {
        ...{ organizationId: a, seasonId, userId: player.userId, registeredAt: NOW },
        status: 'waiting',
      }),
      invites: await ctx.db.insert('invites', {
        ...{ organizationId: a, email: emailOf('dana'), role: 'admin', leagueIds: [], ...pending },
        status: 'pending',
      }),
      teamInvites: await insertTeamInvite(ctx, team, {
        ...{ email: emailOf('dana'), invitedByUserId: captain.userId, ...pending },
      }),
      waitlistEntries: await ctx.db.insert('waitlistEntries', {
        ...{ organizationId: a, seasonId, userId: player.userId, requestedAt: NOW },
        ...{ teamName: 'Net Gains', sortName: 'net gains', status: 'waiting' },
      }),
      campWaitlistEntries: await ctx.db.insert('campWaitlistEntries', {
        ...{ sessionId: coached.sessionId, campId: coached.campId, ...waiting },
      }),
      trainingWaitlistEntries: await ctx.db.insert('trainingWaitlistEntries', {
        ...{ trainingId: coached.trainingId, ...waiting },
      }),
      leagueGames: await ctx.db.insert('leagueGames', {
        ...{ organizationId: a, leagueId: season.leagueId, seasonId, locationId: location._id },
        ...{ teamAId: teamId, teamBId: teamId, date: '2030-06-04', startTime: '18:00' },
        ...{ status: 'draft', createdAt: NOW },
      }),
      tournamentGames: await ctx.db.insert('tournamentGames', {
        ...{ tournamentId: gulf, stage: 'bracket', round: 1, slot: 1, teamIds: [null, null] },
      }),
    };
    const reported = { teamId, reportedByUserId: captain.userId, reportedAt: NOW };
    const first = async (table: TableNames) => (await ctx.db.query(table).first())?._id;
    return {
      ...inserted,
      _storage: await ctx.storage.store(new Blob(['logo'])),
      customLevels: await ctx.db.insert('customLevels', {
        ...{ organizationId: a, sport: 'beachVolleyball', name: 'D', nameKey: 'd' },
        ...{ standardLevel: 'open', createdAt: NOW },
      }),
      scoreReports: await ctx.db.insert('scoreReports', {
        ...{
          ...reported,
          gameId: inserted.tournamentGames,
          score: { kind: 'sets', sets: [{ a: 21, b: 15 }] },
        },
      }),
      ...{ camps: coached.campId, campSessions: coached.sessionId, programs: coached.campProgram },
      ...{ trainings: coached.trainingId, trainingClasses: coached.classId },
      ...{ programCoaches: world.campCoach, memberships: world.membershipId },
      ...{ organizations: a, seasons: seasonId, leagues: season.leagueId, tournaments: gulf },
      ...{ teams: teamId, users: captain.userId, locations: location._id },
      rosterEntries: (await first('rosterEntries'))!,
      campRegistrations: (await first('campRegistrations'))!,
      trainingRegistrations: (await first('trainingRegistrations'))!,
    };
  });
}

const LISTED_FILES = [
  ...['camps', 'campSessions', 'campRegistrations', 'campWaitlist'],
  ...['trainings', 'trainingClasses', 'trainingRegistrations', 'trainingWaitlist'],
  'programCoaches',
];

/** What a coach may call for the programs they coach, and nobody without a role there may. */
const COACH_READS = new Set([
  ...['camps.getForManagement', 'campSessions.listForCamp', 'campRegistrations.listForSession'],
  ...['campWaitlist.listForSession', 'trainings.getForManagement'],
  ...['trainingClasses.listForTraining', 'trainingRegistrations.listForClass'],
  ...['trainingWaitlist.listForTraining', 'programCoaches.listForManagement'],
]);

/** What asks for more than reading a program. */
const REFUSED = new Set([
  ...['camps.isSlugAvailable', 'camps.create', 'camps.listForOrganization', 'camps.publish'],
  ...['campSessions.add', 'campSessions.updatePlaces', 'campSessions.setPrice'],
  ...['campSessions.remove', 'campWaitlist.promote'],
  ...['trainings.isSlugAvailable', 'trainings.create', 'trainings.listForOrganization'],
  ...['trainings.setPrices', 'trainings.publish'],
  ...['trainingClasses.schedule', 'trainingClasses.cancel', 'trainingClasses.restore'],
  ...['trainingClasses.updatePlaces', 'trainingClasses.updateAllPlaces'],
  ...['trainingClasses.restorePlaces', 'trainingWaitlist.promote'],
  ...['programCoaches.add', 'programCoaches.giveAccess', 'programCoaches.rename'],
  ...['programCoaches.remove', 'programCoaches.endAccess', 'programCoaches.undoRemove'],
  ...['payments.offlineQuote', 'payments.markOffline'],
]);

/** What any account may call, for its own registrations or a public page. */
const ANY_ACCOUNT = new Set([
  ...['camps.getPublicPage', 'camps.listPublic', 'camps.listOpenForOrganization'],
  ...['campRegistrations.register', 'campRegistrations.getForRegistration'],
  ...['campRegistrations.listMine', 'campRegistrations.listMineForCamp'],
  ...['campRegistrations.listMyMinorsForCamp', 'campRegistrations.listPaymentDueForCamp'],
  ...['campWaitlist.join', 'campWaitlist.listMineForCamp'],
  ...['trainings.getPublicPage', 'trainings.listPublic'],
  ...['trainingRegistrations.register', 'trainingRegistrations.getForRegistration'],
  ...['trainingRegistrations.listMine', 'trainingRegistrations.listMineForTraining'],
  ...['trainingWaitlist.join', 'trainingWaitlist.listMineForTraining'],
  'trainingWaitlist.listMineForClasses',
]);

/** Outside the camp and training files, what any account may call. Every other function there needs a role a coach doesn't have. */
const OPEN_ELSEWHERE = new Set([
  ...['freeAgents.register', 'freeAgents.listMine', 'invites.getByToken', 'invites.accept'],
  ...['leagueGames.listPublic', 'leagueStandings.forSeason', 'leagues.getPublicPage'],
  ...['organizations.getPublicPage', 'organizations.listPublicLocations'],
  ...['organizations.listPublicLeagues', 'organizations.listPublicLeagueFacets'],
  ...['organizations.viewerIsOrgAdmin', 'organizations.listMine'],
  ...['organizations.isSlugAvailable', 'organizations.create'],
  ...['payments.configured', 'payments.start', 'programs.publishableTypes'],
  ...['scoreReports.forTeam', 'seasons.listPublic', 'seasons.getPublicPage'],
  ...['seasons.listOpenForOrganization', 'seasons.getForRegistration'],
  ...['teamInvites.getByToken', 'teamInvites.accept'],
  ...['teams.register', 'teams.registerForTournament', 'teams.registerForTournamentOrWaitlist'],
  ...['teams.listPublic', 'teams.listMine', 'teams.getForMember', 'teams.listForSeasonMember'],
  ...['tournaments.getPublicPage', 'tournaments.getForRegistration', 'tournaments.listPublic'],
  'tournaments.listOpenForOrganization',
]);

/** The signed-in account's own settings, and search over public pages. */
const ACCOUNT_AND_SEARCH_FILES = ['auth', 'authEmail', 'minors', 'push', 'search', 'users'];

/** What the coach and a person with no role get from each function. */
async function outcomesOfBoth(functions: [string, PublicFunction][]) {
  const world = await coachWorld();
  const ids = await sampleIds(world);
  const outcomes: Record<string, { coach: Outcome; stranger: Outcome }> = {};
  for (const [name, fn] of functions) {
    const call = (caller: Caller) =>
      outcomeOf(callFunction(caller, name, fn, argumentsOf(name, fn, ids)));
    outcomes[name] = {
      coach: await call(world.asCoach),
      stranger: await call(world.as(world.traveller)),
    };
  }
  return outcomes;
}

/** Whether the coach and a person with no role are refused each function. */
const refusals = async (functions: [string, PublicFunction][]) =>
  Object.fromEntries(
    Object.entries(await outcomesOfBoth(functions)).map(([name, { coach, stranger }]) => [
      name,
      { coach: 'refused' in coach, stranger: 'refused' in stranger },
    ]),
  );

test('every camp and training function, and the offline payments, answer a coach as listed', async () => {
  const functions = publicFunctions([...LISTED_FILES, 'payments']).filter(
    ([name]) => !name.startsWith('payments.') || REFUSED.has(name),
  );
  expect([...COACH_READS, ...REFUSED, ...ANY_ACCOUNT].sort()).toEqual(
    functions.map(([name]) => name).sort(),
  );
  expect(await refusals(functions)).toEqual(
    Object.fromEntries(
      functions.map(([name]) => [
        name,
        { coach: REFUSED.has(name), stranger: REFUSED.has(name) || COACH_READS.has(name) },
      ]),
    ),
  );
});

test('every other function of the organization answers a coach as it does a stranger', async () => {
  const otherFiles = Object.keys(functionFiles)
    .map((path) => path.slice('./'.length, -'.ts'.length))
    .filter((file) => ![...LISTED_FILES, ...ACCOUNT_AND_SEARCH_FILES].includes(file));
  const functions = publicFunctions(otherFiles).filter(([name]) => !REFUSED.has(name));
  const names = functions.map(([name]) => name);
  expect([...OPEN_ELSEWHERE].filter((name) => !names.includes(name))).toEqual([]);
  expect(await refusals(functions)).toEqual(
    Object.fromEntries(
      names.map((name) => {
        const refused = !OPEN_ELSEWHERE.has(name);
        return [name, { coach: refused, stranger: refused }];
      }),
    ),
  );
});

test('a query that answers both a coach and a stranger gives them the same answer, but for what is their own', async () => {
  const files = Object.keys(functionFiles).map((path) => path.slice('./'.length, -'.ts'.length));
  const outcomes = await outcomesOfBoth(publicFunctions(files).filter(([, fn]) => fn.isQuery));
  const answersBoth = Object.entries(outcomes).filter(
    ([, { coach, stranger }]) => 'answer' in coach && 'answer' in stranger,
  );
  expect(answersBoth.length).toBeGreaterThan(30);
  const unequal = answersBoth.filter(
    ([, { coach, stranger }]) => !isDeepStrictEqual(coach, stranger),
  );
  expect(unequal.map(([name]) => name).sort()).toEqual([
    'organizations.listMine',
    'push.getMyUserId',
    'users.me',
  ]);
});

test('a draft of their organization, and an address nobody uses, tell a coach nothing', async () => {
  const world = await coachWorld();
  const { asCoach } = world;
  await makeLeagueDraft(world);
  const league = { orgSlug: 'org-a', leagueSlug: 'coed-4s' };
  const outcomes = (leagueSlug: string, tournamentSlug: string, slug: string) =>
    outcomesOf({
      league: asCoach.query(api.leagues.getOrganizerContext, { ...league, leagueSlug }),
      season: asCoach.query(api.seasons.getOrganizerView, {
        ...{ ...league, leagueSlug, seasonSlug: 'summer-2030' },
      }),
      tournament: asCoach.query(api.tournaments.getForManagement, {
        ...{ orgSlug: 'org-a', tournamentSlug },
      }),
      camp: campPage(asCoach, `${slug}-camp`),
      training: trainingPage(asCoach, `${slug}-training`),
    });
  const all = (outcome: Outcome) => ({
    ...{ league: outcome, season: outcome, tournament: outcome, camp: outcome, training: outcome },
  });
  expect(await outcomes('coed-4s', 'draft-open', 'other')).toEqual(all({ refused: true }));
  expect(await outcomes('unused', 'unused', 'unused')).toEqual(all({ answer: null }));
});
