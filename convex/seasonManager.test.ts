/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id, TableNames } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { insertMembership } from './lib/memberships';
import { feesOf } from './lib/priceWrites';
import { planRoundRobin } from './lib/roundRobin';
import {
  addMinorEntry,
  addRosterEntry,
  insertFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  registerTeamOrJoinWaitlist,
} from './lib/rosterWrites';
import { insertSeason } from './lib/tenantWrites';
import { connectAccounts, stubPaymentEnv } from './paymentWorld.setup';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import schema from './schema';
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
const LEAGUE_SLUGS = { orgSlug: 'org-a', leagueSlug: 'coed-4s' };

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
    slugs: { ...LEAGUE_SLUGS, seasonSlug: season.slug },
    draftId: draft._id,
    draftSlugs: { ...LEAGUE_SLUGS, seasonSlug: draft.slug },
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

/** A league with the seasons of `a`, which the manager runs, and those of `b`, which someone else runs. */
async function seasonWorld() {
  const world = await tournamentWorld();
  const { t } = world;
  const made = await t.run(async (ctx) => {
    await connectAccounts(ctx, world);
    const league = (await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', world.a).eq('slug', 'coed-4s'),
      )
      .unique())!;
    const a = await insertRun(ctx, league, 'A');
    const b = await insertRun(ctx, league, 'B');
    await insertMembership(ctx, world.player.userId, world.a, 'assigned', {
      seasonIds: [a.seasonId, a.draftId],
    });
    return { league, runA: a, runB: b };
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
  return { ...world, ...made, manager: world.as(world.player), everyRow };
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

/** What a manager of one season may do there. */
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

/** What stays with a manager of the whole league, an admin, or an owner. */
const LEAGUE_WORK: Record<string, (caller: Caller, world: World) => Promise<unknown>> = {
  'leagues.getOrganizerContext': (c) => c.query(api.leagues.getOrganizerContext, LEAGUE_SLUGS),
  'leagues.update': (c, { league }) =>
    c.mutation(api.leagues.update, {
      leagueId: league._id,
      name: 'Renamed',
      gender: 'coed',
      playersPerSide: 4,
      level: 'open',
      ageGroup: 'adult',
    }),
  'leagues.undoUpdate': (c, { league }) => {
    const values = {
      name: league.name,
      gender: league.gender,
      playersPerSide: league.playersPerSide,
      level: league.level,
      ageGroup: league.ageGroup,
    };
    return c.mutation(api.leagues.undoUpdate, {
      leagueId: league._id,
      league: values,
      draftSeasons: [],
      written: values,
    });
  },
  'leagues.publish': (c, { league }) => c.mutation(api.leagues.publish, { leagueId: league._id }),
  'seasons.create': (c, { league }) =>
    c.mutation(api.seasons.create, {
      leagueId: league._id,
      name: 'New season',
      slug: 'new-season',
      startDate: DATES.startDate,
      endDate: DATES.endDate,
      registrationDeadline: DATES.registrationDeadline,
    }),
  'seasons.isSlugAvailable': (c, { league }) =>
    c.query(api.seasons.isSlugAvailable, { leagueId: league._id, slug: 'new-season' }),
  'seasons.getPricing': (c, { league }) =>
    c.query(api.seasons.getPricing, { leagueId: league._id }),
  'seasons.listForOrganizer': (c, { league }) =>
    c.query(api.seasons.listForOrganizer, { leagueId: league._id }),
};

describe('a manager of one season', () => {
  test.each(Object.entries(SEASON_WORK))(
    'may call %s for that season, and not for another season of the league',
    async (_, call) => {
      const { manager, runA, runB, everyRow } = await seasonWorld();
      const before = await everyRow();
      expect(await isRefused(call(manager, runB))).toBe(true);
      expect(await everyRow()).toEqual(before);
      await call(manager, runA);
    },
  );

  test.each(Object.entries(AFTER_ADMIN))(
    'may call %s for that season, and not for another season of the league',
    async (_, { prepare, call }) => {
      const { manager, admin, as, runA, runB, everyRow } = await seasonWorld();
      const preparedB = await prepare(as(admin), runB);
      const preparedA = await prepare(as(admin), runA);
      const before = await everyRow();
      expect(await isRefused(call(manager, runB, preparedB))).toBe(true);
      expect(await everyRow()).toEqual(before);
      await call(manager, runA, preparedA);
      expect(await everyRow()).not.toEqual(before);
    },
  );

  test.each(Object.entries(LEAGUE_WORK))('may not call %s', async (_, call) => {
    const world = await seasonWorld();
    const before = await world.everyRow();
    expect(await isRefused(call(world.manager, world))).toBe(true);
    expect(await world.everyRow()).toEqual(before);
  });
});

/** Each names a row of season B beside an id of season A. */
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
  test.each(Object.entries(MIXED))('refuses %s, and writes nothing', async (_, call) => {
    const { manager, runA, runB, everyRow } = await seasonWorld();
    const before = await everyRow();
    await expect(call(manager, runA, runB)).rejects.toThrow();
    expect(await everyRow()).toEqual(before);
  });
});

describe('the season page', () => {
  const view = (caller: Pick<Caller, 'query'>, slugs: Run['slugs']) =>
    caller.query(api.seasons.getOrganizerView, slugs);

  test('says of the league what the page needs, and whether the caller runs it', async () => {
    const { manager, as, leagueOrganizer, runA } = await seasonWorld();
    const seen = (await view(manager, runA.slugs))!.league;
    expect(seen).toMatchObject({
      name: 'Coed 4s',
      slug: 'coed-4s',
      status: 'published',
      role: 'assigned',
      organization: { name: 'Org A', slug: 'org-a' },
      viewerCanManage: false,
    });
    expect((await view(as(leagueOrganizer), runA.slugs))!.league).toEqual({
      ...seen,
      viewerCanManage: true,
    });
  });

  test('a season added to the league later opens for the league’s manager, and not for theirs', async () => {
    const { t, as, manager, leagueOrganizer, league } = await seasonWorld();
    await t.run((ctx) =>
      insertSeason(ctx, league, { ...DATES, name: 'Later', slug: 'later' }, 'published'),
    );
    const slugs = { ...LEAGUE_SLUGS, seasonSlug: 'later' };
    expect(await isRefused(view(manager, slugs))).toBe(true);
    expect(await view(as(leagueOrganizer), slugs)).toMatchObject({ slug: 'later' });
  });

  test('another draft season answers forbidden with none of its fields, and null to an outsider', async () => {
    const { manager, as, stranger, t, runB } = await seasonWorld();
    const failure: unknown = await view(manager, runB.draftSlugs).catch((error: unknown) => error);
    expect((failure as ConvexError<Record<string, string>>).data).toEqual({ code: FORBIDDEN_CODE });
    expect(String(failure)).not.toContain('Draft B');
    expect(await view(as(stranger), runB.draftSlugs)).toBeNull();
    expect(await view(t, runB.draftSlugs)).toBeNull();
  });
});

describe('a season kept on a membership of another organization', () => {
  test('gives nothing', async () => {
    const { t, as, foreignAdmin, b, runA, everyRow } = await seasonWorld();
    await t.run(async (ctx) => {
      const membership = (await ctx.db
        .query('memberships')
        .withIndex('by_userId_and_organizationId', (q) =>
          q.eq('userId', foreignAdmin.userId).eq('organizationId', b),
        )
        .unique())!;
      await ctx.db.patch('memberships', membership._id, {
        role: 'assigned',
        seasonIds: [runA.seasonId],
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

  test('its manager publishes a draft season of a published league', async () => {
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
