/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import {
  COACH_GONE,
  COACH_MESSAGES,
  LAST_COACH_MESSAGE,
  MAX_PROGRAM_COACHES,
} from './lib/coachInput';
import {
  defaultDivision,
  insertCampSession,
  insertDraftCamp,
  insertDraftTraining,
  insertTenant,
  insertTrainingClasses,
  publishCamp,
  publishTraining,
} from './lib/tenantWrites';
import schema from './schema';
import { insertTournamentProgram, modules } from './test.setup';

const NOW = Date.UTC(2026, 11, 30, 12, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

const STAFF_EMAIL = 'manager@example.test';

type Role = 'owner' | 'admin' | 'assigned';

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenant = (name: string, slug: string) =>
      insertTenant(ctx, {
        organization: { name, slug },
        locations: [{ name: 'Sand', address: '1 Sand St' }],
        leagues: [
          {
            name: 'Coed 7v7',
            sport: 'soccer',
            locations: ['Sand'],
            division: defaultDivision('soccer'),
          },
        ],
      });
    const organizationA = await tenant('Org A', 'org-a');
    const organizationB = await tenant('Org B', 'org-b');
    const fields = { sport: 'beachVolleyball' as const, locationIds: [] };
    const campId = await insertDraftCamp(ctx, organizationA, {
      ...fields,
      name: 'Junior Camp',
      slug: 'junior-camp',
      minimumAge: 9,
      maximumAge: 14,
    });
    const camp = (await ctx.db.get('camps', campId))!;
    await insertCampSession(ctx, camp, {
      name: 'Week 1',
      startDate: '2027-07-05',
      endDate: '2027-07-09',
      places: 20,
      registrationDeadline: '2027-07-01',
    });
    const trainingId = await insertDraftTraining(ctx, organizationA, {
      ...fields,
      name: 'Serving Clinic',
      slug: 'serving-clinic',
      coachName: 'Dana Ruiz',
    });
    const training = (await ctx.db.get('trainings', trainingId))!;
    await insertTrainingClasses(ctx, training, {
      weekday: 2,
      startTime: '18:00',
      endTime: '19:00',
      firstDate: '2027-02-02',
      weeks: 3,
      placesPerClass: 12,
      registrationDeadline: '2027-02-01',
      allowSingleRegistration: false,
    });
    const tournament = await insertTournamentProgram(ctx, organizationA, 'Open', 'open');
    const league = (await ctx.db.query('leagues').first())!.programId;
    const person = async (
      authUserId: string,
      organizationId: Id<'organizations'>,
      role: Role,
      programIds: Id<'programs'>[] = [],
    ) => {
      const userId = await ctx.db.insert('users', {
        authUserId,
        name: authUserId,
        adultConfirmedAt: 1,
      });
      await ctx.db.insert('memberships', {
        userId,
        organizationId,
        role,
        leagueIds: [],
        programIds,
      });
    };
    await person('owner-a', organizationA, 'owner');
    await person('admin-a', organizationA, 'admin');
    await person('manager', organizationA, 'assigned', [camp.programId, training.programId]);
    await person('other-manager', organizationA, 'assigned', [tournament]);
    await person('admin-b', organizationB, 'admin');
    return {
      campId,
      camp: camp.programId,
      trainingId,
      training: training.programId,
      tournament,
      league,
    };
  });
  const as = (name: string) => t.withIdentity(identity(name));
  return {
    t,
    ...ids,
    owner: as('owner-a'),
    admin: as('admin-a'),
    manager: as('manager'),
    otherManager: as('other-manager'),
    adminB: as('admin-b'),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const list = (s: Setup, programId: Id<'programs'>, caller = s.admin) =>
  caller.query(api.programCoaches.listForManagement, { programId });

const names = async (s: Setup, programId: Id<'programs'>) =>
  (await list(s, programId)).map(({ name }) => name);

const rows = (s: Setup) => s.t.run((ctx) => ctx.db.query('programCoaches').collect());

async function addAll(s: Setup, programId: Id<'programs'>, all: readonly string[]) {
  const ids = [];
  for (const name of all) {
    const { programCoachId } = await s.admin.action(api.programCoaches.add, { programId, name });
    ids.push(programCoachId);
  }
  return ids;
}

async function refusal(run: Promise<unknown>): Promise<unknown> {
  const error = await run.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data;
}

const repeated = (name: string) => ({
  field: 'name',
  code: 'coachRepeated',
  message: COACH_MESSAGES.coachRepeated(name),
});
const LIMIT = { field: 'name', code: 'coachLimit', message: COACH_MESSAGES.coachLimit };
const LAST = { code: 'lastCoach', message: LAST_COACH_MESSAGE };
const TEN = Array.from({ length: MAX_PROGRAM_COACHES }, (_, index) => `Coach ${index + 1}`);

const publicCamp = (s: Setup) =>
  s.t.query(api.camps.getPublicPage, { orgSlug: 'org-a', campSlug: 'junior-camp' });
const publicTraining = (s: Setup) =>
  s.t.query(api.trainings.getPublicPage, { orgSlug: 'org-a', trainingSlug: 'serving-clinic' });
const campRow = async (s: Setup) =>
  (await s.t.query(api.camps.listPublic, { organizationSlug: 'org-a', page: 1 })).rows[0];
const trainingRow = async (s: Setup) =>
  (await s.t.query(api.trainings.listPublic, { organizationSlug: 'org-a', page: 1 })).rows[0];
const searchRow = async (s: Setup, text: string) =>
  (await s.t.query(api.search.programs, { q: text, withCamps: true, withTraining: true })).rows[0];

const publishBoth = (s: Setup) =>
  s.t.run(async (ctx) => {
    await publishCamp(ctx, (await ctx.db.get('camps', s.campId))!);
    await publishTraining(ctx, (await ctx.db.get('trainings', s.trainingId))!);
  });

describe('the coaches of a program', () => {
  test('an owner or admin adds two to a camp, which its management list and published pages show in that order', async () => {
    const s = await setup();
    await s.owner.action(api.programCoaches.add, { programId: s.camp, name: ' Dana Ruiz ' });
    await s.admin.action(api.programCoaches.add, { programId: s.camp, name: 'Marcus Webb' });
    await publishBoth(s);
    const both = ['Dana Ruiz', 'Marcus Webb'];
    expect(await names(s, s.camp)).toEqual(both);
    expect((await publicCamp(s))?.coachNames).toEqual(both);
    expect((await campRow(s)).coachNames).toEqual(both);
    expect(await searchRow(s, 'junior')).toMatchObject({ type: 'camp', coachNames: both });
  });

  test('a training program shows its first coach and one added later', async () => {
    const s = await setup();
    await addAll(s, s.training, ['Marcus Webb']);
    await publishBoth(s);
    const both = ['Dana Ruiz', 'Marcus Webb'];
    expect(await names(s, s.training)).toEqual(both);
    expect((await publicTraining(s))?.coachNames).toEqual(both);
    expect((await trainingRow(s)).coachNames).toEqual(both);
    expect(await searchRow(s, 'serving')).toMatchObject({ type: 'training', coachNames: both });
  });

  test('a manager of the program sees them; nobody outside it does', async () => {
    const s = await setup();
    expect((await list(s, s.training, s.manager)).map(({ name }) => name)).toEqual(['Dana Ruiz']);
    for (const caller of [s.otherManager, s.adminB]) {
      await expect(list(s, s.training, caller)).rejects.toThrow('Not allowed');
    }
    await expect(
      s.t.query(api.programCoaches.listForManagement, { programId: s.training }),
    ).rejects.toThrow('Sign in required');
  });

  test('no public function returns those of a draft', async () => {
    const s = await setup();
    await addAll(s, s.camp, ['Dana Ruiz']);
    expect([await publicCamp(s), await publicTraining(s)]).toEqual([null, null]);
    expect([await campRow(s), await trainingRow(s)]).toEqual([undefined, undefined]);
    expect([await searchRow(s, 'junior'), await searchRow(s, 'serving')]).toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe('who may change them', () => {
  test('a signed-out caller, a manager of the program or another one, and another organization’s admin are refused, and nothing is written', async () => {
    const s = await setup();
    const [programCoachId] = await addAll(s, s.camp, ['Dana Ruiz']);
    const coach = { programId: s.camp, programCoachId };
    const before = await rows(s);
    const refused = [
      [s.t, 'Sign in required'],
      [s.manager, 'Not allowed'],
      [s.otherManager, 'Not allowed'],
      [s.adminB, 'Not allowed'],
    ] as const;
    for (const [caller, message] of refused) {
      const name = 'Marcus Webb';
      for (const run of [
        () => caller.action(api.programCoaches.add, { programId: s.camp, name }),
        () => caller.mutation(api.programCoaches.rename, { ...coach, name }),
        () => caller.mutation(api.programCoaches.remove, coach),
        () =>
          caller.action(api.programCoaches.add, { programId: s.camp, name, email: STAFF_EMAIL }),
        () => caller.action(api.programCoaches.giveAccess, { ...coach, email: STAFF_EMAIL }),
        () =>
          caller.mutation(api.programCoaches.undoRemove, { programId: s.camp, name, position: 0 }),
      ]) {
        await expect(run()).rejects.toThrow(message);
      }
    }
    expect(await rows(s)).toEqual(before);
  });

  test('a league and a tournament take none', async () => {
    const s = await setup();
    const before = await rows(s);
    for (const programId of [s.league, s.tournament]) {
      const coach = { programId, name: 'Dana Ruiz' };
      await expect(s.admin.action(api.programCoaches.add, coach)).rejects.toThrow('Not allowed');
      await expect(
        s.admin.mutation(api.programCoaches.undoRemove, { ...coach, position: 0 }),
      ).rejects.toThrow('Not allowed');
      await expect(list(s, programId)).rejects.toThrow('Not allowed');
    }
    expect(await rows(s)).toEqual(before);
  });
});

describe('the name', () => {
  test('is refused by add when it is empty, too long, or on the program already, and for an 11th coach', async () => {
    const s = await setup();
    const add = (name: string) =>
      refusal(s.admin.action(api.programCoaches.add, { programId: s.camp, name }));
    await addAll(s, s.camp, TEN.slice(1));
    expect(await add(' ')).toMatchObject({ field: 'name', code: 'coachEmpty' });
    expect(await add('x'.repeat(101))).toMatchObject({ field: 'name', code: 'coachTooLong' });
    expect(await add('COACH 2')).toEqual(repeated('COACH 2'));
    await addAll(s, s.camp, ['Coach 1']);
    expect(await add('Dana Ruiz')).toEqual(LIMIT);
    expect(await names(s, s.camp)).toHaveLength(MAX_PROGRAM_COACHES);
  });

  test('may be on two programs', async () => {
    const s = await setup();
    await addAll(s, s.camp, ['Dana Ruiz']);
    expect(await names(s, s.camp)).toEqual(await names(s, s.training));
  });

  test('is changed by rename, which keeps the place, takes a new case, and refuses another coach’s name', async () => {
    const s = await setup();
    const [first] = await addAll(s, s.camp, ['Dana Ruiz', 'Marcus Webb']);
    const rename = (name: string) =>
      s.admin.mutation(api.programCoaches.rename, {
        programId: s.camp,
        programCoachId: first,
        name,
      });
    await rename('DANA RUIZ');
    expect(await names(s, s.camp)).toEqual(['DANA RUIZ', 'Marcus Webb']);
    expect(await refusal(rename('marcus webb'))).toEqual(repeated('marcus webb'));
    expect(await refusal(rename(''))).toMatchObject({ field: 'name', code: 'coachEmpty' });
    await rename(' Dana Cole ');
    expect(await names(s, s.camp)).toEqual(['Dana Cole', 'Marcus Webb']);
  });
});

describe('a coach someone else removed', () => {
  test('is said to be gone by rename, remove, and giveAccess, and to an admin of another organization nothing is said', async () => {
    const s = await setup();
    const [programCoachId] = await addAll(s, s.camp, ['Dana Ruiz']);
    const coach = { programId: s.camp, programCoachId };
    const attempts = (caller: Setup['admin']) => [
      () => caller.mutation(api.programCoaches.rename, { ...coach, name: 'Dana R.' }),
      () => caller.mutation(api.programCoaches.remove, coach),
      () => caller.action(api.programCoaches.giveAccess, { ...coach, email: STAFF_EMAIL }),
    ];
    await s.owner.mutation(api.programCoaches.remove, coach);
    for (const attempt of attempts(s.admin)) expect(await refusal(attempt())).toEqual(COACH_GONE);
    for (const attempt of attempts(s.adminB))
      await expect(attempt()).rejects.toThrow('Not allowed');
  });

  test('answers as a coach of another program does, which stays', async () => {
    const s = await setup();
    const [{ programCoachId }] = await list(s, s.training);
    const elsewhere = { programId: s.camp, programCoachId };
    expect(await refusal(s.admin.mutation(api.programCoaches.remove, elsewhere))).toEqual(
      COACH_GONE,
    );
    expect(await names(s, s.training)).toEqual(['Dana Ruiz']);
  });
});

describe('removing a coach', () => {
  const remove = (s: Setup, programId: Id<'programs'>, programCoachId: Id<'programCoaches'>) =>
    s.admin.mutation(api.programCoaches.remove, { programId, programCoachId });
  const undo = (
    s: Setup,
    programId: Id<'programs'>,
    { name, position }: { name: string; position: number },
  ) => s.admin.mutation(api.programCoaches.undoRemove, { programId, name, position });

  test('a training program keeps its last one, and a camp does not', async () => {
    const s = await setup();
    const [only] = await list(s, s.training);
    expect(await refusal(remove(s, s.training, only.programCoachId))).toEqual(LAST);
    expect(LAST_COACH_MESSAGE).toBe(
      'A training program needs at least one coach. Add another first.',
    );
    expect(await names(s, s.training)).toEqual(['Dana Ruiz']);

    const [camper] = await addAll(s, s.camp, ['Dana Ruiz']);
    await remove(s, s.camp, camper);
    expect(await names(s, s.camp)).toEqual([]);
  });

  test('two removals at once leave a training program one coach', async () => {
    const s = await setup();
    const [added] = await addAll(s, s.training, ['Marcus Webb']);
    const [first] = await list(s, s.training);
    const results = await Promise.allSettled([
      remove(s, s.training, first.programCoachId),
      remove(s, s.training, added),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await names(s, s.training)).toHaveLength(1);
  });

  test.each([0, 1, 2])('undo puts the coach at place %i back there', async (place) => {
    const s = await setup();
    const three = ['Dana Ruiz', 'Marcus Webb', 'Lee Park'];
    const ids = await addAll(s, s.camp, three);
    const removed = await remove(s, s.camp, ids[place]);
    expect(removed.name).toBe(three[place]);
    expect(await names(s, s.camp)).not.toContain(three[place]);
    await undo(s, s.camp, removed);
    expect(await names(s, s.camp)).toEqual(three);
  });

  test('undo comes ahead of a coach added since, and the next one goes last', async () => {
    const s = await setup();
    const ids = await addAll(s, s.camp, ['Dana Ruiz', 'Marcus Webb']);
    const removed = await remove(s, s.camp, ids[1]);
    await addAll(s, s.camp, ['Lee Park']);
    await undo(s, s.camp, removed);
    await addAll(s, s.camp, ['Sam Ortiz']);
    expect(await names(s, s.camp)).toEqual(['Dana Ruiz', 'Marcus Webb', 'Lee Park', 'Sam Ortiz']);
  });

  test('undo refuses a name taken since, an 11th coach, and a place that cannot be', async () => {
    const s = await setup();
    const ids = await addAll(s, s.camp, TEN);
    const removed = await remove(s, s.camp, ids[0]);
    await addAll(s, s.camp, ['coach 1']);
    expect(await refusal(undo(s, s.camp, removed))).toEqual(repeated('Coach 1'));
    expect(await refusal(undo(s, s.camp, { ...removed, name: 'Dana Ruiz' }))).toEqual(LIMIT);
    for (const position of [-1, 0.5, Infinity, NaN]) {
      await expect(undo(s, s.training, { name: 'Lee Park', position })).rejects.toThrow(
        'Not allowed',
      );
    }
    await undo(s, s.training, { name: 'Lee Park', position: Number.MAX_SAFE_INTEGER });
    await addAll(s, s.training, ['Sam Ortiz']);
    expect(await names(s, s.training)).toEqual(['Dana Ruiz', 'Lee Park', 'Sam Ortiz']);
  });
});
