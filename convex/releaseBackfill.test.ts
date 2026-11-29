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
  organizationListFields,
} from './test.setup';

type T = ReturnType<typeof setup>;

function setup() {
  return convexTest(schema, modules);
}

const ZERO = {
  locations: 0,
  leagues: 0,
  organizations: 0,
  staffCounts: 0,
  staffInviteCounts: 0,
  draftLeagueCounts: 0,
  teamCounts: 0,
  waitlistCounts: 0,
  pendingInviteCounts: 0,
  seasonSports: 0,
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

async function insertTenantWithoutCounters(
  t: T,
  slug: string,
  shape: { published?: number; draft?: number; unstatused?: number } = {},
) {
  return t.run(async (ctx) => {
    const organizationId = await ctx.db.insert('organizations', {
      ...organizationListFields(`Org ${slug}`),
      name: `Org ${slug}`,
      slug,
    });
    const locationIds: Id<'locations'>[] = [];
    for (const name of ['Alpha Field', 'Beta Field']) {
      locationIds.push(
        await ctx.db.insert('locations', { organizationId, name, address: '1 Main St' }),
      );
    }
    const leagueIds: Id<'leagues'>[] = [];
    const league = async (name: string, status?: 'draft' | 'published') =>
      insertLeagueWithProgram(ctx, {
        ...leagueRequiredFields('soccer', name),
        organizationId,
        name,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        sport: 'soccer',
        locationIds,
        ...(status !== undefined && { status }),
      });
    for (let i = 0; i < (shape.published ?? 0); i++) {
      leagueIds.push(await league(`Published ${i}`, 'published'));
    }
    for (let i = 0; i < (shape.draft ?? 0); i++)
      leagueIds.push(await league(`Draft ${i}`, 'draft'));
    for (let i = 0; i < (shape.unstatused ?? 0); i++) leagueIds.push(await league(`Old ${i}`));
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

async function insertStaffAndInvites(
  t: T,
  organizationId: Id<'organizations'>,
  shape: { staff: number; pending: number; revoked: number },
) {
  await t.run(async (ctx) => {
    for (let i = 0; i < shape.staff; i++) {
      const userId = await ctx.db.insert('users', {
        authUserId: `staff-${organizationId}-${i}`,
        name: 'S',
        adultConfirmedAt: 1,
      });
      await ctx.db.insert('memberships', {
        userId,
        organizationId,
        role: 'orgAdmin',
        leagueIds: [],
      });
    }
    const invite = (status: 'pending' | 'revoked', i: number) =>
      ctx.db.insert('invites', {
        organizationId,
        email: `${status}-${i}@example.test`,
        role: 'leagueOrganizer',
        leagueIds: [],
        tokenHash: `${status}-${organizationId}-${i}`,
        expiresAt: 9_999_999_999_999,
        status,
      });
    for (let i = 0; i < shape.pending; i++) await invite('pending', i);
    for (let i = 0; i < shape.revoked; i++) await invite('revoked', i);
  });
}

async function expectCountersUnset(t: T, organizationId: Id<'organizations'>) {
  const organization = await t.run((ctx) => ctx.db.get('organizations', organizationId));
  expect(organization?.leagueCount).toBeUndefined();
  expect(organization?.locationCount).toBeUndefined();
  expect(organization?.sportLeagueCounts).toBeUndefined();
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

  test('sets every counter on rows written before the counters existed', async () => {
    const t = setup();
    const tenant = await insertTenantWithoutCounters(t, 'legacy', {
      published: 2,
      draft: 1,
      unstatused: 1,
    });
    await insertStaffAndInvites(t, tenant.organizationId, { staff: 3, pending: 2, revoked: 1 });
    const full = await insertLegacySeasonWithTeams(t, tenant, {
      status: 'published',
      teams: 3,
      waiting: 2,
    });
    await insertLegacySeasonWithTeams(t, tenant, { status: 'draft', teams: 0, waiting: 0 });

    const result = await t.action(internal.releaseBackfill.run, {});

    expect(result.backfilled).toEqual({
      ...ZERO,
      locations: 2,
      leagues: 4,
      organizations: 1,
      staffCounts: 1,
      staffInviteCounts: 1,
      draftLeagueCounts: 1,
      teamCounts: 2,
      waitlistCounts: 2,
      pendingInviteCounts: 3,
      seasonSports: 2,
    });
    const after = await t.run(async (ctx) => ({
      organization: (await ctx.db.get('organizations', tenant.organizationId))!,
      locations: await ctx.db.query('locations').collect(),
      leagues: await ctx.db.query('leagues').collect(),
      season: (await ctx.db.get('seasons', full.seasonId))!,
      teams: await ctx.db.query('teams').collect(),
      sportLocations: await ctx.db.query('sportLocations').collect(),
    }));
    expect(after.organization).toMatchObject({
      leagueCount: 3,
      draftLeagueCount: 1,
      locationCount: 2,
      staffCount: 3,
      pendingInviteCount: 2,
      sportLeagueCounts: { soccer: 3 },
      sportLocationCounts: { soccer: 2 },
    });
    expect(after.sportLocations.map((row) => row.leagueCount)).toEqual([3, 3]);
    expect(after.locations.map((location) => location.sortName).sort()).toEqual([
      'alpha field',
      'beta field',
    ]);
    const [leagueWithSeasons] = tenant.leagueIds;
    const byId = new Map(after.leagues.map((league) => [league._id, league]));
    expect(byId.get(leagueWithSeasons)).toMatchObject({
      status: 'published',
      publishedSeasonCount: 1,
    });
    expect(after.leagues.every((league) => league.sortName === league.name.toLowerCase())).toBe(
      true,
    );
    expect(after.leagues.find((league) => league.name === 'Old 0')?.status).toBe('published');
    expect(after.leagues.find((league) => league.name === 'Draft 0')?.status).toBe('draft');
    expect(after.season).toMatchObject({ teamCount: 3, waitlistCount: 2, sport: 'soccer' });
    expect(after.teams.every((team) => team.pendingInviteCount === 0)).toBe(true);
  });

  describe('the season sport', () => {
    async function insertTwoSportsWithoutSeasonSport(t: T) {
      return t.run(async (ctx) => {
        const organizationId = await insertTenant(ctx, {
          organization: { name: 'Sports Org', slug: 'sports-org' },
          locations: [],
          leagues: [
            {
              name: 'Coed 7s',
              sport: 'soccer',
              locations: [],
              division: defaultDivision('soccer'),
            },
            {
              name: 'Slow Pitch',
              sport: 'softball',
              locations: [],
              division: defaultDivision('softball'),
            },
          ],
        });
        const season = async (leagueSlug: string, slug: string) => {
          const league = (await ctx.db
            .query('leagues')
            .withIndex('by_organizationId_and_slug', (q) =>
              q.eq('organizationId', organizationId).eq('slug', leagueSlug),
            )
            .unique())!;
          return ctx.db.insert('seasons', {
            organizationId,
            leagueId: league._id,
            name: slug,
            slug,
            status: 'published',
            teamCount: 0,
            waitlistCount: 0,
            ...SEASON,
          });
        };
        return {
          organizationId,
          soccer: await season('coed-7s', 'soccer-season'),
          softball: await season('slow-pitch', 'softball-season'),
          other: await season('slow-pitch', 'other-softball-season'),
        };
      });
    }

    test('sets the sport of each season from its league, counts them, and a second run changes no row', async () => {
      const t = setup();
      const ids = await insertTwoSportsWithoutSeasonSport(t);
      const sports = () =>
        t.run(async (ctx) => [
          (await ctx.db.get('seasons', ids.soccer))?.sport,
          (await ctx.db.get('seasons', ids.softball))?.sport,
          (await ctx.db.get('seasons', ids.other))?.sport,
        ]);

      const first = await t.action(internal.releaseBackfill.run, {});

      expect(first.backfilled.seasonSports).toBe(3);
      expect(await sports()).toEqual(['soccer', 'softball', 'softball']);
      const rows = await t.run((ctx) => ctx.db.query('seasons').collect());
      expect((await t.action(internal.releaseBackfill.run, {})).backfilled.seasonSports).toBe(0);
      expect(await t.run((ctx) => ctx.db.query('seasons').collect())).toEqual(rows);
    });

    test('leaves a season that already has a sport alone', async () => {
      const t = setup();
      const ids = await insertTwoSportsWithoutSeasonSport(t);
      await t.run((ctx) => ctx.db.patch('seasons', ids.soccer, { sport: 'softball' }));

      const result = await t.action(internal.releaseBackfill.run, {});

      expect(result.backfilled.seasonSports).toBe(2);
      expect((await t.run((ctx) => ctx.db.get('seasons', ids.soccer)))?.sport).toBe('softball');
    });

    test('fails and names the season when its league is gone, leaving its sport unset', async () => {
      const t = setup();
      const ids = await insertTwoSportsWithoutSeasonSport(t);
      await t.run(async (ctx) => {
        const season = (await ctx.db.get('seasons', ids.softball))!;
        await ctx.db.delete('leagues', season.leagueId);
      });

      await expect(t.action(internal.releaseBackfill.run, {})).rejects.toThrow(
        `Season softball-season (${ids.softball}) has no league`,
      );
      const seasons = await t.run((ctx) => ctx.db.query('seasons').collect());
      expect(seasons.every((season) => season.sport === undefined)).toBe(true);
    });

    test('fills the seasons of several batches', async () => {
      const t = setup();
      const tenant = await insertTenantWithoutCounters(t, 'many-seasons', { published: 1 });
      const count = BATCH_SIZE.seasons * 2 + 1;
      for (let i = 0; i < count; i++) {
        await insertLegacySeasonWithTeams(t, tenant, { status: 'draft', teams: 0, waiting: 0 });
      }

      const result = await t.action(internal.releaseBackfill.run, {});

      expect(result.backfilled.seasonSports).toBe(count);
    });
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

  test('runs on a deployment that is not a preview or staging one', async () => {
    const t = setup();
    await insertTenantWithoutCounters(t, 'prod-like', { published: 1 });
    await expect(t.action(internal.releaseBackfill.run, {})).resolves.toMatchObject({
      backfilled: { organizations: 1 },
    });
  });

  test('changes nothing on a second run', async () => {
    const t = setup();
    const tenant = await insertTenantWithoutCounters(t, 'again', { published: 2, draft: 1 });
    await insertStaffAndInvites(t, tenant.organizationId, { staff: 2, pending: 1, revoked: 0 });
    await insertLegacySeasonWithTeams(t, tenant, { status: 'published', teams: 2, waiting: 1 });
    await t.action(internal.releaseBackfill.run, {});
    const before = await snapshot(t);

    const second = await t.action(internal.releaseBackfill.run, {});

    expect(second.backfilled).toEqual(ZERO);
    expect(await snapshot(t)).toEqual(before);
  });

  test('leaves a counter that is already set alone and sets the ones that are not', async () => {
    const t = setup();
    const tenant = await insertTenantWithoutCounters(t, 'partial', { published: 1, draft: 1 });
    await insertStaffAndInvites(t, tenant.organizationId, { staff: 2, pending: 1, revoked: 0 });
    await t.run(async (ctx) => {
      await ctx.db.patch('organizations', tenant.organizationId, {
        leagueCount: 99,
        locationCount: 98,
        sportLeagueCounts: { soccer: 97 },
        sportLocationCounts: { soccer: 96 },
        staffCount: 95,
      });
    });

    await t.action(internal.releaseBackfill.run, {});

    const organization = await t.run((ctx) => ctx.db.get('organizations', tenant.organizationId));
    expect(organization).toMatchObject({
      leagueCount: 99,
      locationCount: 98,
      sportLeagueCounts: { soccer: 97 },
      sportLocationCounts: { soccer: 96 },
      staffCount: 95,
      draftLeagueCount: 1,
      pendingInviteCount: 1,
    });
  });

  test('picks up where an interrupted run stopped', async () => {
    const t = setup();
    const tenant = await insertTenantWithoutCounters(t, 'interrupted', { published: 1 });
    await insertLegacySeasonWithTeams(t, tenant, { status: 'published', teams: 1, waiting: 0 });
    const firstBatch = await t.mutation(internal.releaseBackfill.backfillBatch, {
      phase: 'locations',
      cursor: null,
    });
    expect(firstBatch.backfilled.locations).toBe(2);

    const result = await t.action(internal.releaseBackfill.run, {});

    expect(result.backfilled.locations).toBe(0);
    expect(result.backfilled).toMatchObject({ leagues: 1, organizations: 1, teamCounts: 1 });
  });

  describe('batching', () => {
    test('a batch of rows that each recount to the scan limit stays inside the documents one transaction may read', () => {
      const readLimit = 16_384;
      const tablesCountedPerRow = {
        organizations: 6,
        seasons: 2,
        leagues: 1,
        locations: 0,
        teams: 0,
      };
      // A season also reads its league.
      const otherReadsPerRow = { seasons: 1 };
      for (const [phase, tables] of Object.entries(tablesCountedPerRow)) {
        const others = otherReadsPerRow[phase as keyof typeof otherReadsPerRow] ?? 0;
        const rowsRead =
          BATCH_SIZE[phase as keyof typeof BATCH_SIZE] *
          (1 + others + tables * (BACKFILL_SCAN_LIMIT - 1));
        expect(rowsRead, phase).toBeLessThanOrEqual(readLimit);
      }
    });

    test('a batch handles at most its batch size and returns a cursor for the rest', async () => {
      const t = setup();
      const count = BATCH_SIZE.organizations + 1;
      for (let i = 0; i < count; i++)
        await insertTenantWithoutCounters(t, `many-${i}`, { published: 1 });

      const first = await t.mutation(internal.releaseBackfill.backfillBatch, {
        phase: 'organizations',
        cursor: null,
      });
      expect(first.isDone).toBe(false);
      expect(first.backfilled.organizations).toBe(BATCH_SIZE.organizations);

      const second = await t.mutation(internal.releaseBackfill.backfillBatch, {
        phase: 'organizations',
        cursor: first.continueCursor,
      });
      expect(second.backfilled.organizations).toBe(1);
      expect(second.isDone).toBe(true);
    });

    test('a run covers more rows than one batch holds, in every phase', async () => {
      const t = setup();
      const organizations = BATCH_SIZE.organizations * 2 + 1;
      const tenants = [];
      for (let i = 0; i < organizations; i++) {
        tenants.push(await insertTenantWithoutCounters(t, `bulk-${i}`, { published: 1, draft: 1 }));
      }
      const first = tenants[0];
      const seasons = BATCH_SIZE.seasons + 1;
      for (let i = 0; i < seasons; i++) {
        await insertLegacySeasonWithTeams(t, first, { status: 'draft', teams: 1, waiting: 1 });
      }
      await t.run(async (ctx) => {
        for (let i = 0; i < BATCH_SIZE.locations + 1; i++) {
          await ctx.db.insert('locations', {
            organizationId: first.organizationId,
            name: `Extra ${i}`,
            address: '2 Main St',
          });
        }
      });

      const result = await t.action(internal.releaseBackfill.run, {});

      expect(result.backfilled.organizations).toBe(organizations);
      expect(result.backfilled.draftLeagueCounts).toBe(organizations);
      expect(result.backfilled.leagues).toBe(organizations * 2);
      expect(result.backfilled.locations).toBe(organizations * 2 + BATCH_SIZE.locations + 1);
      expect(result.backfilled.teamCounts).toBe(seasons);
      expect(result.backfilled.waitlistCounts).toBe(seasons);
      expect(result.backfilled.pendingInviteCounts).toBe(seasons);
      expect(result.batches).toBeGreaterThan(5);
      const unset = await t.run(async (ctx) => {
        const rows = await ctx.db.query('organizations').collect();
        return rows.filter(
          (organization) =>
            organization.leagueCount === undefined ||
            organization.draftLeagueCount === undefined ||
            organization.staffCount === undefined ||
            organization.pendingInviteCount === undefined,
        ).length;
      });
      expect(unset).toBe(0);
    });

    test('an organization with as many locations as the scan limit fails the run and keeps its counters unset', async () => {
      const t = setup();
      const { organizationId } = await insertTenantWithoutCounters(t, 'many-locations', {
        published: 1,
      });
      await t.run(async (ctx) => {
        for (let i = 0; i < BACKFILL_SCAN_LIMIT; i++) {
          await ctx.db.insert('locations', {
            organizationId,
            name: `Field ${i}`,
            address: '3 Main St',
          });
        }
      });

      await expect(t.action(internal.releaseBackfill.run, {})).rejects.toThrow(
        /cannot be recounted in one change/,
      );
      await expectCountersUnset(t, organizationId);
    });

    test('an organization with as many leagues as the scan limit fails the run and keeps its counters unset', async () => {
      const t = setup();
      const { organizationId } = await insertTenantWithoutCounters(t, 'many-leagues');
      await t.run(async (ctx) => {
        for (let i = 0; i < BACKFILL_SCAN_LIMIT; i++) {
          await insertLeagueWithProgram(ctx, {
            ...leagueRequiredFields('soccer', `League ${i}`),
            organizationId,
            name: `League ${i}`,
            slug: `league-${i}`,
            sport: 'soccer',
            locationIds: [],
            status: 'published',
            publishedSeasonCount: 0,
            sortName: `league ${i}`,
          });
        }
      });

      await expect(t.action(internal.releaseBackfill.run, {})).rejects.toThrow(
        /cannot be recounted in one change/,
      );
      await expectCountersUnset(t, organizationId);
    });

    test('an organization with as many sport location rows as the scan limit fails the run and keeps its counters unset', async () => {
      const t = setup();
      const { organizationId, locationIds } = await insertTenantWithoutCounters(t, 'many-rows', {
        published: 1,
      });
      await t.run(async (ctx) => {
        for (let i = 0; i < BACKFILL_SCAN_LIMIT; i++) {
          await ctx.db.insert('sportLocations', {
            organizationId,
            sport: 'soccer',
            locationId: locationIds[0],
            leagueCount: i,
          });
        }
      });

      await expect(t.action(internal.releaseBackfill.run, {})).rejects.toThrow(
        /cannot be recounted in one change/,
      );
      await expectCountersUnset(t, organizationId);
    });

    test.each([
      { counted: 'teams', shape: { teams: BACKFILL_TEAM_COUNT_SCAN_LIMIT, waiting: 0 } },
      { counted: 'waiting entries', shape: { teams: 0, waiting: BACKFILL_TEAM_COUNT_SCAN_LIMIT } },
    ])(
      'a season with as many $counted as the scan limit fails the run and keeps its counter unset',
      async ({ shape }) => {
        const t = setup();
        const tenant = await insertTenantWithoutCounters(t, 'big-season', { published: 1 });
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

    test('an organization at the scan limit fails the run instead of getting a short count', async () => {
      const t = setup();
      const { organizationId } = await insertTenantWithoutCounters(t, 'huge');
      await t.run(async (ctx) => {
        for (let i = 0; i < BACKFILL_SCAN_LIMIT; i++) {
          await ctx.db.insert('invites', {
            organizationId,
            email: `i${i}@example.test`,
            role: 'leagueOrganizer',
            leagueIds: [],
            tokenHash: `huge-${i}`,
            expiresAt: 9_999_999_999_999,
            status: 'pending',
          });
        }
      });

      await expect(t.action(internal.releaseBackfill.run, {})).rejects.toThrow(/scan limit/);
      const organization = await t.run((ctx) => ctx.db.get('organizations', organizationId));
      expect(organization?.pendingInviteCount).toBeUndefined();
    });
  });
});
