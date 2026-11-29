/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import {
  insertCampSession,
  insertDraftCamp,
  insertDraftLeague,
  insertDraftTournament,
  insertDraftTraining,
  insertLeague,
  insertLocation,
  insertSeason,
  insertTenant,
} from './lib/tenantWrites';
import {
  registerTeamOrJoinWaitlist,
  registerTournamentTeamOrJoinWaitlist,
} from './lib/rosterWrites';
import schema from './schema';
import { modules } from './test.setup';

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  return t;
}

type T = ReturnType<typeof setup>;

const COED_4S = { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' } as const;
const SOCCER_7S = { gender: 'coed', playersPerSide: 7, level: 'rec', ageGroup: 'adult' } as const;
const ADMIN = {
  subject: 'admin',
  issuer: 'http://127.0.0.1:3211',
  email: 'admin@example.test',
  emailVerified: false,
  name: 'admin',
  sessionId: 's1',
};
const SEASON = {
  name: 'Fall 2027',
  slug: 'fall-2027',
  startDate: '2027-09-01',
  endDate: '2027-11-15',
  registrationDeadline: '2027-08-25',
};

const CAMP_SESSION = {
  name: 'Week 1',
  startDate: '2027-07-05',
  endDate: '2027-07-09',
  places: 20,
  registrationDeadline: '2027-07-01',
};

const LEAGUE_FIELDS = [
  'gender',
  'playersPerSide',
  'level',
  'ageGroup',
  'searchText',
  'programId',
  'sortName',
  'status',
  'publishedSeasonCount',
] as const satisfies readonly (keyof Doc<'leagues'>)[];
const SEASON_COUNTER_FIELDS = [
  'teamCount',
  'waitlistCount',
] as const satisfies readonly (keyof Doc<'seasons'>)[];
const TEAM_FIELDS = ['pendingInviteCount'] as const satisfies readonly (keyof Doc<'teams'>)[];
const PROGRAM_FIELDS = [
  'searchText',
  'current',
] as const satisfies readonly (keyof Doc<'programs'>)[];
const CAMP_FIELDS = [
  'status',
  'sport',
  'sessionCount',
] as const satisfies readonly (keyof Doc<'camps'>)[];
const CAMP_SESSION_FIELDS = [
  'waitlistCount',
] as const satisfies readonly (keyof Doc<'campSessions'>)[];
const TRAINING_FIELDS = ['status', 'sport'] as const satisfies readonly (keyof Doc<'trainings'>)[];
const LOCATION_FIELDS = ['sortName'] as const satisfies readonly (keyof Doc<'locations'>)[];
const ORGANIZATION_FIELDS = [
  'sortName',
  'hasPublishedLeague',
  'leagueCount',
  'draftLeagueCount',
  'locationCount',
  'staffCount',
  'pendingInviteCount',
  'sportLeagueCounts',
  'sportLocationCounts',
] as const satisfies readonly (keyof Doc<'organizations'>)[];

async function everyRow(t: T) {
  return t.run(async (ctx) => ({
    leagues: await ctx.db.query('leagues').collect(),
    seasons: await ctx.db.query('seasons').collect(),
    teams: await ctx.db.query('teams').collect(),
    organizations: await ctx.db.query('organizations').collect(),
    locations: await ctx.db.query('locations').collect(),
    sportLocations: await ctx.db.query('sportLocations').collect(),
    programs: await ctx.db.query('programs').collect(),
    camps: await ctx.db.query('camps').collect(),
    campSessions: await ctx.db.query('campSessions').collect(),
    trainings: await ctx.db.query('trainings').collect(),
  }));
}

function recountSportLocations(
  found: Awaited<ReturnType<typeof everyRow>>,
  organizationId: string,
) {
  const leagueCounts: Record<string, number> = {};
  const rows = new Map<string, number>();
  for (const league of found.leagues) {
    if (league.organizationId !== organizationId || league.status !== 'published') continue;
    leagueCounts[league.sport] = (leagueCounts[league.sport] ?? 0) + 1;
    for (const locationId of new Set(league.locationIds)) {
      const key = `${league.sport}/${locationId}`;
      rows.set(key, (rows.get(key) ?? 0) + 1);
    }
  }
  const locationCounts: Record<string, number> = {};
  for (const key of rows.keys()) {
    const sport = key.split('/')[0];
    locationCounts[sport] = (locationCounts[sport] ?? 0) + 1;
  }
  return { leagueCounts, locationCounts, rows: [...rows].sort() };
}

async function expectRequiredFields(t: T, rows: { leagues: number; seasons: number }) {
  const found = await everyRow(t);
  expect(found.leagues).toHaveLength(rows.leagues);
  expect(found.seasons).toHaveLength(rows.seasons);
  for (const league of found.leagues) {
    for (const field of LEAGUE_FIELDS) {
      expect(league[field], `${league.name}.${field}`).toBeDefined();
    }
  }
  for (const season of found.seasons) {
    expect(typeof season.playersPerSide, `${season.slug}.playersPerSide`).toBe('number');
    expect(season, `${season.slug}`).not.toHaveProperty('format');
    for (const field of SEASON_COUNTER_FIELDS) {
      expect(season[field], `${season.slug}.${field}`).toBeDefined();
    }
  }
  for (const team of found.teams) {
    for (const field of TEAM_FIELDS) {
      expect(team[field], `${team.name}.${field}`).toBeDefined();
    }
  }
  for (const program of found.programs) {
    for (const field of PROGRAM_FIELDS) {
      expect(program[field], `${program.slug}.${field}`).toBeDefined();
    }
  }
  for (const camp of found.camps) {
    const program = found.programs.find((row) => row._id === camp.programId);
    for (const field of CAMP_FIELDS) {
      expect(camp[field], `${program?.slug}.${field}`).toBeDefined();
    }
    expect(camp.status, `${program?.slug}.status`).toBe(program?.status);
    expect(camp.sport, `${program?.slug}.sport`).toBe(program?.sport);
    expect(camp.sessionCount, `${program?.slug}.sessionCount`).toBe(
      found.campSessions.filter((session) => session.campId === camp._id).length,
    );
  }
  for (const session of found.campSessions) {
    for (const field of CAMP_SESSION_FIELDS) {
      expect(session[field], `${session.name}.${field}`).toBeDefined();
    }
  }
  for (const training of found.trainings) {
    const program = found.programs.find((row) => row._id === training.programId);
    for (const field of TRAINING_FIELDS) {
      expect(training[field], `${program?.slug}.${field}`).toBeDefined();
    }
    expect(training.status, `${program?.slug}.status`).toBe(program?.status);
    expect(training.sport, `${program?.slug}.sport`).toBe(program?.sport);
  }
  for (const location of found.locations) {
    for (const field of LOCATION_FIELDS) {
      expect(location[field], `${location.name}.${field}`).toBeDefined();
    }
  }
  for (const organization of found.organizations) {
    for (const field of ORGANIZATION_FIELDS) {
      expect(organization[field], `${organization.slug}.${field}`).toBeDefined();
    }
    const recount = recountSportLocations(found, organization._id);
    expect(organization.sportLeagueCounts, `${organization.slug}.sportLeagueCounts`).toEqual(
      recount.leagueCounts,
    );
    expect(organization.sportLocationCounts, `${organization.slug}.sportLocationCounts`).toEqual(
      recount.locationCounts,
    );
    expect(organization.locationCount, `${organization.slug}.locationCount`).toBe(
      found.locations.filter((location) => location.organizationId === organization._id).length,
    );
    expect(organization.leagueCount, `${organization.slug}.leagueCount`).toBe(
      Object.values(recount.leagueCounts).reduce((sum, count) => sum + count, 0),
    );
    const stored = found.sportLocations
      .filter((row) => row.organizationId === organization._id)
      .map((row) => [`${row.sport}/${row.locationId}`, row.leagueCount] as const)
      .sort();
    expect(stored, `${organization.slug} sportLocations`).toEqual(recount.rows);
  }
}

async function withOrganization(t: T) {
  return t.run(async (ctx) => {
    const organizationId = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [{ name: 'Alpha Field', address: '1 Alpha St' }],
      leagues: [],
    });
    const location = (await ctx.db.query('locations').collect())[0];
    const userId = await ctx.db.insert('users', {
      authUserId: 'admin',
      name: 'admin',
      adultConfirmedAt: 1,
    });
    await ctx.db.insert('memberships', { userId, organizationId, role: 'orgAdmin', leagueIds: [] });
    return { organizationId, locationId: location._id };
  });
}

describe('the schema', () => {
  async function league(t: T, organizationId: Doc<'organizations'>['_id']) {
    const programId = await t.run((ctx) =>
      ctx.db.insert('programs', {
        organizationId,
        type: 'league',
        name: 'League',
        sortName: 'league',
        slug: 'league',
        sport: 'beachVolleyball',
        status: 'draft',
        locationIds: [],
        searchText: 'league',
        current: false,
        ...COED_4S,
      }),
    );
    return {
      organizationId,
      name: 'League',
      sortName: 'league',
      status: 'draft' as const,
      slug: 'league',
      sport: 'beachVolleyball' as const,
      locationIds: [],
      searchText: 'league',
      programId,
      publishedSeasonCount: 0,
      ...COED_4S,
    };
  }

  test.each(LEAGUE_FIELDS)('refuses a league with no %s', async (field) => {
    const t = setup();
    const { organizationId } = await withOrganization(t);
    const row: Record<string, unknown> = await league(t, organizationId);
    delete row[field];
    await expect(t.run((ctx) => ctx.db.insert('leagues', row as Doc<'leagues'>))).rejects.toThrow();
  });

  test('keeps minimumRosterSize and customLevelId optional on a league', async () => {
    const t = setup();
    const { organizationId } = await withOrganization(t);
    const row = await league(t, organizationId);
    await t.run((ctx) => ctx.db.insert('leagues', row));
    expect(await t.run((ctx) => ctx.db.query('leagues').collect())).toHaveLength(1);
  });

  test.each(['playersPerSide', 'sport', ...SEASON_COUNTER_FIELDS] as const)(
    'refuses a season with no %s',
    async (field) => {
      const t = setup();
      const { organizationId } = await withOrganization(t);
      const leagueRow = await league(t, organizationId);
      const leagueId = await t.run((ctx) => ctx.db.insert('leagues', leagueRow));
      const row: Record<string, unknown> = {
        organizationId,
        leagueId,
        ...SEASON,
        playersPerSide: 4,
        minimumRosterSize: 4,
        status: 'draft',
        sport: 'beachVolleyball',
        teamCount: 0,
        waitlistCount: 0,
      };
      delete row[field];
      await expect(
        t.run((ctx) => ctx.db.insert('seasons', row as Doc<'seasons'>)),
      ).rejects.toThrow();
    },
  );

  test.each(TEAM_FIELDS)('refuses a team with no %s', async (field) => {
    const t = setup();
    const { organizationId } = await withOrganization(t);
    const leagueRow = await league(t, organizationId);
    const leagueId = await t.run((ctx) => ctx.db.insert('leagues', leagueRow));
    const seasonId = await t.run((ctx) =>
      ctx.db.insert('seasons', {
        organizationId,
        leagueId,
        ...SEASON,
        playersPerSide: 4,
        minimumRosterSize: 4,
        status: 'draft',
        sport: 'beachVolleyball',
        teamCount: 1,
        waitlistCount: 0,
      }),
    );
    const captainUserId = await t.run((ctx) =>
      ctx.db.insert('users', { authUserId: 'captain', name: 'captain', adultConfirmedAt: 1 }),
    );
    const row: Record<string, unknown> = {
      organizationId,
      leagueId,
      seasonId,
      name: 'Aces',
      sortName: 'aces',
      captainUserId,
      rosterCount: 0,
      pendingInviteCount: 0,
      createdAt: 1,
    };
    delete row[field];
    await expect(t.run((ctx) => ctx.db.insert('teams', row as Doc<'teams'>))).rejects.toThrow();
  });

  test('refuses a season that holds a format', async () => {
    const t = setup();
    const { organizationId } = await withOrganization(t);
    const leagueRow = await league(t, organizationId);
    const leagueId = await t.run((ctx) => ctx.db.insert('leagues', leagueRow));
    await expect(
      t.run((ctx) =>
        ctx.db.insert('seasons', {
          organizationId,
          leagueId,
          ...SEASON,
          playersPerSide: 4,
          minimumRosterSize: 4,
          status: 'draft',
          sport: 'beachVolleyball',
          teamCount: 0,
          waitlistCount: 0,
          format: '4v4',
        } as never),
      ),
    ).rejects.toThrow();
  });

  describe('a programs row', () => {
    function leagueProgram(organizationId: Doc<'organizations'>['_id']): Record<string, unknown> {
      return {
        organizationId,
        type: 'league',
        name: 'League',
        sortName: 'league',
        slug: 'league',
        sport: 'beachVolleyball',
        status: 'draft',
        locationIds: [],
        searchText: 'league',
        current: true,
        ...COED_4S,
      };
    }

    test.each(PROGRAM_FIELDS)('is refused with no %s', async (field) => {
      const t = setup();
      const { organizationId } = await withOrganization(t);
      const row = leagueProgram(organizationId);
      delete row[field];
      await expect(
        t.run((ctx) => ctx.db.insert('programs', row as Doc<'programs'>)),
      ).rejects.toThrow();
    });

    test('is accepted for a league with no endDate', async () => {
      const t = setup();
      const { organizationId } = await withOrganization(t);
      const row = leagueProgram(organizationId);
      expect(row).not.toHaveProperty('endDate');
      await t.run((ctx) => ctx.db.insert('programs', row as Doc<'programs'>));
      expect(await t.run((ctx) => ctx.db.query('programs').collect())).toHaveLength(1);
    });
  });

  describe('a camp, camp session, and training program', () => {
    async function campProgram(t: T, organizationId: Doc<'organizations'>['_id']) {
      return t.run((ctx) =>
        ctx.db.insert('programs', {
          organizationId,
          type: 'camp',
          name: 'Camp',
          sortName: 'camp',
          slug: 'camp',
          sport: 'beachVolleyball',
          status: 'draft',
          locationIds: [],
          searchText: 'camp',
          current: false,
          ...COED_4S,
        }),
      );
    }

    async function campRow(t: T, organizationId: Doc<'organizations'>['_id']) {
      return {
        programId: await campProgram(t, organizationId),
        organizationId,
        minimumAge: 9,
        maximumAge: 14,
        status: 'draft' as const,
        sport: 'beachVolleyball' as const,
        sessionCount: 0,
      };
    }

    async function trainingRow(t: T, organizationId: Doc<'organizations'>['_id']) {
      const programId = await t.run((ctx) =>
        ctx.db.insert('programs', {
          organizationId,
          type: 'training',
          name: 'Clinic',
          sortName: 'clinic',
          slug: 'clinic',
          sport: 'beachVolleyball',
          status: 'draft',
          locationIds: [],
          searchText: 'clinic',
          current: false,
          ...COED_4S,
        }),
      );
      return {
        programId,
        organizationId,
        coachName: 'Dana Ruiz',
        status: 'draft' as const,
        sport: 'beachVolleyball' as const,
      };
    }

    test.each(CAMP_FIELDS)('refuses a camp with no %s', async (field) => {
      const t = setup();
      const { organizationId } = await withOrganization(t);
      const row: Record<string, unknown> = await campRow(t, organizationId);
      delete row[field];
      await expect(t.run((ctx) => ctx.db.insert('camps', row as Doc<'camps'>))).rejects.toThrow();
    });

    test.each(CAMP_SESSION_FIELDS)('refuses a camp session with no %s', async (field) => {
      const t = setup();
      const { organizationId } = await withOrganization(t);
      const camp = await campRow(t, organizationId);
      const campId = await t.run((ctx) => ctx.db.insert('camps', camp));
      const row: Record<string, unknown> = {
        campId,
        organizationId,
        name: 'Week 1',
        startDate: '2027-07-05',
        endDate: '2027-07-09',
        places: 20,
        registrationDeadline: '2027-07-01',
        registeredCount: 0,
        waitlistCount: 0,
      };
      delete row[field];
      await expect(
        t.run((ctx) => ctx.db.insert('campSessions', row as Doc<'campSessions'>)),
      ).rejects.toThrow();
    });

    test.each(TRAINING_FIELDS)('refuses a training program with no %s', async (field) => {
      const t = setup();
      const { organizationId } = await withOrganization(t);
      const row: Record<string, unknown> = await trainingRow(t, organizationId);
      delete row[field];
      await expect(
        t.run((ctx) => ctx.db.insert('trainings', row as Doc<'trainings'>)),
      ).rejects.toThrow();
    });

    test('accepts a camp with no lastSessionEndDate and a training program with no lastClassDate or pattern', async () => {
      const t = setup();
      const { organizationId } = await withOrganization(t);
      const camp = await campRow(t, organizationId);
      const training = await trainingRow(t, organizationId);
      expect(camp).not.toHaveProperty('lastSessionEndDate');
      expect(training).not.toHaveProperty('lastClassDate');
      expect(training).not.toHaveProperty('pattern');
      await t.run(async (ctx) => {
        await ctx.db.insert('camps', camp);
        await ctx.db.insert('trainings', training);
      });
      const found = await everyRow(t);
      expect(found.camps).toHaveLength(1);
      expect(found.trainings).toHaveLength(1);
    });
  });

  test.each(LOCATION_FIELDS)('refuses a location with no %s', async (field) => {
    const t = setup();
    const { organizationId } = await withOrganization(t);
    const row: Record<string, unknown> = {
      organizationId,
      name: 'Beta Field',
      address: '2 Beta St',
      sortName: 'beta field',
    };
    delete row[field];
    await expect(
      t.run((ctx) => ctx.db.insert('locations', row as Doc<'locations'>)),
    ).rejects.toThrow();
  });

  test.each(ORGANIZATION_FIELDS)('refuses an organization with no %s', async (field) => {
    const t = setup();
    const row: Record<string, unknown> = {
      name: 'Org',
      slug: 'org',
      sortName: 'org',
      hasPublishedLeague: false,
      leagueCount: 0,
      draftLeagueCount: 0,
      locationCount: 0,
      staffCount: 0,
      pendingInviteCount: 0,
      sportLeagueCounts: {},
      sportLocationCounts: {},
    };
    delete row[field];
    await expect(
      t.run((ctx) => ctx.db.insert('organizations', row as Doc<'organizations'>)),
    ).rejects.toThrow();
  });
});

describe('every writer sets the required fields', () => {
  beforeEach(() => {
    vi.stubEnv('IS_TEST', 'true');
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('insertLocation, insertLeague, insertDraftLeague, and insertSeason', async () => {
    const t = setup();
    const { organizationId } = await withOrganization(t);
    await t.run(async (ctx) => {
      await insertLocation(ctx, organizationId, { name: 'Beta Field', address: '2 Beta St' });
      const published = await insertLeague(ctx, organizationId, {
        name: 'Sand 4s',
        sport: 'beachVolleyball',
        locations: ['Alpha Field'],
        division: COED_4S,
      });
      await insertDraftLeague(ctx, organizationId, {
        name: 'Draft 4s',
        slug: 'draft-4s',
        sport: 'beachVolleyball',
        locationIds: [],
        division: COED_4S,
      });
      const league = (await ctx.db.get('leagues', published.leagueId))!;
      await insertSeason(ctx, league, { ...SEASON, playersPerSide: 4, minimumRosterSize: 4 });
    });
    await expectRequiredFields(t, { leagues: 2, seasons: 1 });
  });

  test('insertDraftTournament, insertDraftCamp, and insertDraftTraining', async () => {
    const t = setup();
    const { organizationId, locationId } = await withOrganization(t);
    await t.run(async (ctx) => {
      await insertDraftTournament(ctx, organizationId, {
        name: 'Summer Open',
        slug: 'summer-open',
        sport: 'beachVolleyball',
        locationIds: [locationId],
        division: COED_4S,
        startDate: '2027-06-01',
        endDate: '2027-06-02',
        registrationDeadline: '2027-05-25',
        maximumTeams: 8,
      });
      await insertDraftCamp(ctx, organizationId, {
        name: 'Junior Camp',
        slug: 'junior-camp',
        sport: 'beachVolleyball',
        locationIds: [locationId],
        minimumAge: 9,
        maximumAge: 14,
      });
      await insertDraftTraining(ctx, organizationId, {
        name: 'Serve Clinic',
        slug: 'serve-clinic',
        sport: 'beachVolleyball',
        locationIds: [locationId],
        coachName: 'Dana Ruiz',
      });
    });
    const { programs } = await everyRow(t);
    expect(programs.map((program) => program.type).sort()).toEqual([
      'camp',
      'tournament',
      'training',
    ]);
    await expectRequiredFields(t, { leagues: 0, seasons: 0 });
    const { camps, trainings } = await everyRow(t);
    expect(camps.map((camp) => camp.sessionCount)).toEqual([0]);
    expect(trainings).toHaveLength(1);
  });

  test('insertCampSession', async () => {
    const t = setup();
    const { organizationId, locationId } = await withOrganization(t);
    await t.run(async (ctx) => {
      const campId = await insertDraftCamp(ctx, organizationId, {
        name: 'Junior Camp',
        slug: 'junior-camp',
        sport: 'beachVolleyball',
        locationIds: [locationId],
        minimumAge: 9,
        maximumAge: 14,
      });
      await insertCampSession(ctx, (await ctx.db.get('camps', campId))!, CAMP_SESSION);
    });
    const { campSessions } = await everyRow(t);
    expect(campSessions.map((session) => session.waitlistCount)).toEqual([0]);
    await expectRequiredFields(t, { leagues: 0, seasons: 0 });
  });

  test('camps.create, campSessions.add, and trainings.create', async () => {
    const t = setup();
    const { organizationId, locationId } = await withOrganization(t);
    const admin = t.withIdentity(ADMIN);
    const { campId } = await admin.mutation(api.camps.create, {
      organizationId,
      name: 'Junior Camp',
      slug: 'junior-camp',
      sport: 'beachVolleyball',
      locationIds: [locationId],
      minimumAge: 9,
      maximumAge: 14,
    });
    await admin.mutation(api.campSessions.add, { campId, ...CAMP_SESSION });
    await admin.mutation(api.trainings.create, {
      organizationId,
      name: 'Serve Clinic',
      slug: 'serve-clinic',
      sport: 'beachVolleyball',
      locationIds: [locationId],
      coachName: 'Dana Ruiz',
    });
    const found = await everyRow(t);
    expect([found.camps.length, found.campSessions.length, found.trainings.length]).toEqual([
      1, 1, 1,
    ]);
    await expectRequiredFields(t, { leagues: 0, seasons: 0 });
  });

  test('leagues.create and seasons.create', async () => {
    const t = setup();
    const { organizationId, locationId } = await withOrganization(t);
    const admin = t.withIdentity(ADMIN);
    const { leagueId } = await admin.mutation(api.leagues.create, {
      organizationId,
      name: 'Sand 4s',
      slug: 'sand-4s',
      sport: 'beachVolleyball',
      locationIds: [locationId],
      ...COED_4S,
    });
    await admin.mutation(api.seasons.create, { leagueId, ...SEASON });
    await expectRequiredFields(t, { leagues: 1, seasons: 1 });
  });

  test('team registration in a season and in a tournament', async () => {
    const t = setup();
    const { organizationId, locationId } = await withOrganization(t);
    await t.run(async (ctx) => {
      const { leagueId } = await insertLeague(ctx, organizationId, {
        name: 'Sand 4s',
        sport: 'beachVolleyball',
        locations: ['Alpha Field'],
        division: COED_4S,
      });
      const league = (await ctx.db.get('leagues', leagueId))!;
      const seasonId = await insertSeason(ctx, league, {
        ...SEASON,
        playersPerSide: 4,
        minimumRosterSize: 4,
      });
      const tournamentId = await insertDraftTournament(ctx, organizationId, {
        name: 'Summer Open',
        slug: 'summer-open',
        sport: 'beachVolleyball',
        locationIds: [locationId],
        division: COED_4S,
        startDate: '2027-06-01',
        endDate: '2027-06-02',
        registrationDeadline: '2027-05-25',
        maximumTeams: 8,
      });
      const captainUserId = await ctx.db.insert('users', {
        authUserId: 'captain',
        name: 'captain',
        adultConfirmedAt: 1,
      });
      await registerTeamOrJoinWaitlist(ctx, (await ctx.db.get('seasons', seasonId))!, {
        name: 'Aces',
        captainUserId,
      });
      await registerTournamentTeamOrJoinWaitlist(
        ctx,
        (await ctx.db.get('tournaments', tournamentId))!,
        { name: 'Aces', captainUserId },
      );
    });
    const found = await everyRow(t);
    expect(found.teams.map((team) => team.pendingInviteCount)).toEqual([0, 0]);
    expect(found.seasons.map((season) => season.teamCount)).toEqual([1]);
    await expectRequiredFields(t, { leagues: 1, seasons: 1 });
  });

  test('the testing seeds', async () => {
    const t = setup();
    await t.action(internal.testing.seedLeague, {
      organization: { name: 'E2E Org', slug: 'e2e-org' },
      locations: [{ name: 'Field', address: '1 Test Road' }],
      leagues: [
        { name: 'No Division', sport: 'soccer', locations: ['Field'] },
        { name: 'With Division', sport: 'soccer', locations: ['Field'], division: SOCCER_7S },
      ],
    });
    await t.mutation(internal.testing.addLeague, {
      organizationSlug: 'e2e-org',
      name: 'Added',
      sport: 'softball',
      locations: ['Field'],
    });
    await t.mutation(internal.testing.seedSeason, {
      organizationSlug: 'e2e-org',
      leagueSlug: 'added',
      ...SEASON,
      minimumRosterSize: 9,
    });
    await t.mutation(internal.testing.seedSeasons, {
      organizationSlug: 'e2e-org',
      leagueSlug: 'no-division',
      seasons: [{ ...SEASON, slug: 'one', minimumRosterSize: 4 }],
    });
    await expectRequiredFields(t, { leagues: 3, seasons: 2 });
  });

  test('testing:seedCamp, testing:seedCampSession, and testing:seedTraining', async () => {
    const t = setup();
    await t.mutation(internal.testing.seedTenant, {
      organization: { name: 'E2E Org', slug: 'e2e-org' },
      locations: [{ name: 'Field', address: '1 Test Road' }],
      leagues: [],
    });
    await t.mutation(internal.testing.seedCamp, {
      organizationSlug: 'e2e-org',
      name: 'Junior Camp',
      slug: 'junior-camp',
      sport: 'beachVolleyball',
      locationNames: ['Field'],
      minimumAge: 9,
      maximumAge: 14,
    });
    await t.mutation(internal.testing.seedCampSession, {
      organizationSlug: 'e2e-org',
      campSlug: 'junior-camp',
      ...CAMP_SESSION,
    });
    await t.mutation(internal.testing.seedTraining, {
      organizationSlug: 'e2e-org',
      name: 'Serve Clinic',
      slug: 'serve-clinic',
      sport: 'beachVolleyball',
      locationNames: ['Field'],
      coachName: 'Dana Ruiz',
    });
    const found = await everyRow(t);
    expect([found.camps.length, found.campSessions.length, found.trainings.length]).toEqual([
      1, 1, 1,
    ]);
    await expectRequiredFields(t, { leagues: 0, seasons: 0 });
  });

  test('seed:demo on an empty deployment', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const found = await everyRow(t);
    expect(found.leagues.length).toBeGreaterThan(0);
    expect(found.camps.length).toBeGreaterThan(0);
    expect(found.campSessions.length).toBeGreaterThan(0);
    expect(found.trainings.length).toBeGreaterThan(0);
    await expectRequiredFields(t, {
      leagues: found.leagues.length,
      seasons: found.seasons.length,
    });
  });
});
