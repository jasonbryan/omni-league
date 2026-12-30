/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id, TableNames } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { insertMembership, type Assignments } from './lib/memberships';
import { feesOf } from './lib/priceWrites';
import { insertCoach } from './lib/programCoaches';
import { planRoundRobin } from './lib/roundRobin';
import {
  addMinorEntry,
  addRosterEntry,
  insertFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  registerTeamOrJoinWaitlist,
} from './lib/rosterWrites';
import { defaultDivision, insertLeague, insertSeason } from './lib/tenantWrites';
import { connectAccounts, stubPaymentEnv } from './paymentWorld.setup';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import schema from './schema';
import { insertCampProgram, insertTrainingProgram } from './test.setup';
import { tournamentWorld } from './tournamentWorld.setup';

/** A week into the seasons, so a game already played can have a result. */
const NOW = Date.parse('2030-06-08T12:00:00Z');
const PLAYED = '2030-06-03';
const COMING = '2030-07-01';
const PRICES = { teamPriceCents: 40_000, playerPriceCents: 10_000 };
const score = { kind: 'sets' as const, sets: [{ a: 25, b: 18 }] };
const DATES = {
  startDate: '2030-06-01',
  endDate: '2030-08-30',
  registrationDeadline: '2030-05-20',
  playersPerSide: 4,
  minimumRosterSize: 4,
};

beforeEach(() => {
  stubPaymentEnv();
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const newUser = (ctx: MutationCtx, name: string) =>
  ctx.db.insert('users', { authUserId: `auth-${name}`, name, adultConfirmedAt: 1 });

/** One row of each kind an organizer handles, in a published season, and a draft season beside it. */
async function insertRun(ctx: MutationCtx, league: Doc<'leagues'>, key: string) {
  const seasonNamed = async (name: string, status: 'draft' | 'published') => {
    const id = await insertSeason(
      ctx,
      league,
      {
        ...DATES,
        ...PRICES,
        name,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        ...(status === 'published' && { fees: feesOf(TEST_FEE_SETTINGS) }),
      },
      status,
    );
    return (await ctx.db.get('seasons', id))!;
  };
  const season = await seasonNamed(`Season ${key}`, 'published');
  const draft = await seasonNamed(`Draft ${key}`, 'draft');
  const captainUserId = await newUser(ctx, `${key}-captain`);
  const teamId = await insertTeamWithCaptain(ctx, season, { name: 'Sharks', captainUserId });
  const otherTeamId = await insertTeamWithCaptain(ctx, season, {
    name: 'Rays',
    captainUserId: await newUser(ctx, `${key}-rival`),
  });
  const team = async () => (await ctx.db.get('teams', teamId))!;
  const added = { source: 'invite', addedByUserId: captainUserId } as const;
  const entryId = await addRosterEntry(ctx, await team(), {
    ...added,
    userId: await newUser(ctx, `${key}-player`),
  });
  const minorEntryId = await addMinorEntry(ctx, await team(), {
    ...added,
    guardianUserId: captainUserId,
    minorName: 'Leo Ray',
  });
  const teamInviteId = await insertTeamInvite(ctx, await team(), {
    email: `${key}@example.test`,
    tokenHash: key,
    expiresAt: NOW + 1000,
    invitedByUserId: captainUserId,
  });
  const freeAgent = await insertFreeAgent(ctx, season, await newUser(ctx, `${key}-agent`));
  await ctx.db.patch('seasons', season._id, { maxTeams: 2 });
  await registerTeamOrJoinWaitlist(ctx, season, {
    name: 'Late Tide',
    captainUserId: await newUser(ctx, `${key}-late`),
  });
  await ctx.db.patch('seasons', season._id, { maxTeams: 8 });
  const waitlistEntry = (await ctx.db
    .query('waitlistEntries')
    .withIndex('by_seasonId_and_sortName', (q) => q.eq('seasonId', season._id))
    .unique())!;
  const values = {
    teamAId: teamId,
    teamBId: otherTeamId,
    startTime: '18:00',
    locationId: league.locationIds[0],
  };
  const game = (date: string, status: 'draft' | 'published') =>
    ctx.db.insert('leagueGames', {
      organizationId: season.organizationId,
      leagueId: league._id,
      seasonId: season._id,
      ...values,
      date,
      status,
      createdAt: 1,
      ...(status === 'published' && { publishedAt: 1 }),
    });
  const playedGameId = await game(PLAYED, 'published');
  await ctx.db.insert('leagueScoreReports', {
    organizationId: season.organizationId,
    seasonId: season._id,
    gameId: playedGameId,
    teamId,
    reportedByUserId: captainUserId,
    score,
    reportedAt: 7,
  });
  for (const id of [teamId, otherTeamId]) await ctx.db.patch('teams', id, { confirmedAt: 1 });
  return {
    seasonId: season._id,
    slugs: { orgSlug: 'org-a', leagueSlug: league.slug, seasonSlug: season.slug },
    draftId: draft._id,
    draftSlugs: { orgSlug: 'org-a', leagueSlug: league.slug, seasonSlug: draft.slug },
    teamId,
    otherTeamId,
    captainEntryId: (await ctx.db
      .query('rosterEntries')
      .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId))
      .first())!._id,
    entryId,
    minorEntryId,
    teamInviteId,
    freeAgentId: freeAgent._id,
    waitlistEntryId: waitlistEntry._id,
    values: { ...values, date: COMING },
    /** Beside the draft game, an hour that both teams have free. */
    newValues: { ...values, date: COMING, startTime: '20:00' },
    draftGameId: await game(COMING, 'draft'),
    playedGameId,
  };
}

type Run = Awaited<ReturnType<typeof insertRun>>;

/** The manager's league with the seasons of `runA`, `runB`, and, added after they became its manager, `laterRun`. Beside it, the season of another league of the organization, and the people who run or coach something else there. */
async function seasonWorld() {
  const world = await tournamentWorld();
  const { t, as, a: organizationId } = world;
  const made = await t.run(async (ctx) => {
    await connectAccounts(ctx, world);
    const league = (await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', organizationId).eq('slug', 'coed-4s'),
      )
      .unique())!;
    const { leagueId: otherLeagueId } = await insertLeague(ctx, organizationId, {
      name: 'Other 4s',
      sport: 'beachVolleyball',
      locations: ['Alpha Beach'],
      division: defaultDivision('beachVolleyball'),
    });
    const otherLeague = (await ctx.db.get('leagues', otherLeagueId))!;
    const runA = await insertRun(ctx, league, 'A');
    const runB = await insertRun(ctx, league, 'B');
    const staff = async (name: string, assignments: Partial<Assignments> = {}) => {
      const userId = await newUser(ctx, name);
      await insertMembership(ctx, userId, organizationId, 'assigned', assignments);
      return { name, authUserId: `auth-${name}`, userId };
    };
    const manager = await staff('manager', { leagueIds: [league._id] });
    const laterRun = await insertRun(ctx, league, 'Later');
    const campId = await insertCampProgram(ctx, organizationId, 'Junior Camp', 'junior-camp');
    const trainingId = await insertTrainingProgram(ctx, organizationId, 'Clinic', 'clinic');
    const coach = await staff('coach');
    await insertCoach(ctx, (await ctx.db.get('programs', campId))!, 'Sam', {
      userId: coach.userId,
    });
    return {
      ...{ league, runA, runB, laterRun, otherRun: await insertRun(ctx, otherLeague, 'Other') },
      ...{ manager, coach },
      otherLeagueManager: await staff('other', { leagueIds: [otherLeagueId] }),
      campManager: await staff('camp', { programIds: [campId] }),
      trainingManager: await staff('clinic', { programIds: [trainingId] }),
    };
  });
  /** Every row of every table, so a write anywhere shows. */
  const everyRow = () =>
    t.run(async (ctx) => {
      const rows: Record<string, unknown[]> = {};
      for (const table of Object.keys(schema.tables) as TableNames[]) {
        rows[table] = await ctx.db.query(table).collect();
      }
      return rows;
    });
  return {
    ...{ ...world, ...made, everyRow },
    manager: as(made.manager),
    others: {
      'a manager of another league': as(made.otherLeagueManager),
      'a manager of a tournament': as(world.assignedOrganizer),
      'a manager of a camp': as(made.campManager),
      'a manager of a training program': as(made.trainingManager),
      'a coach': as(made.coach),
    },
  };
}

type World = Awaited<ReturnType<typeof seasonWorld>>;
type Caller = World['manager'];

async function isRefused(call: Promise<unknown>): Promise<boolean> {
  try {
    await call;
  } catch (failure) {
    if (failure instanceof ConvexError) {
      return (failure.data as { code?: string }).code === FORBIDDEN_CODE;
    }
    return (failure as Error).message.includes('Not allowed');
  }
  return false;
}

const generateArgs = ({ seasonId, teamId, otherTeamId, values }: Run) => {
  const settings = {
    weekdays: [3],
    startTimes: ['18:00'],
    gamesAtOnce: 1,
    locationIds: [values.locationId],
    meetings: 3,
    firstDate: '2030-07-01',
    lastDate: '2030-08-01',
    teamIds: [teamId, otherTeamId],
  };
  const plan = planRoundRobin(settings, {
    today: '2030-06-08',
    games: [
      { ...values, status: 'draft' },
      { ...values, date: PLAYED, status: 'published' },
    ],
    room: 298,
  });
  if (plan.kind !== 'games') throw new Error('No games planned');
  return { seasonId, settings, expected: plan.games };
};

/** What a league's manager may do in each of its seasons. */
const SEASON_WORK: Record<string, (caller: Caller, run: Run) => Promise<unknown>> = {
  'seasons.getOrganizerView': (c, r) => c.query(api.seasons.getOrganizerView, r.slugs),
  'seasons.setPrices': (c, r) =>
    c.mutation(api.seasons.setPrices, {
      seasonId: r.draftId,
      ...PRICES,
      teamPriceCents: 50_000,
      expected: PRICES,
    }),
  'seasons.setMaxTeams': (c, r) =>
    c.mutation(api.seasons.setMaxTeams, { seasonId: r.seasonId, maxTeams: 12 }),
  'seasons.setMaxRosterSize': (c, r) =>
    c.mutation(api.seasons.setMaxRosterSize, { seasonId: r.seasonId, maxRosterSize: 9 }),
  'seasons.setSetsPerGame': (c, r) =>
    c.mutation(api.seasons.setSetsPerGame, { seasonId: r.draftId, setsPerGame: 3, expected: 1 }),
  'seasons.publish': (c, r) => c.mutation(api.seasons.publish, { seasonId: r.draftId }),
  'leagueGames.create': (c, r) =>
    c.mutation(api.leagueGames.create, { seasonId: r.seasonId, ...r.newValues }),
  'leagueGames.update': (c, r) =>
    c.mutation(api.leagueGames.update, {
      gameId: r.draftGameId,
      ...r.values,
      startTime: '19:00',
    }),
  'leagueGames.undoUpdate': (c, r) =>
    c.mutation(api.leagueGames.undoUpdate, {
      gameId: r.draftGameId,
      earlier: { ...r.values, startTime: '17:00' },
      written: { ...r.values, status: 'draft' },
    }),
  'leagueGames.remove': (c, r) =>
    c.mutation(api.leagueGames.remove, { gameId: r.draftGameId, shownStatus: 'draft' }),
  'leagueGames.undoRemove': (c, r) =>
    c.mutation(api.leagueGames.undoRemove, { seasonId: r.seasonId, game: r.newValues }),
  'leagueGames.removeDrafts': (c, r) =>
    c.mutation(api.leagueGames.removeDrafts, { seasonId: r.seasonId, expected: 1 }),
  'leagueGames.undoRemoveDrafts': (c, r) =>
    c.mutation(api.leagueGames.undoRemoveDrafts, { seasonId: r.seasonId, games: [r.newValues] }),
  'leagueGames.generate': (c, r) => c.mutation(api.leagueGames.generate, generateArgs(r)),
  'leagueGames.undoGenerate': (c, r) =>
    c.mutation(api.leagueGames.undoGenerate, {
      seasonId: r.seasonId,
      made: [{ gameId: r.draftGameId, ...r.values }],
    }),
  'leagueGames.confirmResult': (c, r) =>
    c.mutation(api.leagueGames.confirmResult, {
      gameId: r.playedGameId,
      teamId: r.teamId,
      expected: 7,
    }),
  'leagueGames.enterResult': (c, r) =>
    c.mutation(api.leagueGames.enterResult, { gameId: r.playedGameId, score }),
  'leagueGames.enterForfeit': (c, r) =>
    c.mutation(api.leagueGames.enterForfeit, {
      gameId: r.playedGameId,
      forfeitTeamId: r.teamId,
    }),
  'leagueGames.publishSchedule': (c, r) =>
    c.mutation(api.leagueGames.publishSchedule, { seasonId: r.seasonId, expected: 1 }),
  'leagueGames.listForOrganizer': (c, r) =>
    c.query(api.leagueGames.listForOrganizer, { seasonId: r.seasonId }),
  'leagueGames.forTeam': (c, r) => c.query(api.leagueGames.forTeam, { teamId: r.teamId }),
  'waitlist.listForOrganizer': (c, r) => c.query(api.waitlist.listForOrganizer, r.slugs),
  'waitlist.promote': (c, r) =>
    c.mutation(api.waitlist.promote, { waitlistEntryId: r.waitlistEntryId }),
  'freeAgents.listForOrganizer': (c, r) => c.query(api.freeAgents.listForOrganizer, r.slugs),
  'statLines.forGame': (c, r) => c.query(api.statLines.forGame, { gameId: r.playedGameId }),
  'teams.getForMember': (c, r) => c.query(api.teams.getForMember, { teamId: r.teamId }),
  'teams.listForSeasonMember': (c, r) =>
    c.query(api.teams.listForSeasonMember, { teamId: r.teamId }),
  'teamInvites.create': (c, r) =>
    c.action(api.teamInvites.create, { teamId: r.teamId, email: 'new@example.test' }),
  'teamInvites.revoke': (c, r) => c.mutation(api.teamInvites.revoke, { inviteId: r.teamInviteId }),
  'teamInvites.listPending': (c, r) => c.query(api.teamInvites.listPending, { teamId: r.teamId }),
  'rosterEntries.remove': (c, r) =>
    c.mutation(api.rosterEntries.remove, { rosterEntryId: r.entryId }),
  'rosterEntries.renameMinor': (c, r) =>
    c.mutation(api.rosterEntries.renameMinor, {
      rosterEntryId: r.minorEntryId,
      minorName: 'Leo Rey',
    }),
  'payments.playerPayments': (c, r) => c.query(api.payments.playerPayments, { teamId: r.teamId }),
  'payments.offlineQuote for a team': (c, r) =>
    c.query(api.payments.offlineQuote, { teamId: r.teamId }),
  'payments.offlineQuote for a player': (c, r) =>
    c.query(api.payments.offlineQuote, { rosterEntryId: r.entryId }),
  'payments.offlineQuote for a free agent': (c, r) =>
    c.query(api.payments.offlineQuote, { freeAgentId: r.freeAgentId }),
  'payments.markOffline for a team': (c, r) =>
    c.mutation(api.payments.markOffline, { teamId: r.teamId }),
  'payments.markOffline for a player': (c, r) =>
    c.mutation(api.payments.markOffline, { rosterEntryId: r.entryId }),
  'payments.markOffline for a free agent': (c, r) =>
    c.mutation(api.payments.markOffline, { freeAgentId: r.freeAgentId }),
};

const enterResult = async (admin: Caller, { playedGameId }: Run) =>
  (await admin.mutation(api.leagueGames.enterResult, { gameId: playedGameId, score }))
    .resultEnteredAt!;

/** What needs something an admin does in the season first. */
const AFTER_ADMIN: Record<
  string,
  {
    prepare: (admin: Caller, run: Run) => Promise<number>;
    call: (caller: Caller, run: Run, prepared: number) => Promise<unknown>;
  }
> = {
  'leagueGames.clearResult': {
    prepare: enterResult,
    call: (c, r, expected) =>
      c.mutation(api.leagueGames.clearResult, { gameId: r.playedGameId, expected }),
  },
  'statLines.save': {
    prepare: async (admin, run) => {
      const enteredAt = await enterResult(admin, run);
      await admin.mutation(api.payments.markOffline, { rosterEntryId: run.entryId });
      return enteredAt;
    },
    call: (c, r) =>
      c.mutation(api.statLines.save, {
        gameId: r.playedGameId,
        teamId: r.teamId,
        lines: [{ rosterEntryId: r.entryId, values: { kills: 3 } }],
      }),
  },
  'freeAgents.place': {
    prepare: async (admin, { freeAgentId }) =>
      (await admin.mutation(api.payments.markOffline, { freeAgentId })).feeCents,
    call: (c, r) =>
      c.mutation(api.freeAgents.place, { freeAgentId: r.freeAgentId, teamId: r.teamId }),
  },
};

/** Each of the others in turn, with nothing written. */
async function expectOthersRefused(
  { others, everyRow }: World,
  call: (caller: Caller) => Promise<unknown>,
) {
  const before = await everyRow();
  for (const [who, caller] of Object.entries(others)) {
    expect(await isRefused(call(caller)), who).toBe(true);
  }
  expect(await everyRow()).toEqual(before);
}

describe('each season of a league', () => {
  test.each(Object.entries(SEASON_WORK))(
    '%s passes for the league’s manager, also in a season added later, and refuses other managers and a coach',
    async (_, call) => {
      const world = await seasonWorld();
      const { manager, runA, runB, laterRun } = world;
      await expectOthersRefused(world, (caller) => call(caller, runA));
      for (const run of [runA, runB, laterRun]) await call(manager, run);
    },
  );

  test.each(Object.entries(AFTER_ADMIN))(
    '%s passes for the league’s manager, also in a season added later, and refuses other managers and a coach',
    async (_, { prepare, call }) => {
      const world = await seasonWorld();
      const { manager, admin, as, runA, runB, laterRun, everyRow } = world;
      const seasons = [runA, runB, laterRun];
      const prepared: number[] = [];
      for (const run of seasons) prepared.push(await prepare(as(admin), run));
      await expectOthersRefused(world, (caller) => call(caller, runA, prepared[0]));
      for (const [index, run] of seasons.entries()) {
        const before = await everyRow();
        await call(manager, run, prepared[index]);
        expect(await everyRow()).not.toEqual(before);
      }
    },
  );
});

/** Each names a row of `b` beside an id of `a`. */
const MIXED: Record<string, (caller: Caller, a: Run, b: Run) => Promise<unknown>> = {
  'a new game of season A with a team of B': (c, a, b) =>
    c.mutation(api.leagueGames.create, {
      seasonId: a.seasonId,
      ...a.newValues,
      teamBId: b.teamId,
    }),
  'a game of A changed to a team of B': (c, a, b) =>
    c.mutation(api.leagueGames.update, {
      gameId: a.draftGameId,
      ...a.values,
      teamBId: b.teamId,
    }),
  'a game of B changed to the teams of A': (c, a, b) =>
    c.mutation(api.leagueGames.update, { gameId: b.draftGameId, ...a.values }),
  'an undone change that puts a team of B in a game of A': (c, a, b) =>
    c.mutation(api.leagueGames.undoUpdate, {
      gameId: a.draftGameId,
      earlier: { ...a.values, teamBId: b.teamId },
      written: { ...a.values, status: 'draft' },
    }),
  'an undone delete in A of a game of B': (c, a, b) =>
    c.mutation(api.leagueGames.undoRemove, { seasonId: a.seasonId, game: b.newValues }),
  'an undone delete of drafts in A with a game of B': (c, a, b) =>
    c.mutation(api.leagueGames.undoRemoveDrafts, {
      seasonId: a.seasonId,
      games: [a.newValues, b.newValues],
    }),
  'games made in A for the teams of B': (c, a, b) =>
    c.mutation(api.leagueGames.generate, { ...generateArgs(b), seasonId: a.seasonId }),
  'an undone generate in A with a game of B': (c, a, b) =>
    c.mutation(api.leagueGames.undoGenerate, {
      seasonId: a.seasonId,
      made: [{ gameId: b.draftGameId, ...b.values }],
    }),
  'a result of a game of B for a team of A': (c, a, b) =>
    c.mutation(api.leagueGames.enterForfeit, {
      gameId: b.playedGameId,
      forfeitTeamId: a.teamId,
    }),
  'stats of a game of B for a team of A': (c, a, b) =>
    c.mutation(api.statLines.save, { gameId: b.playedGameId, teamId: a.teamId, lines: [] }),
  'stats of a game of A for a team of B': (c, a, b) =>
    c.mutation(api.statLines.save, { gameId: a.playedGameId, teamId: b.teamId, lines: [] }),
  'a free agent of B placed on a team of A': (c, a, b) =>
    c.mutation(api.freeAgents.place, { freeAgentId: b.freeAgentId, teamId: a.teamId }),
  'a free agent of A placed on a team of B': (c, a, b) =>
    c.mutation(api.freeAgents.place, { freeAgentId: a.freeAgentId, teamId: b.teamId }),
};

describe('a row of another season beside an id of the manager’s season', () => {
  test.each(Object.entries(MIXED))(
    'refuses %s, in the same league and in another, and writes nothing',
    async (_, call) => {
      const { manager, runA, runB, otherRun, everyRow } = await seasonWorld();
      const before = await everyRow();
      await expect(call(manager, runA, runB)).rejects.toThrow();
      await expect(call(manager, runA, otherRun)).rejects.toThrow();
      expect(await everyRow()).toEqual(before);
    },
  );
});

describe('the season page of a draft season', () => {
  test('answers forbidden with none of its fields to a manager of another league, and null to an outsider', async () => {
    const { others, as, stranger, t, runB } = await seasonWorld();
    const view = (caller: Pick<Caller, 'query'>) =>
      caller.query(api.seasons.getOrganizerView, runB.draftSlugs);
    const failure: unknown = await view(others['a manager of another league']).catch(
      (error: unknown) => error,
    );
    expect((failure as ConvexError<Record<string, string>>).data).toEqual({ code: FORBIDDEN_CODE });
    expect(String(failure)).not.toContain('Draft B');
    expect(await view(as(stranger))).toBeNull();
    expect(await view(t)).toBeNull();
  });
});

describe('a league kept on a membership of another organization', () => {
  test('gives none of its seasons', async () => {
    const { t, as, foreignAdmin, b, league, runA, everyRow } = await seasonWorld();
    await t.run(async (ctx) => {
      const membership = (await ctx.db
        .query('memberships')
        .withIndex('by_userId_and_organizationId', (q) =>
          q.eq('userId', foreignAdmin.userId).eq('organizationId', b),
        )
        .unique())!;
      await ctx.db.patch('memberships', membership._id, {
        role: 'assigned',
        leagueIds: [league._id],
      });
    });
    const before = await everyRow();
    const caller = as(foreignAdmin);
    expect(await isRefused(SEASON_WORK['seasons.setMaxTeams'](caller, runA))).toBe(true);
    expect(await isRefused(SEASON_WORK['teams.getForMember'](caller, runA))).toBe(true);
    expect(await everyRow()).toEqual(before);
  });
});

describe('publishing a season', () => {
  const statusOf = ({ t }: World, seasonId: Id<'seasons'>) =>
    t.run(async (ctx) => (await ctx.db.get('seasons', seasonId))!.status);

  test('the league’s manager publishes a draft season of a published league', async () => {
    const world = await seasonWorld();
    await world.manager.mutation(api.seasons.publish, { seasonId: world.runA.draftId });
    expect(await statusOf(world, world.runA.draftId)).toBe('published');
  });

  test('is refused while the league is a draft', async () => {
    const world = await seasonWorld();
    await world.t.run((ctx) => ctx.db.patch('leagues', world.league._id, { status: 'draft' }));
    await expect(
      world.manager.mutation(api.seasons.publish, { seasonId: world.runA.draftId }),
    ).rejects.toThrow('Publish the league first');
    expect(await statusOf(world, world.runA.draftId)).toBe('draft');
  });
});
