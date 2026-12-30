import { v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import {
  requireGameOrganizer,
  requireProgramOrganizerOrForbidden,
  requireStaffOrForbidden,
  requireTournamentOrganizer,
} from './lib/access';
import { requireNotArchived } from './lib/archived';
import { BRACKET_MESSAGES, MIN_BRACKET_TEAMS, seedOrderOfBracket } from './lib/bracket';
import { playoffRoundName } from './lib/doubleBracket';
import {
  POOL_MESSAGES,
  checkPoolSizes,
  checkSplit,
  gamesMatchPools,
  poolSizesAfterMove,
  poolValidator,
  restoredPoolsIssue,
} from './lib/pools';
import {
  checkedResult,
  resultFrom,
  refuseUnlessReady,
  saveFor,
  savedValidator,
  storedResultValidator,
} from './lib/gameResults';
import { checkAdvance } from './lib/poolBracket';
import { registrationIsOpen } from './lib/registration';
import { reportViewsByGame, reportViewValidator } from './lib/scoreReports';
import { findOrganizationBySlug } from './lib/seasonLookup';
import { scoreValidator } from './lib/sports';
import { findTournamentBySlugs, tournamentSlugsValidator } from './lib/tournamentLookup';
import { poolResults, replaceBracketFromPools } from './lib/tournamentPoolBracket';
import {
  assignPools,
  clearPools,
  moveToPool,
  poolGames,
  poolHasResult,
  poolPlay,
  poolSetup,
  refusePool,
  replacePoolGames,
  restorePools,
} from './lib/tournamentPools';
import {
  allPlayoffGames,
  bracketExists,
  bracketGames,
  bracketHasResult,
  championOf,
  clearResult,
  type PlayoffGames,
  gameHasResult,
  playoffGames,
  playoffRoundsOf,
  refuseBracket,
  replaceBracket,
  saveResult,
  saveSeeds,
  storedResultOf,
  tournamentTeams,
} from './lib/tournamentBracket';

const gameTeamValidator = v.union(v.null(), v.object({ teamId: v.id('teams'), name: v.string() }));

const resultViewValidator = v.object({
  score: scoreValidator,
  forfeitTeamId: v.union(v.null(), v.id('teams')),
  /** What an Undo or a Clear sends back as `expected`, so it acts only on this result. */
  resultEnteredAt: v.number(),
});

const bracketGameValidator = v.object({
  gameId: v.id('tournamentGames'),
  slot: v.number(),
  teams: v.array(gameTeamValidator),
  winnerTeamId: v.union(v.null(), v.id('teams')),
  result: v.union(v.null(), resultViewValidator),
  /** A later game has a result, so Undo, Clear, and Correct are refused. */
  locked: v.boolean(),
  /** Why the game is locked: the next game, or for a double-elimination bracket the game the loser went to; absent while it is not. */
  lockedBy: v.optional(v.union(v.literal('next'), v.literal('loser'))),
  reports: v.array(reportViewValidator),
});

const bracketRoundValidator = v.object({
  round: v.number(),
  name: v.string(),
  games: v.array(bracketGameValidator),
});

const setupValidator = v.object({
  seeds: v.array(v.object({ teamId: v.id('teams'), name: v.string(), rosterCount: v.number() })),
  unconfirmedCount: v.number(),
  bracket: v.union(
    v.null(),
    v.object({
      hasResult: v.boolean(),
      /** The team that wins the tournament, once it is decided. */
      winner: v.union(v.null(), gameTeamValidator),
      /** The winners' bracket, which a single-elimination bracket is entirely. */
      rounds: v.array(bracketRoundValidator),
      /** Set for double elimination, with the losers' bracket and the grand final's one or two games. */
      bracketType: v.optional(v.literal('double')),
      losersRounds: v.optional(v.array(bracketRoundValidator)),
      grandFinalRounds: v.optional(v.array(bracketRoundValidator)),
    }),
  ),
});

function resultViewOf(game: Doc<'tournamentGames'>) {
  const stored = storedResultOf(game);
  return (
    stored && {
      score: stored.score,
      forfeitTeamId: stored.forfeitTeamId ?? null,
      // The one writer sets the time with the score, so 0 only satisfies the optional field's type.
      resultEnteredAt: game.resultEnteredAt ?? 0,
    }
  );
}

type GamesById = ReadonlyMap<Id<'tournamentGames'>, Doc<'tournamentGames'>>;

function nextHasResult(game: Doc<'tournamentGames'>, byId: GamesById): boolean {
  const next = game.nextGameId && byId.get(game.nextGameId);
  return next ? gameHasResult(next) : false;
}

function loserGamePlayed(game: Doc<'tournamentGames'>, byId: GamesById): boolean {
  const next = game.loserNextGameId && byId.get(game.loserNextGameId);
  return next ? gameHasResult(next) : false;
}

async function bracketView(
  ctx: QueryCtx,
  playoff: PlayoffGames,
  teamNames: ReadonlyMap<Id<'teams'>, string>,
) {
  const games = allPlayoffGames(playoff);
  const names = new Map(teamNames);
  for (const teamId of games.flatMap((game) => game.teamIds)) {
    if (teamId === null || names.has(teamId)) continue;
    names.set(teamId, (await ctx.db.get('teams', teamId))?.name ?? '');
  }
  const reports = await reportViewsByGame(ctx, games, names);
  const byId = new Map(games.map((game) => [game._id, game]));
  const rounds = playoffRoundsOf(playoff);
  const gameView = (game: Doc<'tournamentGames'>) => {
    const lockedByNext = nextHasResult(game, byId);
    const lockedByLoser = loserGamePlayed(game, byId);
    return {
      gameId: game._id,
      slot: game.slot,
      teams: game.teamIds.map((teamId) =>
        teamId === null ? null : { teamId, name: names.get(teamId) ?? '' },
      ),
      winnerTeamId: game.winnerTeamId ?? null,
      result: gameHasResult(game) ? resultViewOf(game) : null,
      locked: lockedByNext || lockedByLoser,
      ...((lockedByNext || lockedByLoser) && {
        lockedBy: lockedByNext ? ('next' as const) : ('loser' as const),
      }),
      reports: reports.get(game._id) ?? [],
    };
  };
  const roundsOf = (stageGames: readonly Doc<'tournamentGames'>[], total: number) =>
    Array.from({ length: total }, (_, index) => ({
      round: index + 1,
      name: playoffRoundName({ stage: stageGames[0].stage, round: index + 1 }, rounds),
      games: stageGames.filter((game) => game.round === index + 1).map(gameView),
    }));
  const winnerTeamId = championOf(playoff);
  return {
    hasResult: bracketHasResult(games),
    winner: winnerTeamId ? { teamId: winnerTeamId, name: names.get(winnerTeamId) ?? '' } : null,
    rounds: roundsOf(playoff.winners, rounds.winners),
    ...(rounds.double && {
      bracketType: 'double' as const,
      losersRounds: playoff.losers.length > 0 ? roundsOf(playoff.losers, rounds.losers) : [],
      grandFinalRounds: roundsOf(playoff.grandFinal, playoff.grandFinal.length),
    }),
  };
}

export const getSetup = query({
  args: tournamentSlugsValidator.fields,
  returns: v.union(v.null(), setupValidator),
  handler: async (ctx, { orgSlug, tournamentSlug }) => {
    const organization = await findOrganizationBySlug(ctx, orgSlug);
    // Null for any caller: the public page already shows whether the organization exists.
    if (!organization) return null;
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) {
      // Only staff learn that a web address is unused.
      await requireStaffOrForbidden(ctx, organization._id);
      return null;
    }
    await requireProgramOrganizerOrForbidden(ctx, found.program);
    const { tournament } = found;
    const { seeds, unconfirmed } = await tournamentTeams(ctx, tournament);
    const playoff = await playoffGames(ctx, tournament._id);
    return {
      seeds: seeds.map((team) => ({
        teamId: team._id,
        name: team.name,
        rosterCount: team.rosterCount,
      })),
      unconfirmedCount: unconfirmed.length,
      bracket:
        playoff.winners.length === 0
          ? null
          : await bracketView(ctx, playoff, new Map(seeds.map((team) => [team._id, team.name]))),
    };
  },
});

/** The answer names the new place, so the page can announce it. */
export const moveSeed = mutation({
  args: {
    tournamentId: v.id('tournaments'),
    teamId: v.id('teams'),
    direction: v.union(v.literal('up'), v.literal('down')),
  },
  returns: v.object({ seed: v.number(), seedCount: v.number() }),
  handler: async (ctx, { tournamentId, teamId, direction }) => {
    const { tournament } = requireNotArchived(await requireTournamentOrganizer(ctx, tournamentId));
    const team = await ctx.db.get('teams', teamId);
    if (team?.tournamentId !== tournament._id) throw new Error('Not allowed');
    if (
      bracketHasResult(await bracketGames(ctx, tournament._id)) ||
      poolHasResult(await poolGames(ctx, tournament._id))
    ) {
      refuseBracket({ code: 'seedsLocked', message: BRACKET_MESSAGES.seedsLocked });
    }
    const { seeds } = await tournamentTeams(ctx, tournament);
    const index = seeds.findIndex((seeded) => seeded._id === teamId);
    if (index === -1) {
      refuseBracket({ code: 'notSeeded', message: BRACKET_MESSAGES.notSeeded(team.name) });
    }
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0) {
      refuseBracket({ code: 'firstSeed', message: BRACKET_MESSAGES.firstSeed(team.name) });
    }
    if (target >= seeds.length) {
      refuseBracket({ code: 'lastSeed', message: BRACKET_MESSAGES.lastSeed(team.name) });
    }
    const moved = [...seeds];
    [moved[index], moved[target]] = [moved[target], moved[index]];
    await saveSeeds(ctx, moved);
    return { seed: target + 1, seedCount: moved.length };
  },
});

/** An existing bracket is replaced only when the caller says so, after the page has asked the organizer to confirm. */
export const createBracket = mutation({
  args: { tournamentId: v.id('tournaments'), replace: v.optional(v.boolean()) },
  returns: v.object({ gameCount: v.number(), replaced: v.boolean() }),
  handler: async (ctx, { tournamentId, replace }) => {
    const { tournament } = requireNotArchived(await requireTournamentOrganizer(ctx, tournamentId));
    if (tournament.structure === 'pools') {
      refusePool({ code: 'poolsFirst', message: POOL_MESSAGES.poolsFirst });
    }
    const { seeds } = await tournamentTeams(ctx, tournament);
    if (seeds.length < MIN_BRACKET_TEAMS) {
      refuseBracket({ code: 'tooFewTeams', message: BRACKET_MESSAGES.tooFewTeams });
    }
    if (registrationIsOpen(tournament, Date.now())) {
      refuseBracket({
        code: 'registrationOpen',
        message: BRACKET_MESSAGES.registrationOpen(tournament.registrationDeadline),
      });
    }
    const existing = allPlayoffGames(await playoffGames(ctx, tournament._id));
    if (bracketHasResult(existing)) {
      refuseBracket({ code: 'resultEntered', message: BRACKET_MESSAGES.resultEntered });
    }
    if (existing.length > 0 && replace !== true) {
      refuseBracket({ code: 'bracketExists', message: BRACKET_MESSAGES.bracketExists });
    }
    const gameCount = await replaceBracket(ctx, tournament, seeds, existing);
    return { gameCount, replaced: existing.length > 0 };
  },
});

const resultArgs = {
  gameId: v.id('tournamentGames'),
  score: v.optional(scoreValidator),
  forfeitTeamId: v.optional(v.id('teams')),
};

export const enterResult = mutation({
  args: resultArgs,
  returns: savedValidator,
  handler: async (ctx, { gameId, score, forfeitTeamId }) => {
    const access = requireNotArchived(await requireGameOrganizer(ctx, gameId));
    return saveFor(ctx, access, { score, forfeitTeamId }, false);
  },
});

export const correctResult = mutation({
  args: resultArgs,
  returns: savedValidator,
  handler: async (ctx, { gameId, score, forfeitTeamId }) => {
    const access = requireNotArchived(await requireGameOrganizer(ctx, gameId));
    return saveFor(ctx, access, { score, forfeitTeamId }, true);
  },
});

export const undoResult = mutation({
  args: {
    gameId: v.id('tournamentGames'),
    restore: v.optional(storedResultValidator),
    // The `resultEnteredAt` the page was shown. Absent from the previous release's frontend, which acts on whatever the game holds.
    expected: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { gameId, restore, expected }) => {
    const { game, tournament, program, user } = requireNotArchived(
      await requireGameOrganizer(ctx, gameId),
    );
    await refuseUnlessReady(ctx, game, true);
    if (expected !== undefined && game.resultEnteredAt !== expected) {
      refuseBracket({ code: 'resultChanged', message: BRACKET_MESSAGES.resultChanged });
    }
    if (restore) {
      // The score of a forfeit is rebuilt, so a restore cannot store a forfeit with a score the sport does not give.
      const result =
        restore.forfeitTeamId === undefined
          ? checkedResult(game, tournament, program.sport, restore)
          : resultFrom(game, tournament, program.sport, { forfeitTeamId: restore.forfeitTeamId });
      await saveResult(ctx, game, { ...result, enteredBy: user._id });
    } else {
      await clearResult(ctx, game);
    }
    return null;
  },
});

const poolTeamValidator = v.object({
  teamId: v.id('teams'),
  name: v.string(),
  rosterCount: v.number(),
  /** The team's place in the seed order of the confirmed teams, from 1; 0 for a team that is not confirmed. */
  seed: v.number(),
  /** Set for a team that is in its pool only because of the games it is in. */
  notConfirmed: v.optional(v.literal(true)),
});

const poolsValidator = v.object({
  confirmedCount: v.number(),
  /** The unconfirmed teams that are in no pool game. */
  unconfirmedCount: v.number(),
  pools: v.array(
    v.object({
      pool: poolValidator,
      teams: v.array(poolTeamValidator),
      games: v.array(
        v.object({
          gameId: v.id('tournamentGames'),
          round: v.number(),
          slot: v.number(),
          teams: v.array(gameTeamValidator),
          /** `null` for a game with no result, and for a tie. */
          winnerTeamId: v.union(v.null(), v.id('teams')),
          result: v.union(v.null(), resultViewValidator),
          /** The bracket exists, so the result cannot change. */
          locked: v.boolean(),
          reports: v.array(reportViewValidator),
        }),
      ),
    }),
  ),
  /** Every confirmed team in seed order, which the split follows. */
  seeds: v.array(poolTeamValidator),
  /** The confirmed teams that no pool holds. */
  unassigned: v.array(poolTeamValidator),
  gamesCreated: v.boolean(),
  /** The games are the round robin of the pools as they stand. */
  gamesCurrent: v.boolean(),
  hasResult: v.boolean(),
});

export const getPools = query({
  args: tournamentSlugsValidator.fields,
  returns: v.union(v.null(), poolsValidator),
  handler: async (ctx, { orgSlug, tournamentSlug }) => {
    const organization = await findOrganizationBySlug(ctx, orgSlug);
    // Null for any caller: the public page already shows whether the organization exists.
    if (!organization) return null;
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) {
      // Only staff learn that a web address is unused.
      await requireStaffOrForbidden(ctx, organization._id);
      return null;
    }
    await requireProgramOrganizerOrForbidden(ctx, found.program);
    const { tournament } = found;
    const setup = await poolPlay(ctx, tournament);
    const { games } = setup;
    const seedOf = new Map(setup.seeds.map((team, index) => [team._id, index + 1]));
    const names = new Map(
      [...setup.seeds, ...setup.unconfirmed].map((team) => [team._id, team.name]),
    );
    const reports = await reportViewsByGame(ctx, games, names);
    const bracketMade = await bracketExists(ctx, tournament._id);
    const teamView = (team: Doc<'teams'>) => ({
      teamId: team._id,
      name: team.name,
      rosterCount: team.rosterCount,
      seed: seedOf.get(team._id) ?? 0,
      ...(setup.kept.has(team._id) && { notConfirmed: true as const }),
    });
    return {
      confirmedCount: setup.seeds.length,
      unconfirmedCount: setup.unconfirmed.length - setup.kept.size,
      pools: [...setup.pools].map(([pool, teams]) => ({
        pool,
        teams: teams.map(teamView),
        games: games
          .filter((game) => game.pool === pool)
          .map((game) => ({
            gameId: game._id,
            round: game.round,
            slot: game.slot,
            teams: game.teamIds.map((teamId) =>
              teamId === null ? null : { teamId, name: names.get(teamId) ?? '' },
            ),
            winnerTeamId: game.winnerTeamId ?? null,
            result: gameHasResult(game) ? resultViewOf(game) : null,
            locked: bracketMade,
            reports: reports.get(game._id) ?? [],
          })),
      })),
      seeds: setup.seeds.map(teamView),
      unassigned: setup.unassigned.map(teamView),
      gamesCreated: games.length > 0,
      gamesCurrent:
        games.length > 0 &&
        setup.unassigned.length === 0 &&
        gamesMatchPools(
          new Map([...setup.pools].map(([pool, teams]) => [pool, teams.map((team) => team._id)])),
          games.flatMap((game) => (game.pool ? [{ pool: game.pool, teamIds: game.teamIds }] : [])),
        ),
      hasResult: poolHasResult(games),
    };
  },
});

async function refuseUnlessPoolsOpenToChange(
  ctx: MutationCtx,
  tournament: Doc<'tournaments'>,
): Promise<void> {
  if (tournament.structure !== 'pools') {
    refusePool({ code: 'notPools', message: POOL_MESSAGES.notPools });
  }
  if (poolHasResult(await poolGames(ctx, tournament._id))) {
    refusePool({ code: 'poolResultEntered', message: POOL_MESSAGES.poolResultEntered });
  }
}

function refuseWhileRegistrationIsOpen(tournament: Doc<'tournaments'>): void {
  if (registrationIsOpen(tournament, Date.now())) {
    refusePool({
      code: 'poolRegistrationOpen',
      message: POOL_MESSAGES.poolRegistrationOpen(tournament.registrationDeadline),
    });
  }
}

const poolChangeValidator = v.object({
  teamId: v.id('teams'),
  pool: v.union(poolValidator, v.null()),
});

/** What `undoSplitPools` takes back: the pools the split replaced, the ones it wrote, and the games it left in place. */
const splitUndoValidator = v.object({
  earlier: v.array(poolChangeValidator),
  written: v.array(poolChangeValidator),
  gameIds: v.array(v.id('tournamentGames')),
});

/** Replaces any earlier split; the games already created stay until they are recreated. */
export const splitPools = mutation({
  args: { tournamentId: v.id('tournaments'), poolCount: v.number() },
  returns: v.object({
    poolCount: v.number(),
    teamCount: v.number(),
    undo: splitUndoValidator,
  }),
  handler: async (ctx, { tournamentId, poolCount }) => {
    const { tournament } = requireNotArchived(await requireTournamentOrganizer(ctx, tournamentId));
    await refuseUnlessPoolsOpenToChange(ctx, tournament);
    refuseWhileRegistrationIsOpen(tournament);
    const setup = await poolSetup(ctx, tournament);
    const issue = checkSplit(setup.seeds.length, poolCount);
    if (issue) refusePool(issue);
    const { earlier, written } = await assignPools(ctx, setup, poolCount);
    const games = await poolGames(ctx, tournament._id);
    return {
      poolCount,
      teamCount: setup.seeds.length,
      undo: { earlier, written, gameIds: games.map((game) => game._id) },
    };
  },
});

/** Restores the pools a split replaced, only while the teams and the pool games are as the split left them. */
export const undoSplitPools = mutation({
  args: { tournamentId: v.id('tournaments'), ...splitUndoValidator.fields },
  returns: v.null(),
  handler: async (ctx, { tournamentId, earlier, written, gameIds }) => {
    const { tournament } = requireNotArchived(await requireTournamentOrganizer(ctx, tournamentId));
    await refuseUnlessPoolsOpenToChange(ctx, tournament);
    const teamIds = new Set(written.map((change) => change.teamId));
    const sameTeamIds =
      teamIds.size === written.length &&
      new Set(earlier.map((change) => change.teamId)).size === teamIds.size &&
      earlier.every((change) => teamIds.has(change.teamId));
    if (!sameTeamIds) throw new Error('Not allowed');
    const current = new Map<Id<'teams'>, Doc<'teams'>>();
    for (const teamId of teamIds) {
      const team = await ctx.db.get('teams', teamId);
      if (team?.tournamentId !== tournament._id) throw new Error('Not allowed');
      current.set(teamId, team);
    }
    const games = await poolGames(ctx, tournament._id);
    const sameGames =
      games.length === gameIds.length && games.every((game) => gameIds.includes(game._id));
    const sameTeams = written.every(
      (change) => (current.get(change.teamId)!.pool ?? null) === change.pool,
    );
    if (!sameGames || !sameTeams) {
      refusePool({ code: 'poolsChanged', message: POOL_MESSAGES.poolsChanged });
    }
    const { seeds, unconfirmed, kept } = await poolPlay(ctx, tournament);
    const confirmed = new Set(seeds.map((team) => team._id));
    // A team that is not confirmed goes back only to the pool of the games it is still in.
    const restored = earlier.map(({ teamId, pool }) => ({
      teamId,
      pool: confirmed.has(teamId) || kept.get(teamId) === pool ? pool : null,
    }));
    const poolOf = new Map(restored.map((change) => [change.teamId, change.pool]));
    const inPools = [...seeds, ...unconfirmed.filter((team) => kept.has(team._id))];
    const pools = inPools.flatMap((team) => {
      const pool = poolOf.has(team._id) ? poolOf.get(team._id) : team.pool;
      return pool ? [pool] : [];
    });
    if (pools.length > 0) {
      const issue = restoredPoolsIssue(pools);
      if (issue) refusePool(issue);
    }
    await restorePools(ctx, restored);
    return null;
  },
});

/** The answer names the new pool, so the page can announce it. */
export const movePoolTeam = mutation({
  args: { tournamentId: v.id('tournaments'), teamId: v.id('teams'), pool: poolValidator },
  returns: v.object({ pool: poolValidator, poolTeamCount: v.number() }),
  handler: async (ctx, { tournamentId, teamId, pool }) => {
    const { tournament } = requireNotArchived(await requireTournamentOrganizer(ctx, tournamentId));
    const team = await ctx.db.get('teams', teamId);
    if (team?.tournamentId !== tournament._id) throw new Error('Not allowed');
    await refuseUnlessPoolsOpenToChange(ctx, tournament);
    const from = team.pool;
    const { pools } = await poolSetup(ctx, tournament);
    if (
      team.confirmedAt === undefined &&
      (from !== undefined || (await poolPlay(ctx, tournament)).kept.has(team._id))
    ) {
      refusePool({ code: 'notConfirmed', message: POOL_MESSAGES.notConfirmedToMove(team.name) });
    }
    if (from === undefined) {
      refusePool({ code: 'notInPools', message: POOL_MESSAGES.notInPools(team.name) });
    }
    if (from === pool) {
      refusePool({ code: 'samePool', message: POOL_MESSAGES.samePool(team.name, pool) });
    }
    if (!pools.has(pool)) {
      refusePool({ code: 'noSuchPool', message: POOL_MESSAGES.noSuchPool(pool) });
    }
    const names = [...pools.keys()];
    const sizes = poolSizesAfterMove(
      names.map((name) => pools.get(name)!.length),
      names.indexOf(from),
      names.indexOf(pool),
    );
    const issue = checkPoolSizes(sizes);
    if (issue) refusePool(issue);
    await moveToPool(ctx, team, pool);
    return { pool, poolTeamCount: sizes[names.indexOf(pool)] };
  },
});

/** Existing pool games are replaced only when the caller says so, after the page has asked the organizer to confirm. */
export const createPoolGames = mutation({
  args: { tournamentId: v.id('tournaments'), replace: v.optional(v.boolean()) },
  returns: v.object({ gameCount: v.number(), replaced: v.boolean() }),
  handler: async (ctx, { tournamentId, replace }) => {
    const { tournament } = requireNotArchived(await requireTournamentOrganizer(ctx, tournamentId));
    await refuseUnlessPoolsOpenToChange(ctx, tournament);
    refuseWhileRegistrationIsOpen(tournament);
    const setup = await poolSetup(ctx, tournament);
    if (setup.pools.size === 0 || setup.unassigned.length > 0) {
      refusePool({ code: 'notSplit', message: POOL_MESSAGES.notSplit });
    }
    const issue = checkPoolSizes([...setup.pools.values()].map((teams) => teams.length));
    if (issue) refusePool(issue);
    const existing = await poolGames(ctx, tournament._id);
    if (existing.length > 0 && replace !== true) {
      refusePool({ code: 'poolGamesExist', message: POOL_MESSAGES.poolGamesExist });
    }
    await clearPools(ctx, setup.unconfirmed);
    const gameCount = await replacePoolGames(ctx, tournament._id, setup.pools, existing);
    return { gameCount, replaced: existing.length > 0 };
  },
});

const rankedTeamValidator = v.object({
  teamId: v.id('teams'),
  name: v.string(),
  pool: poolValidator,
  /** The team's place in its pool, from 1. */
  place: v.number(),
  /** Set when the team shares its place in the pool with another: the place, and a `level` that two teams share only when seed order alone put one ahead. */
  tie: v.union(v.null(), v.object({ place: v.number(), level: v.number() })),
  notConfirmed: v.optional(v.literal(true)),
});

export const getPoolBracket = query({
  args: tournamentSlugsValidator.fields,
  returns: v.union(
    v.null(),
    v.object({
      poolCount: v.number(),
      smallestPool: v.number(),
      gamesCreated: v.boolean(),
      gamesWithoutResult: v.number(),
      /** Every team in a pool when every pool game has a confirmed result, else empty: the pool winners first, then the runners-up, and so on. */
      ranked: v.array(rankedTeamValidator),
      /** The existing bracket's teams in seed order, else empty, so the page starts from the bracket it shows. */
      bracketSeeds: v.array(v.id('teams')),
      bracket: setupValidator.fields.bracket,
    }),
  ),
  handler: async (ctx, { orgSlug, tournamentSlug }) => {
    const organization = await findOrganizationBySlug(ctx, orgSlug);
    // Null for any caller: the public page already shows whether the organization exists.
    if (!organization) return null;
    const found = await findTournamentBySlugs(ctx, organization, tournamentSlug);
    if (!found) {
      // Only staff learn that a web address is unused.
      await requireStaffOrForbidden(ctx, organization._id);
      return null;
    }
    await requireProgramOrganizerOrForbidden(ctx, found.program);
    const { tournament, program } = found;
    const results = await poolResults(ctx, tournament, program.sport);
    const smallestPool = results.poolSizes.length > 0 ? Math.min(...results.poolSizes) : 0;
    const ready = results.gameCount > 0 && results.withoutResult === 0;
    const playoff = await playoffGames(ctx, tournament._id);
    return {
      poolCount: results.poolSizes.length,
      smallestPool,
      gamesCreated: results.gameCount > 0,
      gamesWithoutResult: results.withoutResult,
      ranked: ready
        ? results.ranked.map((seed) => ({
            teamId: seed.team._id,
            name: seed.team.name,
            pool: seed.pool,
            place: seed.place,
            tie: seed.tie,
            ...(seed.team.confirmedAt === undefined && { notConfirmed: true as const }),
          }))
        : [],
      bracketSeeds: seedOrderOfBracket(playoff.winners) as Id<'teams'>[],
      bracket:
        playoff.winners.length === 0
          ? null
          : await bracketView(
              ctx,
              playoff,
              new Map(results.ranked.map(({ team }) => [team._id, team.name])),
            ),
    };
  },
});

/** An existing bracket is replaced only when the caller says so, after the page has asked the organizer to confirm. */
export const createBracketFromPools = mutation({
  args: {
    tournamentId: v.id('tournaments'),
    advancePerPool: v.number(),
    /** The teams of the pools in the order the page showed them, so a result corrected since is refused instead of bracketed on old standings. */
    expectedRanking: v.array(v.id('teams')),
    /** The advancing teams in seed order, `advancePerPool` from each pool, which may override who the pool results put through; absent takes the pool results. */
    seedOrder: v.optional(v.array(v.id('teams'))),
    replace: v.optional(v.boolean()),
  },
  returns: v.object({ gameCount: v.number(), replaced: v.boolean(), teamCount: v.number() }),
  handler: async (ctx, { tournamentId, advancePerPool, expectedRanking, seedOrder, replace }) => {
    const { tournament, program } = requireNotArchived(
      await requireTournamentOrganizer(ctx, tournamentId),
    );
    if (tournament.structure !== 'pools') {
      refusePool({ code: 'notPools', message: POOL_MESSAGES.notPools });
    }
    const results = await poolResults(ctx, tournament, program.sport);
    if (results.gameCount === 0) {
      refusePool({ code: 'noPoolGames', message: POOL_MESSAGES.noPoolGames });
    }
    if (results.withoutResult > 0) {
      refusePool({
        code: 'poolGamesPending',
        message: POOL_MESSAGES.poolGamesPending(results.withoutResult),
      });
    }
    const shown = results.ranked.map((seed) => seed.team._id);
    if (
      shown.length !== expectedRanking.length ||
      shown.some((id, i) => id !== expectedRanking[i])
    ) {
      refusePool({ code: 'standingsChanged', message: POOL_MESSAGES.standingsChanged });
    }
    if (registrationIsOpen(tournament, Date.now())) {
      refuseBracket({
        code: 'registrationOpen',
        message: BRACKET_MESSAGES.registrationOpen(tournament.registrationDeadline),
      });
    }
    const issue = checkAdvance(results.poolSizes, advancePerPool);
    if (issue) refusePool(issue);
    const existing = allPlayoffGames(await playoffGames(ctx, tournament._id));
    if (bracketHasResult(existing)) {
      refuseBracket({ code: 'resultEntered', message: BRACKET_MESSAGES.resultEntered });
    }
    if (existing.length > 0 && replace !== true) {
      refuseBracket({ code: 'bracketExists', message: BRACKET_MESSAGES.bracketExists });
    }
    const created = await replaceBracketFromPools(
      ctx,
      tournament,
      results,
      advancePerPool,
      existing,
      seedOrder,
    );
    return { ...created, replaced: existing.length > 0 };
  },
});
