/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { BACKFILL_TEAM_COUNT_SCAN_LIMIT } from './lib/rosterWrites';
import { BACKFILL_SCAN_LIMIT, defaultDivision, insertTenant } from './lib/tenantWrites';
import { BATCH_SIZE } from './releaseBackfill';
import schema from './schema';
import {
  insertCampProgram,
  insertLeagueWithProgram,
  insertTournamentProgram,
  insertTrainingProgram,
  modules,
  leagueRequiredFields,
  organizationRequiredFields,
} from './test.setup';

type T = ReturnType<typeof setup>;

function setup() {
  return convexTest(schema, modules);
}

const ZERO = {
  leagues: 0,
  teamCounts: 0,
  waitlistCounts: 0,
  pendingInviteCounts: 0,
  campFields: 0,
  trainingFields: 0,
  programFields: 0,
};

beforeEach(() => {
  // A production deployment has no preview origin pattern, and the backfill must still run there.
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const SEASON = {
  startDate: '2030-06-01',
  endDate: '2030-08-01',
  registrationDeadline: '2030-05-01',
  playersPerSide: 6,
  minimumRosterSize: 6,
};

async function insertTenantWithLegacyLeagues(
  t: T,
  slug: string,
  shape: { published?: number; draft?: number } = {},
) {
  return t.run(async (ctx) => {
    const organizationId = await ctx.db.insert('organizations', {
      ...organizationRequiredFields(`Org ${slug}`),
      name: `Org ${slug}`,
      slug,
    });
    const locationIds: Id<'locations'>[] = [];
    for (const name of ['Alpha Field', 'Beta Field']) {
      locationIds.push(
        await ctx.db.insert('locations', {
          organizationId,
          name,
          address: '1 Main St',
          sortName: name.toLowerCase(),
        }),
      );
    }
    const leagueIds: Id<'leagues'>[] = [];
    const league = async (name: string, status: 'draft' | 'published') =>
      insertLeagueWithProgram(ctx, {
        ...leagueRequiredFields('soccer', name),
        organizationId,
        name,
        sortName: name.toLowerCase(),
        slug: name.toLowerCase().replaceAll(' ', '-'),
        sport: 'soccer',
        locationIds,
        status,
      });
    for (let i = 0; i < (shape.published ?? 0); i++) {
      leagueIds.push(await league(`Published ${i}`, 'published'));
    }
    for (let i = 0; i < (shape.draft ?? 0); i++)
      leagueIds.push(await league(`Draft ${i}`, 'draft'));
    return { organizationId, locationIds, leagueIds };
  });
}

async function insertLegacySeasonWithTeams(
  t: T,
  tenant: { organizationId: Id<'organizations'>; leagueIds: Id<'leagues'>[] },
  shape: { status: 'draft' | 'published'; teams: number; waiting: number },
) {
  return t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      authUserId: `u-${Math.random()}`,
      name: 'U',
      adultConfirmedAt: 1,
    });
    const seasonId = await ctx.db.insert('seasons', {
      organizationId: tenant.organizationId,
      leagueId: tenant.leagueIds[0],
      name: `Season ${Math.random()}`,
      slug: `season-${Math.random()}`.replace('0.', ''),
      status: shape.status,
      sport: 'soccer',
      ...SEASON,
    });
    const teamIds: Id<'teams'>[] = [];
    for (let i = 0; i < shape.teams; i++) {
      teamIds.push(
        await ctx.db.insert('teams', {
          organizationId: tenant.organizationId,
          leagueId: tenant.leagueIds[0],
          seasonId,
          name: `Team ${i}`,
          sortName: `team ${i}`,
          captainUserId: userId,
          rosterCount: 0,
          createdAt: 1,
        }),
      );
    }
    for (let i = 0; i < shape.waiting; i++) {
      await ctx.db.insert('waitlistEntries', {
        organizationId: tenant.organizationId,
        seasonId,
        userId,
        teamName: `Waiting ${i}`,
        sortName: `waiting ${i}`,
        status: 'waiting',
        requestedAt: 1,
      });
    }
    return { seasonId, teamIds };
  });
}

async function snapshot(t: T) {
  return t.run(async (ctx) => ({
    organizations: await ctx.db.query('organizations').collect(),
    locations: await ctx.db.query('locations').collect(),
    leagues: await ctx.db.query('leagues').collect(),
    programs: await ctx.db.query('programs').collect(),
    seasons: await ctx.db.query('seasons').collect(),
    teams: await ctx.db.query('teams').collect(),
    sportLocations: await ctx.db.query('sportLocations').collect(),
  }));
}

describe('the release backfill', () => {
  test('is not part of the public api', () => {
    expectTypeOf(api).not.toHaveProperty('releaseBackfill');
  });

  test('sets the published season count of a league, the counts of a season, and the pending invite count of a team written before they were kept', async () => {
    const t = setup();
    const tenant = await insertTenantWithLegacyLeagues(t, 'legacy', { published: 2, draft: 1 });
    const full = await insertLegacySeasonWithTeams(t, tenant, {
      status: 'published',
      teams: 3,
      waiting: 2,
    });
    await insertLegacySeasonWithTeams(t, tenant, { status: 'draft', teams: 0, waiting: 0 });

    const result = await t.action(internal.releaseBackfill.run, {});

    expect(result.backfilled).toEqual({
      ...ZERO,
      leagues: 3,
      teamCounts: 2,
      waitlistCounts: 2,
      pendingInviteCounts: 3,
    });
    const after = await t.run(async (ctx) => ({
      leagues: await ctx.db.query('leagues').collect(),
      season: (await ctx.db.get('seasons', full.seasonId))!,
      teams: await ctx.db.query('teams').collect(),
    }));
    const [leagueWithSeasons] = tenant.leagueIds;
    const byId = new Map(after.leagues.map((league) => [league._id, league]));
    expect(byId.get(leagueWithSeasons)).toMatchObject({ publishedSeasonCount: 1 });
    expect(after.leagues.filter((league) => league.publishedSeasonCount === 0)).toHaveLength(2);
    expect(after.season).toMatchObject({ teamCount: 3, waitlistCount: 2 });
    expect(after.teams.every((team) => team.pendingInviteCount === 0)).toBe(true);
  });

  test('sets the status, sport, and last session end of a camp written before they were kept, and not a camp that has them', async () => {
    const t = setup();
    const { legacy, current } = await t.run(async (ctx) => {
      const organizationId = await insertTenant(ctx, {
        organization: { name: 'Camp Org', slug: 'camp-org' },
        locations: [],
        leagues: [],
      });
      const camp = async (slug: string, status: 'draft' | 'published') => {
        const programId = await insertCampProgram(ctx, organizationId, slug, slug);
        await ctx.db.patch('programs', programId, { status });
        return ctx.db.insert('camps', {
          programId,
          organizationId,
          minimumAge: 9,
          maximumAge: 14,
        });
      };
      const legacy = await camp('legacy', 'published');
      const current = await camp('current', 'draft');
      for (const [name, startDate, endDate] of [
        ['Week 1', '2030-07-01', '2030-07-05'],
        ['Week 2', '2030-07-08', '2030-07-12'],
      ]) {
        await ctx.db.insert('campSessions', {
          campId: legacy,
          organizationId,
          name,
          startDate,
          endDate,
          places: 10,
          registrationDeadline: startDate,
          registeredCount: 0,
        });
      }
      await ctx.db.patch('camps', current, { status: 'draft', sport: 'beachVolleyball' });
      return { legacy, current };
    });

    const first = await t.action(internal.releaseBackfill.run, {});
    expect(first.backfilled.campFields).toBe(1);
    const rows = await t.run(async (ctx) => [
      await ctx.db.get('camps', legacy),
      await ctx.db.get('camps', current),
    ]);
    expect(rows[0]).toMatchObject({
      status: 'published',
      sport: 'soccer',
      lastSessionEndDate: '2030-07-12',
      sessionCount: 2,
    });
    expect(rows[1]).toMatchObject({ status: 'draft', sport: 'beachVolleyball' });
    expect(rows[1]).not.toHaveProperty('lastSessionEndDate');
    expect((await t.action(internal.releaseBackfill.run, {})).backfilled.campFields).toBe(0);
  });

  test('fills the camps of several batches, and a second run leaves every row as the first left it', async () => {
    const t = setup();
    const camps = BATCH_SIZE.camps * 2 + 5;
    await t.run(async (ctx) => {
      const organizationId = await insertTenant(ctx, {
        organization: { name: 'Many Camps', slug: 'many-camps' },
        locations: [],
        leagues: [],
      });
      for (let i = 0; i < camps; i++) {
        const programId = await insertCampProgram(ctx, organizationId, `Camp ${i}`, `camp-${i}`);
        await ctx.db.patch('programs', programId, { status: 'published' });
        const campId = await ctx.db.insert('camps', {
          programId,
          organizationId,
          minimumAge: 9,
          maximumAge: 14,
        });
        await ctx.db.insert('campSessions', {
          campId,
          organizationId,
          name: 'Week 1',
          startDate: '2030-07-01',
          endDate: `2030-08-${String((i % 28) + 1).padStart(2, '0')}`,
          places: 10,
          registrationDeadline: '2030-06-30',
          registeredCount: 0,
        });
      }
    });

    expect((await t.action(internal.releaseBackfill.run, {})).backfilled.campFields).toBe(camps);
    const snapshot = () => t.run(async (ctx) => ctx.db.query('camps').collect());
    const first = await snapshot();
    expect(
      first.every((camp) => camp.status === 'published' && camp.lastSessionEndDate !== undefined),
    ).toBe(true);
    expect((await t.action(internal.releaseBackfill.run, {})).backfilled.campFields).toBe(0);
    expect(await snapshot()).toEqual(first);
  });

  test('sets the status, sport, and last class date of a training program written before they were kept, and a second run changes none', async () => {
    const t = setup();
    const { legacy, current } = await t.run(async (ctx) => {
      const organizationId = await insertTenant(ctx, {
        organization: { name: 'Org', slug: 'org' },
        locations: [],
        leagues: [],
      });
      const training = async (slug: string, status: 'draft' | 'published') => {
        const programId = await insertTrainingProgram(ctx, organizationId, slug, slug);
        await ctx.db.patch('programs', programId, { status, sport: 'soccer' });
        return ctx.db.insert('trainings', { programId, organizationId, coachName: 'Dana Ruiz' });
      };
      const legacy = await training('legacy', 'published');
      const current = await training('current', 'draft');
      for (const [date, status] of [
        ['2030-07-02', 'scheduled'],
        ['2030-07-09', 'scheduled'],
        ['2030-07-16', 'cancelled'],
      ] as const) {
        await ctx.db.insert('trainingClasses', {
          trainingId: legacy,
          organizationId,
          date,
          startTime: '18:00',
          endTime: '19:00',
          places: 10,
          registeredCount: 0,
          status,
        });
      }
      await ctx.db.patch('trainings', current, { status: 'draft', sport: 'soccer' });
      return { legacy, current };
    });

    expect((await t.action(internal.releaseBackfill.run, {})).backfilled.trainingFields).toBe(1);
    const rows = await t.run(async (ctx) => [
      await ctx.db.get('trainings', legacy),
      await ctx.db.get('trainings', current),
    ]);
    expect(rows[0]).toMatchObject({
      status: 'published',
      sport: 'soccer',
      lastClassDate: '2030-07-09',
    });
    expect(rows[1]).toMatchObject({ status: 'draft', sport: 'soccer' });
    expect(rows[1]).not.toHaveProperty('lastClassDate');
    expect((await t.action(internal.releaseBackfill.run, {})).backfilled.trainingFields).toBe(0);
  });

  test('fills the training programs of several batches, and a second run leaves every row as the first left it', async () => {
    const t = setup();
    const count = BATCH_SIZE.trainings * 2 + 5;
    await t.run(async (ctx) => {
      const organizationId = await insertTenant(ctx, {
        organization: { name: 'Many Trainings', slug: 'many-trainings' },
        locations: [],
        leagues: [],
      });
      for (let i = 0; i < count; i++) {
        const programId = await insertTrainingProgram(
          ctx,
          organizationId,
          `Training ${i}`,
          `training-${i}`,
        );
        await ctx.db.patch('programs', programId, { status: 'published' });
        const trainingId = await ctx.db.insert('trainings', {
          programId,
          organizationId,
          coachName: 'Dana Ruiz',
        });
        await ctx.db.insert('trainingClasses', {
          trainingId,
          organizationId,
          date: `2030-08-${String((i % 28) + 1).padStart(2, '0')}`,
          startTime: '18:00',
          endTime: '19:00',
          places: 10,
          registeredCount: 0,
          status: 'scheduled',
        });
      }
    });

    expect((await t.action(internal.releaseBackfill.run, {})).backfilled.trainingFields).toBe(
      count,
    );
    const snapshot = () => t.run(async (ctx) => ctx.db.query('trainings').collect());
    const first = await snapshot();
    expect(
      first.every((row) => row.status === 'published' && row.lastClassDate !== undefined),
    ).toBe(true);
    expect((await t.action(internal.releaseBackfill.run, {})).backfilled.trainingFields).toBe(0);
    expect(await snapshot()).toEqual(first);
  });

  describe('the programs phase', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    // A program written by a release that did not keep `endDate` and `current`.
    async function insertLegacyPrograms(t: T) {
      return t.run(async (ctx) => {
        const organizationId = await insertTenant(ctx, {
          organization: { name: 'Org', slug: 'org' },
          locations: [],
          leagues: [
            {
              name: 'Coed 7s',
              sport: 'soccer',
              locations: [],
              division: defaultDivision('soccer'),
            },
          ],
        });
        const typed = { organizationId, status: 'published', sport: 'soccer' } as const;
        const tournament = async (slug: string, endDate: string) => {
          const programId = await insertTournamentProgram(ctx, organizationId, slug, slug);
          await ctx.db.insert('tournaments', {
            ...typed,
            programId,
            startDate: endDate,
            endDate,
            registrationDeadline: endDate,
            maximumTeams: 8,
            minimumRosterSize: 7,
            structure: 'bracket',
            bracketType: 'single',
          });
          return programId;
        };
        const camp = async (slug: string, lastSessionEndDate: string | undefined) => {
          const programId = await insertCampProgram(ctx, organizationId, slug, slug);
          await ctx.db.insert('camps', {
            ...typed,
            programId,
            minimumAge: 9,
            maximumAge: 14,
            ...(lastSessionEndDate !== undefined && { lastSessionEndDate }),
          });
          return programId;
        };
        const programIds = {
          ending: await tournament('ending', '2030-06-01'),
          ended: await tournament('ended', '2030-05-31'),
          camp: await camp('camp', '2030-07-12'),
          emptyCamp: await camp('empty-camp', undefined),
          orphan: await insertCampProgram(ctx, organizationId, 'orphan', 'orphan'),
          training: await insertTrainingProgram(ctx, organizationId, 'training', 'training'),
        };
        const trainingId = await ctx.db.insert('trainings', {
          ...typed,
          programId: programIds.training,
          coachName: 'Dana Ruiz',
        });
        await ctx.db.insert('trainingClasses', {
          trainingId,
          organizationId,
          date: '2030-06-20',
          startTime: '18:00',
          endTime: '19:00',
          places: 10,
          registeredCount: 0,
          status: 'scheduled',
        });
        const league = (await ctx.db.query('leagues').first())!.programId;
        for (const id of [...Object.values(programIds), league]) {
          await ctx.db.patch('programs', id, { endDate: undefined, current: undefined });
        }
        return { ...programIds, league };
      });
    }

    test('sets endDate and current on every program from its type row, and a second run changes nothing', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2030-06-01T12:00:00Z') });
      const t = setup();
      const ids = await insertLegacyPrograms(t);
      const read = () =>
        t.run(async (ctx) => {
          const rows: Record<string, unknown> = {};
          for (const [name, id] of Object.entries(ids)) {
            const { endDate, current } = (await ctx.db.get('programs', id))!;
            rows[name] = { endDate, current };
          }
          return rows;
        });

      const first = await t.action(internal.releaseBackfill.run, {});
      // The trainings pass has already set the training program's.
      expect(first.backfilled.programFields).toBe(Object.keys(ids).length - 1);
      expect(await read()).toEqual({
        ending: { endDate: '2030-06-01', current: true },
        ended: { endDate: '2030-05-31', current: false },
        camp: { endDate: '2030-07-12', current: true },
        emptyCamp: { endDate: undefined, current: false },
        orphan: { endDate: undefined, current: false },
        training: { endDate: '2030-06-20', current: true },
        league: { endDate: undefined, current: true },
      });
      const rows = await t.run((ctx) => ctx.db.query('programs').collect());
      expect((await t.action(internal.releaseBackfill.run, {})).backfilled.programFields).toBe(0);
      expect(await t.run((ctx) => ctx.db.query('programs').collect())).toEqual(rows);
    });

    test('fills the programs of several batches', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2030-06-01T12:00:00Z') });
      const t = setup();
      const count = BATCH_SIZE.programs * 2 + 5;
      await t.run(async (ctx) => {
        const organizationId = await insertTenant(ctx, {
          organization: { name: 'Many', slug: 'many' },
          locations: [],
          leagues: [],
        });
        for (let i = 0; i < count; i++) {
          const programId = await insertTournamentProgram(ctx, organizationId, `T ${i}`, `t-${i}`);
          await ctx.db.insert('tournaments', {
            programId,
            organizationId,
            status: 'published',
            sport: 'soccer',
            startDate: '2030-06-02',
            endDate: '2030-06-02',
            registrationDeadline: '2030-06-01',
            maximumTeams: 8,
            minimumRosterSize: 7,
            structure: 'bracket',
            bracketType: 'single',
          });
          await ctx.db.patch('programs', programId, { endDate: undefined, current: undefined });
        }
      });
      expect((await t.action(internal.releaseBackfill.run, {})).backfilled.programFields).toBe(
        count,
      );
      const rows = await t.run((ctx) => ctx.db.query('programs').collect());
      expect(rows.every((row) => row.current === true && row.endDate === '2030-06-02')).toBe(true);
    });
  });

  test('reports only the counts of the fields it still sets on an empty deployment', async () => {
    const t = setup();

    const result = await t.action(internal.releaseBackfill.run, {});

    expect(result.backfilled).toEqual(ZERO);
    for (const removed of [
      'locations',
      'organizations',
      'staffCounts',
      'staffInviteCounts',
      'draftLeagueCounts',
      'seasonSports',
    ]) {
      expect(result.backfilled, removed).not.toHaveProperty(removed);
    }
  });

  test('runs on a deployment that is not a preview or staging one', async () => {
    const t = setup();
    await insertTenantWithLegacyLeagues(t, 'prod-like', { published: 1 });
    await expect(t.action(internal.releaseBackfill.run, {})).resolves.toMatchObject({
      backfilled: { leagues: 1 },
    });
  });

  test('changes nothing on a second run', async () => {
    const t = setup();
    const tenant = await insertTenantWithLegacyLeagues(t, 'again', { published: 2, draft: 1 });
    await insertLegacySeasonWithTeams(t, tenant, { status: 'published', teams: 2, waiting: 1 });
    await t.action(internal.releaseBackfill.run, {});
    const before = await snapshot(t);

    const second = await t.action(internal.releaseBackfill.run, {});

    expect(second.backfilled).toEqual(ZERO);
    expect(await snapshot(t)).toEqual(before);
  });

  test('leaves a published season count that is already set alone', async () => {
    const t = setup();
    const { leagueIds } = await insertTenantWithLegacyLeagues(t, 'partial', { published: 2 });
    await t.run((ctx) => ctx.db.patch('leagues', leagueIds[0], { publishedSeasonCount: 99 }));

    const result = await t.action(internal.releaseBackfill.run, {});

    expect(result.backfilled.leagues).toBe(1);
    const leagues = await t.run((ctx) =>
      Promise.all(leagueIds.map((id) => ctx.db.get('leagues', id))),
    );
    expect(leagues.map((league) => league?.publishedSeasonCount)).toEqual([99, 0]);
  });

  test('picks up where an interrupted run stopped', async () => {
    const t = setup();
    const tenant = await insertTenantWithLegacyLeagues(t, 'interrupted', { published: 1 });
    await insertLegacySeasonWithTeams(t, tenant, { status: 'published', teams: 1, waiting: 0 });
    const firstBatch = await t.mutation(internal.releaseBackfill.backfillBatch, {
      phase: 'leagues',
      cursor: null,
    });
    expect(firstBatch.backfilled.leagues).toBe(1);

    const result = await t.action(internal.releaseBackfill.run, {});

    expect(result.backfilled.leagues).toBe(0);
    expect(result.backfilled).toMatchObject({ teamCounts: 1 });
  });

  describe('batching', () => {
    test('a batch of rows that each recount to the scan limit stays inside the documents one transaction may read', () => {
      const readLimit = 16_384;
      const tablesCountedPerRow = { seasons: 2, leagues: 1, teams: 0 };
      const leagueReadsPerRow = { seasons: 1 };
      for (const [phase, tables] of Object.entries(tablesCountedPerRow)) {
        const leagueReads = leagueReadsPerRow[phase as keyof typeof leagueReadsPerRow] ?? 0;
        const rowsRead =
          BATCH_SIZE[phase as keyof typeof BATCH_SIZE] *
          (1 + leagueReads + tables * (BACKFILL_SCAN_LIMIT - 1));
        expect(rowsRead, phase).toBeLessThanOrEqual(readLimit);
      }
    });

    test('a batch handles at most its batch size and returns a cursor for the rest', async () => {
      const t = setup();
      await insertTenantWithLegacyLeagues(t, 'many', { published: BATCH_SIZE.leagues + 1 });

      const first = await t.mutation(internal.releaseBackfill.backfillBatch, {
        phase: 'leagues',
        cursor: null,
      });
      expect(first.isDone).toBe(false);
      expect(first.backfilled.leagues).toBe(BATCH_SIZE.leagues);

      const second = await t.mutation(internal.releaseBackfill.backfillBatch, {
        phase: 'leagues',
        cursor: first.continueCursor,
      });
      expect(second.backfilled.leagues).toBe(1);
      expect(second.isDone).toBe(true);
    });

    test('a run covers more rows than one batch holds, in every phase', async () => {
      const t = setup();
      const leagues = BATCH_SIZE.leagues * 2 + 1;
      const tenant = await insertTenantWithLegacyLeagues(t, 'bulk', { published: leagues });
      const seasons = BATCH_SIZE.seasons + 1;
      for (let i = 0; i < seasons; i++) {
        await insertLegacySeasonWithTeams(t, tenant, { status: 'draft', teams: 1, waiting: 1 });
      }

      const result = await t.action(internal.releaseBackfill.run, {});

      expect(result.backfilled.leagues).toBe(leagues);
      expect(result.backfilled.teamCounts).toBe(seasons);
      expect(result.backfilled.waitlistCounts).toBe(seasons);
      expect(result.backfilled.pendingInviteCounts).toBe(seasons);
      expect(result.batches).toBeGreaterThan(5);
    });

    test('a league with as many published seasons as the scan limit fails the run and keeps its count unset', async () => {
      const t = setup();
      const { leagueIds } = await insertTenantWithLegacyLeagues(t, 'big-league', { published: 1 });
      await t.run(async (ctx) => {
        const league = (await ctx.db.get('leagues', leagueIds[0]))!;
        for (let i = 0; i < BACKFILL_SCAN_LIMIT; i++) {
          await ctx.db.insert('seasons', {
            organizationId: league.organizationId,
            leagueId: league._id,
            name: `Season ${i}`,
            slug: `season-${i}`,
            status: 'published',
            sport: 'soccer',
            teamCount: 0,
            waitlistCount: 0,
            ...SEASON,
          });
        }
      });

      await expect(t.action(internal.releaseBackfill.run, {})).rejects.toThrow(/scan limit/);
      const league = await t.run((ctx) => ctx.db.get('leagues', leagueIds[0]));
      expect(league?.publishedSeasonCount).toBeUndefined();
    });

    test.each([
      { counted: 'teams', shape: { teams: BACKFILL_TEAM_COUNT_SCAN_LIMIT, waiting: 0 } },
      { counted: 'waiting entries', shape: { teams: 0, waiting: BACKFILL_TEAM_COUNT_SCAN_LIMIT } },
    ])(
      'a season with as many $counted as the scan limit fails the run and keeps its counter unset',
      async ({ shape }) => {
        const t = setup();
        const tenant = await insertTenantWithLegacyLeagues(t, 'big-season', { published: 1 });
        const { seasonId } = await insertLegacySeasonWithTeams(t, tenant, {
          status: 'draft',
          ...shape,
        });

        await expect(t.action(internal.releaseBackfill.run, {})).rejects.toThrow(/scan limit/);
        const season = await t.run((ctx) => ctx.db.get('seasons', seasonId));
        expect(season?.teamCount).toBeUndefined();
        expect(season?.waitlistCount).toBeUndefined();
      },
    );
  });
});
