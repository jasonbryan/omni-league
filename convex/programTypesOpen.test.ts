/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import { programTypeNotOpenMessage } from './lib/programTypesOpen';
import {
  defaultDivision,
  insertCampSession,
  insertDraftCamp,
  insertDraftLeague,
  insertDraftTraining,
  insertSeason,
  insertTenant,
  insertTrainingClasses,
  publishCamp,
  publishTraining,
} from './lib/tenantWrites';
import type { TrainingPattern } from './lib/trainingPattern';
import schema from './schema';
import { modules } from './test.setup';

// 2027-01-04, a Monday, at noon UTC.
const NOW = Date.UTC(2027, 0, 4, 12, 0, 0);

const PRODUCTION_TYPES = ['league', 'tournament'];
const ALL_TYPES = ['league', 'tournament', 'camp', 'training'];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv('IS_TEST', undefined);
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

// 2027-02-02 is a Tuesday.
const PATTERN: TrainingPattern = {
  weekday: 2,
  startTime: '18:00',
  endTime: '19:00',
  firstDate: '2027-02-02',
  weeks: 3,
  placesPerClass: 12,
  registrationDeadline: '2027-02-01',
  allowSingleRegistration: false,
};

const SESSION = {
  name: 'Week 1',
  startDate: '2027-07-05',
  endDate: '2027-07-09',
  dailyStartTime: '09:00',
  dailyEndTime: '12:00',
  places: 20,
  registrationDeadline: '2027-07-01',
};

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const organizationA = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [{ name: 'Alpha Field', address: '1 Alpha St' }],
      leagues: [],
    });
    const organizationB = await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [],
      leagues: [],
    });
    const alpha = (await ctx.db
      .query('locations')
      .withIndex('by_organizationId_and_name', (q) =>
        q.eq('organizationId', organizationA).eq('name', 'Alpha Field'),
      )
      .unique())!._id;
    const camp = (name: string, slug: string) =>
      insertDraftCamp(ctx, organizationA, {
        name,
        slug,
        sport: 'beachVolleyball',
        locationIds: [alpha],
        minimumAge: 9,
        maximumAge: 14,
      });
    const training = (name: string, slug: string) =>
      insertDraftTraining(ctx, organizationA, {
        name,
        slug,
        sport: 'beachVolleyball',
        locationIds: [alpha],
        coachName: 'Sam Coach',
      });
    const campWithSession = await camp('Summer Camp', 'summer-camp');
    await insertCampSession(ctx, (await ctx.db.get('camps', campWithSession))!, SESSION);
    const campWithoutSession = await camp('Empty Camp', 'empty-camp');
    const publishedCamp = await camp('Open Camp', 'open-camp');
    await insertCampSession(ctx, (await ctx.db.get('camps', publishedCamp))!, SESSION);
    await publishCamp(ctx, (await ctx.db.get('camps', publishedCamp))!);
    const trainingWithClasses = await training('Serve Clinic', 'serve-clinic');
    await insertTrainingClasses(
      ctx,
      (await ctx.db.get('trainings', trainingWithClasses))!,
      PATTERN,
    );
    const trainingWithoutClasses = await training('Empty Clinic', 'empty-clinic');
    const publishedTraining = await training('Open Clinic', 'open-clinic');
    await insertTrainingClasses(ctx, (await ctx.db.get('trainings', publishedTraining))!, PATTERN);
    await publishTraining(ctx, (await ctx.db.get('trainings', publishedTraining))!);
    const leagueId = await insertDraftLeague(ctx, organizationA, {
      name: 'Coed 7v7',
      slug: 'coed-7v7',
      sport: 'soccer',
      locationIds: [alpha],
      division: defaultDivision('soccer'),
    });
    const seasonId = await insertSeason(ctx, (await ctx.db.get('leagues', leagueId))!, {
      name: 'Spring 2027',
      slug: 'spring-2027',
      startDate: '2027-03-01',
      endDate: '2027-05-01',
      registrationDeadline: '2027-02-15',
      playersPerSide: 7,
      minimumRosterSize: 7,
    });
    const member = async (
      authUserId: string,
      organizationId: Id<'organizations'> | null,
    ): Promise<void> => {
      const userId = await ctx.db.insert('users', {
        authUserId,
        name: authUserId,
        adultConfirmedAt: 1,
      });
      if (organizationId) {
        await ctx.db.insert('memberships', {
          userId,
          organizationId,
          role: 'orgAdmin',
          leagueIds: [],
        });
      }
    };
    await member('admin-a', organizationA);
    await member('admin-b', organizationB);
    await member('stranger', null);
    return {
      organizationA,
      alpha,
      campWithSession,
      campWithoutSession,
      publishedCamp,
      trainingWithClasses,
      trainingWithoutClasses,
      publishedTraining,
      leagueId,
      seasonId,
    };
  });
  const adminA = t.withIdentity(identity('admin-a'));
  const { tournamentId } = await adminA.mutation(api.tournaments.create, {
    organizationId: ids.organizationA,
    name: 'Winter Doubles Classic',
    slug: 'winter-doubles-classic',
    sport: 'beachVolleyball',
    locationIds: [ids.alpha],
    gender: 'coed',
    playersPerSide: 2,
    level: 'open',
    ageGroup: 'adult',
    startDate: '2027-01-16',
    endDate: '2027-01-17',
    registrationDeadline: '2027-01-09',
    maximumTeams: 16,
  });
  return {
    t,
    ...ids,
    tournamentId,
    adminA,
    adminB: t.withIdentity(identity('admin-b')),
    stranger: t.withIdentity(identity('stranger')),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;
type Caller = Setup['adminA'];

function openEveryType(): void {
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
}

const publishes = [
  {
    type: 'tournament',
    draft: (s: Setup) => s.tournamentId,
    run: (caller: Caller, s: Setup) =>
      caller.mutation(api.tournaments.publish, { tournamentId: s.tournamentId }),
    programOf: (s: Setup) =>
      s.t.run(async (ctx) => {
        const tournament = (await ctx.db.get('tournaments', s.tournamentId))!;
        return {
          row: tournament.status,
          program: (await ctx.db.get('programs', tournament.programId))!,
        };
      }),
  },
  {
    type: 'camp',
    draft: (s: Setup) => s.campWithSession,
    run: (caller: Caller, s: Setup) =>
      caller.mutation(api.camps.publish, { campId: s.campWithSession }),
    programOf: (s: Setup) =>
      s.t.run(async (ctx) => {
        const camp = (await ctx.db.get('camps', s.campWithSession))!;
        const program = (await ctx.db.get('programs', camp.programId))!;
        return { row: program.status, program };
      }),
  },
  {
    type: 'training',
    draft: (s: Setup) => s.trainingWithClasses,
    run: (caller: Caller, s: Setup) =>
      caller.mutation(api.trainings.publish, { trainingId: s.trainingWithClasses }),
    programOf: (s: Setup) =>
      s.t.run(async (ctx) => {
        const training = (await ctx.db.get('trainings', s.trainingWithClasses))!;
        const program = (await ctx.db.get('programs', training.programId))!;
        return { row: program.status, program };
      }),
  },
] as const;

const closedPublishes = publishes.filter(({ type }) => type !== 'tournament');

function setFeeSettings(): void {
  vi.stubEnv('APPLICATION_FEE_PERCENT_BPS', '500');
  vi.stubEnv('APPLICATION_FEE_FLOOR_CENTS', '200');
  vi.stubEnv('APPLICATION_FEE_SHOWN_TO_PAYER', 'false');
}

async function refusalCode(call: Promise<unknown>): Promise<unknown> {
  const error: unknown = await call.then(
    () => null,
    (failure: unknown) => failure,
  );
  expect(error).toBeInstanceOf(ConvexError);
  return (error as ConvexError<{ code: string }>).data.code;
}

describe('publishing a type production keeps closed', () => {
  test.each(closedPublishes)(
    'on a production-like deployment, $type publish refuses and the draft is unchanged',
    async ({ type, run, programOf }) => {
      const s = await setup();
      const before = await programOf(s);
      const error = await run(s.adminA, s).then(
        () => null,
        (failure: unknown) => failure,
      );
      expect(error).toBeInstanceOf(ConvexError);
      expect((error as ConvexError<{ code: string; message: string }>).data).toEqual({
        code: 'program_type_not_open',
        message: programTypeNotOpenMessage(type),
      });
      const after = await programOf(s);
      expect(after.row).toBe('draft');
      expect(after.program.status).toBe('draft');
      expect(after.program.searchText).toBe(before.program.searchText);
      expect(after.program.type).toBe(type);
    },
  );

  test.each(publishes)(
    'on a production-like deployment, $type publish refuses a caller who may not organize it as Not allowed',
    async ({ run }) => {
      const s = await setup();
      await expect(run(s.adminB, s)).rejects.toThrow(/Not allowed/);
      await expect(run(s.stranger, s)).rejects.toThrow(/Not allowed/);
    },
  );

  test('on a production-like deployment, a camp with no session is refused as not open, not noSessions', async () => {
    const s = await setup();
    expect(
      await refusalCode(s.adminA.mutation(api.camps.publish, { campId: s.campWithoutSession })),
    ).toBe('program_type_not_open');
  });

  test('on a production-like deployment, a training program with no classes is refused as not open, not noClasses', async () => {
    const s = await setup();
    expect(
      await refusalCode(
        s.adminA.mutation(api.trainings.publish, { trainingId: s.trainingWithoutClasses }),
      ),
    ).toBe('program_type_not_open');
  });

  test.each([
    ['IS_TEST', () => vi.stubEnv('IS_TEST', 'true')],
    ['the preview origin pattern', openEveryType],
  ])('under %s, each of the three publishes', async (_, open) => {
    open();
    const s = await setup();
    for (const { run, programOf } of publishes) {
      await expect(run(s.adminA, s)).resolves.toBeNull();
      const after = await programOf(s);
      expect([after.row, after.program.status]).toEqual(['published', 'published']);
    }
  });

  test('another PREVIEW_ORIGIN_PATTERN keeps camps and training programs closed', async () => {
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', 'https://wrong.example');
    const s = await setup();
    for (const { run } of closedPublishes) {
      expect(await refusalCode(run(s.adminA, s))).toBe('program_type_not_open');
    }
  });

  test('on a production-like deployment, an already published tournament, camp, or training program returns null and nothing changes', async () => {
    openEveryType();
    const s = await setup();
    await s.adminA.mutation(api.tournaments.publish, { tournamentId: s.tournamentId });
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', undefined);
    const snapshot = () =>
      s.t.run(async (ctx) => ({
        programs: await ctx.db.query('programs').collect(),
        tournaments: await ctx.db.query('tournaments').collect(),
        camps: await ctx.db.query('camps').collect(),
        trainings: await ctx.db.query('trainings').collect(),
      }));
    const before = await snapshot();
    await expect(
      s.adminA.mutation(api.tournaments.publish, { tournamentId: s.tournamentId }),
    ).resolves.toBeNull();
    await expect(
      s.adminA.mutation(api.camps.publish, { campId: s.publishedCamp }),
    ).resolves.toBeNull();
    await expect(
      s.adminA.mutation(api.trainings.publish, { trainingId: s.publishedTraining }),
    ).resolves.toBeNull();
    expect(await snapshot()).toEqual(before);
  });

  test('on a production-like deployment, a tournament publishes with the platform fees copied onto it', async () => {
    setFeeSettings();
    const s = await setup();
    await expect(
      s.adminA.mutation(api.tournaments.publish, { tournamentId: s.tournamentId }),
    ).resolves.toBeNull();
    const { tournament, program } = await s.t.run(async (ctx) => {
      const tournament = (await ctx.db.get('tournaments', s.tournamentId))!;
      return { tournament, program: (await ctx.db.get('programs', tournament.programId))! };
    });
    expect(program.status).toBe('published');
    expect(tournament).toMatchObject({
      status: 'published',
      feePercentBps: 500,
      feeFloorCents: 200,
      feeShownToPayer: false,
    });
  });

  test('on a production-like deployment, leagues and seasons publish', async () => {
    setFeeSettings();
    const s = await setup();
    await expect(
      s.adminA.mutation(api.leagues.publish, { leagueId: s.leagueId }),
    ).resolves.toBeNull();
    await expect(
      s.adminA.mutation(api.seasons.publish, { seasonId: s.seasonId }),
    ).resolves.toBeNull();
    const { league, season } = await s.t.run(async (ctx) => ({
      league: (await ctx.db.get('leagues', s.leagueId))!,
      season: (await ctx.db.get('seasons', s.seasonId))!,
    }));
    expect([league.status, season.status]).toEqual(['published', 'published']);
  });

  test('on a production-like deployment, an organizer still creates a tournament, adds a camp session, and schedules training classes', async () => {
    const s = await setup();
    const { tournamentId } = await s.adminA.mutation(api.tournaments.create, {
      organizationId: s.organizationA,
      name: 'Spring Doubles Classic',
      slug: 'spring-doubles-classic',
      sport: 'beachVolleyball',
      locationIds: [s.alpha],
      gender: 'coed',
      playersPerSide: 2,
      level: 'open',
      ageGroup: 'adult',
      startDate: '2027-04-16',
      endDate: '2027-04-17',
      registrationDeadline: '2027-04-09',
      maximumTeams: 8,
    });
    expect(tournamentId).toBeDefined();
    await expect(
      s.adminA.mutation(api.campSessions.add, {
        campId: s.campWithoutSession,
        ...SESSION,
      }),
    ).resolves.toHaveProperty('campSessionId');
    await expect(
      s.adminA.mutation(api.trainingClasses.schedule, {
        trainingId: s.trainingWithoutClasses,
        ...PATTERN,
      }),
    ).resolves.toEqual({ classCount: 3 });
  });
});

describe('programs.publishableTypes', () => {
  test('answers leagues and tournaments on a production-like deployment', async () => {
    const s = await setup();
    expect(await s.adminA.query(api.programs.publishableTypes, {})).toEqual(PRODUCTION_TYPES);
  });

  test('answers every type under IS_TEST', async () => {
    vi.stubEnv('IS_TEST', 'true');
    const s = await setup();
    expect(await s.adminA.query(api.programs.publishableTypes, {})).toEqual(ALL_TYPES);
  });

  test('answers every type on a preview or staging deployment', async () => {
    openEveryType();
    const s = await setup();
    expect(await s.stranger.query(api.programs.publishableTypes, {})).toEqual(ALL_TYPES);
  });

  test('answers a signed-in caller of another organization, or of none, the same', async () => {
    const s = await setup();
    expect(await s.adminB.query(api.programs.publishableTypes, {})).toEqual(PRODUCTION_TYPES);
    expect(await s.stranger.query(api.programs.publishableTypes, {})).toEqual(PRODUCTION_TYPES);
  });

  test('refuses a signed-out caller', async () => {
    const s = await setup();
    await expect(s.t.query(api.programs.publishableTypes, {})).rejects.toThrow(/Sign in required/);
    await expect(
      s.t.withIdentity(identity('ghost')).query(api.programs.publishableTypes, {}),
    ).rejects.toThrow(/Sign in required/);
  });
});
