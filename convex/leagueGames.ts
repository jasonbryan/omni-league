import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type QueryCtx } from './_generated/server';
import {
  requireLeagueGameOrganizer,
  requireSeasonOrganizer,
  requireSeasonMemberOrOrganizer,
} from './lib/access';
import { requireNotArchived } from './lib/archived';
import { BRACKET_MESSAGES } from './lib/bracket';
import { forbidden } from './lib/forbidden';
import {
  LEAGUE_GAME_MESSAGES,
  SEASON_GAMES_LIMIT,
  checkLeagueGame,
  firstLeagueGameError,
  leagueGameStatusValidator,
  leagueGameValuesFields,
  leagueGameValuesValidator,
  planPublish,
  type LeagueGameTeam,
  type LeagueGameValues,
} from './lib/leagueGameInput';
import {
  changedResultValidator,
  publicResultOf,
  refuseInvalidLeagueScore,
  refuseLeagueGame,
  refuseStaleResult,
  refuseTeamChangeOfScoredGame,
  refuseUnlessTakesResult,
  resultViewOf,
  saveOutcome,
  storedResultOf,
} from './lib/leagueGameResults';
import {
  REPORTS_PER_LEAGUE_GAME,
  clearGameResult,
  deleteGame,
  insertDraftGame,
  publishGames,
  reportsOfLeagueGame,
  restoreGame,
  updateGame,
} from './lib/leagueGameWrites';
import {
  LEAGUE_RESULT_MESSAGES,
  leagueResultViewValidator,
  outcomeOfForfeit,
  outcomeOfScore,
  setsPerGameOfSeason,
} from './lib/leagueResults';
import { publicSeasonScheduleValidator, type PublicSeasonSchedule } from './lib/publicPage';
import { dateAtUtcMinus12 } from './lib/registration';
import { planRoundRobin, type PlannedGame } from './lib/roundRobin';
import {
  MAX_MEETINGS,
  MAX_START_TIMES,
  checkRoundRobinSettings,
  firstRoundRobinError,
  roundRobinSettingsValidator,
  type RoundRobinSettings,
} from './lib/roundRobinInput';
import { findSeasonBySlugs, seasonSlugsValidator } from './lib/seasonLookup';
import { scoreValidator, sportValidator } from './lib/sports';
import { confirmationFields, teamConfirmation } from './lib/teamConfirmation';

type ReadCtx = Pick<QueryCtx, 'db'>;

const storedGameValidator = v.object({
  ...leagueGameValuesFields,
  status: leagueGameStatusValidator,
});

function refuse(
  code:
    | 'seasonGamesLimit'
    | 'changedSince'
    | 'changedBeforeDelete'
    | 'seasonNotPublished'
    | 'draftsChanged'
    | 'scheduleChanged'
    | 'scheduleMoved',
): never {
  throw new ConvexError({ code, message: LEAGUE_GAME_MESSAGES[code] });
}

function valuesOf(game: Doc<'leagueGames'>): LeagueGameValues {
  const { teamAId, teamBId, date, startTime, locationId } = game;
  return { teamAId, teamBId, date, startTime, locationId };
}

function holds(game: Doc<'leagueGames'>, values: LeagueGameValues): boolean {
  return (
    game.teamAId === values.teamAId &&
    game.teamBId === values.teamBId &&
    game.date === values.date &&
    game.startTime === values.startTime &&
    game.locationId === values.locationId
  );
}

const teamOf = (team: Doc<'teams'>): LeagueGameTeam => ({
  teamId: team._id,
  name: team.name,
  confirmed: team.confirmedAt !== undefined,
});

async function gamesOfTeamOn(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
  date: string,
): Promise<Doc<'leagueGames'>[]> {
  const asTeamA = await ctx.db
    .query('leagueGames')
    .withIndex('by_teamAId_and_date', (q) => q.eq('teamAId', teamId).eq('date', date))
    .take(SEASON_GAMES_LIMIT);
  const asTeamB = await ctx.db
    .query('leagueGames')
    .withIndex('by_teamBId_and_date', (q) => q.eq('teamBId', teamId).eq('date', date))
    .take(SEASON_GAMES_LIMIT);
  return [...asTeamA, ...asTeamB];
}

/** Every write of a game a caller sends checks here, an undo too, so none can name a team or a location from elsewhere. */
async function requireValidGame(
  ctx: ReadCtx,
  { season, league }: { season: Doc<'seasons'>; league: Doc<'leagues'> },
  values: LeagueGameValues,
  { stored, restoring = false }: { stored?: Doc<'leagueGames'>; restoring?: boolean } = {},
): Promise<void> {
  const teams: LeagueGameTeam[] = [];
  const games: Doc<'leagueGames'>[] = [];
  for (const teamId of [values.teamAId, values.teamBId]) {
    const team = await ctx.db.get('teams', teamId);
    if (team?.seasonId !== season._id) throw new Error('Not allowed');
    teams.push(teamOf(team));
    games.push(...(await gamesOfTeamOn(ctx, teamId, values.date)));
  }
  if (!league.locationIds.includes(values.locationId)) throw new Error('Not allowed');
  const refusal = firstLeagueGameError(
    checkLeagueGame(values, {
      today: dateAtUtcMinus12(Date.now()),
      seasonEndDate: season.endDate,
      teams,
      locationIds: league.locationIds,
      games: games.map((game) => ({ ...game, gameId: game._id })),
      stored: stored && { ...stored, gameId: stored._id },
      restoring,
    }),
  );
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  if (refusal) throw new ConvexError({ ...refusal });
}

function gamesOfSeason(ctx: ReadCtx, seasonId: Id<'seasons'>): Promise<Doc<'leagueGames'>[]> {
  return ctx.db
    .query('leagueGames')
    .withIndex('by_seasonId_and_date_and_startTime', (q) => q.eq('seasonId', seasonId))
    .take(SEASON_GAMES_LIMIT);
}

async function requireRoomForGames(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
  count = 1,
): Promise<void> {
  const games = await gamesOfSeason(ctx, seasonId);
  if (games.length + count > SEASON_GAMES_LIMIT) refuse('seasonGamesLimit');
}

function draftsOfSeason(ctx: ReadCtx, seasonId: Id<'seasons'>): Promise<Doc<'leagueGames'>[]> {
  return ctx.db
    .query('leagueGames')
    .withIndex('by_seasonId_and_status_and_date_and_startTime', (q) =>
      q.eq('seasonId', seasonId).eq('status', 'draft'),
    )
    .take(SEASON_GAMES_LIMIT);
}

export const create = mutation({
  args: { seasonId: v.id('seasons'), ...leagueGameValuesFields },
  returns: v.object({ gameId: v.id('leagueGames') }),
  handler: async (ctx, { seasonId, ...values }) => {
    const access = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    await requireValidGame(ctx, access, values);
    await requireRoomForGames(ctx, seasonId);
    return { gameId: await insertDraftGame(ctx, access.season, values) };
  },
});

export const update = mutation({
  args: { gameId: v.id('leagueGames'), ...leagueGameValuesFields },
  returns: v.object({ earlier: leagueGameValuesValidator, written: storedGameValidator }),
  handler: async (ctx, { gameId, ...values }) => {
    const access = requireNotArchived(await requireLeagueGameOrganizer(ctx, gameId));
    const { game } = access;
    await refuseTeamChangeOfScoredGame(ctx, game, values);
    await requireValidGame(ctx, access, values, { stored: game });
    await updateGame(ctx, game, values);
    return { earlier: valuesOf(game), written: { ...values, status: game.status } };
  },
});

export const undoUpdate = mutation({
  args: {
    gameId: v.id('leagueGames'),
    earlier: leagueGameValuesValidator,
    written: storedGameValidator,
  },
  returns: v.null(),
  handler: async (ctx, { gameId, earlier, written }) => {
    const access = requireNotArchived(await requireLeagueGameOrganizer(ctx, gameId));
    const { game, season } = access;
    if (game.status !== written.status || !holds(game, written)) refuse('changedSince');
    // Every date a published game has held is on or after this one, so an earlier date is a caller's own value.
    const firstDate = season.earliestPublishedGameDate;
    if (game.status === 'published' && firstDate !== undefined && earlier.date < firstDate) {
      throw new Error('Not allowed');
    }
    await refuseTeamChangeOfScoredGame(ctx, game, earlier);
    await requireValidGame(ctx, access, earlier, { stored: game, restoring: true });
    await restoreGame(ctx, game, earlier);
    return null;
  },
});

export const remove = mutation({
  args: { gameId: v.id('leagueGames'), shownStatus: leagueGameStatusValidator },
  returns: v.object({ removed: storedGameValidator }),
  handler: async (ctx, { gameId, shownStatus }) => {
    const { game } = requireNotArchived(await requireLeagueGameOrganizer(ctx, gameId));
    if (game.status !== shownStatus) refuse('changedBeforeDelete');
    if (game.score !== undefined) {
      refuseLeagueGame({ code: 'gameHasResult', message: LEAGUE_RESULT_MESSAGES.gameHasResult });
    }
    await deleteGame(ctx, game);
    return { removed: { ...valuesOf(game), status: game.status } };
  },
});

export const undoRemove = mutation({
  args: { seasonId: v.id('seasons'), game: leagueGameValuesValidator },
  returns: v.object({ gameId: v.id('leagueGames') }),
  handler: async (ctx, { seasonId, game }) => {
    const access = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    await requireValidGame(ctx, access, game, { restoring: true });
    await requireRoomForGames(ctx, seasonId);
    return { gameId: await insertDraftGame(ctx, access.season, game) };
  },
});

export const removeDrafts = mutation({
  args: {
    seasonId: v.id('seasons'),
    /** How many drafts the page showed. A different number now refuses the delete. */
    expected: v.number(),
  },
  returns: v.object({ removed: v.array(leagueGameValuesValidator) }),
  handler: async (ctx, { seasonId, expected }) => {
    requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    const drafts = await draftsOfSeason(ctx, seasonId);
    if (drafts.length !== expected) refuse('draftsChanged');
    for (const game of drafts) await deleteGame(ctx, game);
    return { removed: drafts.map(valuesOf) };
  },
});

export const undoRemoveDrafts = mutation({
  args: { seasonId: v.id('seasons'), games: v.array(leagueGameValuesValidator) },
  returns: v.null(),
  handler: async (ctx, { seasonId, games }) => {
    const access = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    if (games.length > SEASON_GAMES_LIMIT) throw new Error('Not allowed');
    // Counted once: a count before each insert would read more documents than one transaction may.
    await requireRoomForGames(ctx, seasonId, games.length);
    for (const game of games) {
      await requireValidGame(ctx, access, game, { restoring: true });
      await insertDraftGame(ctx, access.season, game);
    }
    return null;
  },
});

const distinct = (values: readonly unknown[]) => new Set(values).size === values.length;

/** A rule the form shows is refused with its words; anything no form sends is not allowed. */
async function requireRoundRobinSettings(
  ctx: ReadCtx,
  { season, league }: { season: Doc<'seasons'>; league: Doc<'leagues'> },
  settings: RoundRobinSettings<Id<'teams'>, Id<'locations'>>,
): Promise<void> {
  const { meetings, startTimes, locationIds, teamIds } = settings;
  const sendable =
    Number.isInteger(meetings) &&
    meetings >= 1 &&
    meetings <= MAX_MEETINGS &&
    startTimes.length <= MAX_START_TIMES &&
    distinct(locationIds) &&
    distinct(teamIds) &&
    locationIds.every((locationId) => league.locationIds.includes(locationId));
  if (!sendable) throw new Error('Not allowed');
  for (const teamId of teamIds) {
    const team = await ctx.db.get('teams', teamId);
    if (team?.seasonId !== season._id) throw new Error('Not allowed');
  }
  const refusal = firstRoundRobinError(
    checkRoundRobinSettings(settings, {
      today: dateAtUtcMinus12(Date.now()),
      seasonEndDate: season.endDate,
    }),
  );
  if (refusal) throw new ConvexError({ code: 'invalidSettings', ...refusal });
}

const sameGames = (planned: readonly PlannedGame[], shown: readonly LeagueGameValues[]) =>
  planned.length === shown.length &&
  planned.every(
    (game, index) =>
      game.teamAId === shown[index].teamAId &&
      game.teamBId === shown[index].teamBId &&
      game.date === shown[index].date &&
      game.startTime === shown[index].startTime &&
      game.locationId === shown[index].locationId,
  );

const generatedGameValidator = v.object({
  gameId: v.id('leagueGames'),
  ...leagueGameValuesFields,
});

export const generate = mutation({
  args: {
    seasonId: v.id('seasons'),
    settings: roundRobinSettingsValidator,
    /** The games the page showed, so none is made that the organizer has not seen. */
    expected: v.array(leagueGameValuesValidator),
  },
  returns: v.object({ made: v.array(generatedGameValidator) }),
  handler: async (ctx, { seasonId, settings, expected }) => {
    const access = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    await requireRoundRobinSettings(ctx, access, settings);
    const games = await gamesOfSeason(ctx, seasonId);
    const plan = planRoundRobin(settings, {
      today: dateAtUtcMinus12(Date.now()),
      games,
      room: SEASON_GAMES_LIMIT - games.length,
    });
    if (plan.kind !== 'games' || !sameGames(plan.games, expected)) refuse('scheduleMoved');
    const made = [];
    for (const game of plan.games) {
      made.push({ gameId: await insertDraftGame(ctx, access.season, game), ...game });
    }
    return { made };
  },
});

/** Keeps a game edited or published since, and passes over one already deleted. */
export const undoGenerate = mutation({
  args: { seasonId: v.id('seasons'), made: v.array(generatedGameValidator) },
  returns: v.object({ removedIds: v.array(v.id('leagueGames')), keptCount: v.number() }),
  handler: async (ctx, { seasonId, made }) => {
    requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    if (made.length > SEASON_GAMES_LIMIT) throw new Error('Not allowed');
    const removedIds: Id<'leagueGames'>[] = [];
    let keptCount = 0;
    for (const { gameId, ...values } of made) {
      const game = await ctx.db.get('leagueGames', gameId);
      if (!game) continue;
      if (game.seasonId !== seasonId) throw new Error('Not allowed');
      if (game.status !== 'draft' || !holds(game, values)) {
        keptCount++;
        continue;
      }
      await deleteGame(ctx, game);
      removedIds.push(gameId);
    }
    return { removedIds, keptCount };
  },
});

/** Keeps the reports, as every result does, so clearing it shows them again. */
export const confirmResult = mutation({
  args: {
    gameId: v.id('leagueGames'),
    /** The team whose report the organizer confirms. */
    teamId: v.id('teams'),
    /** The `reportedAt` the organizer was shown, so a score the team sent since is not confirmed unseen. */
    expected: v.number(),
  },
  returns: changedResultValidator,
  handler: async (ctx, { gameId, teamId, expected }) => {
    const access = requireNotArchived(await requireLeagueGameOrganizer(ctx, gameId));
    const { game } = access;
    await refuseUnlessTakesResult(ctx, game, undefined);
    const report = (await reportsOfLeagueGame(ctx, gameId)).find((row) => row.teamId === teamId);
    if (report?.reportedAt !== expected) {
      refuseLeagueGame({ code: 'reportChanged', message: BRACKET_MESSAGES.reportChanged });
    }
    return saveOutcome(ctx, access, outcomeOfScore([game.teamAId, game.teamBId], report.score));
  },
});

/** The `resultEnteredAt` the page was shown, absent when the game had no result. */
const expectedField = { expected: v.optional(v.number()) };

export const enterResult = mutation({
  args: { gameId: v.id('leagueGames'), score: scoreValidator, ...expectedField },
  returns: changedResultValidator,
  handler: async (ctx, { gameId, score, expected }) => {
    const access = requireNotArchived(await requireLeagueGameOrganizer(ctx, gameId));
    const { game, league, season } = access;
    await refuseUnlessTakesResult(ctx, game, expected);
    refuseInvalidLeagueScore(league.sport, setsPerGameOfSeason(season), score);
    return saveOutcome(ctx, access, outcomeOfScore([game.teamAId, game.teamBId], score));
  },
});

export const enterForfeit = mutation({
  args: { gameId: v.id('leagueGames'), forfeitTeamId: v.id('teams'), ...expectedField },
  returns: changedResultValidator,
  handler: async (ctx, { gameId, forfeitTeamId, expected }) => {
    const access = requireNotArchived(await requireLeagueGameOrganizer(ctx, gameId));
    const { game, league, season } = access;
    const outcome = outcomeOfForfeit(
      league.sport,
      setsPerGameOfSeason(season),
      [game.teamAId, game.teamBId],
      forfeitTeamId,
    );
    if (!outcome) throw new Error('Not allowed');
    await refuseUnlessTakesResult(ctx, game, expected);
    return saveOutcome(ctx, access, outcome);
  },
});

/** Allowed whatever the game's date and its teams' confirmations, because it adds nothing that counts. */
export const clearResult = mutation({
  args: { gameId: v.id('leagueGames'), expected: v.number() },
  returns: changedResultValidator,
  handler: async (ctx, { gameId, expected }) => {
    const { game } = requireNotArchived(await requireLeagueGameOrganizer(ctx, gameId));
    refuseStaleResult(game, expected);
    await clearGameResult(ctx, game);
    return { winnerName: null, resultEnteredAt: null, previous: storedResultOf(game) };
  },
});

function lookup<Table extends 'teams' | 'locations'>(ctx: ReadCtx, table: Table) {
  const read = new Map<Id<Table>, Promise<Doc<Table> | null>>();
  return (id: Id<Table>): Promise<Doc<Table> | null> => {
    const known = read.get(id) ?? ctx.db.get(table, id);
    read.set(id, known);
    return known;
  };
}

const teamInGame = (team: Doc<'teams'> | null, teamId: Id<'teams'>) => ({
  teamId,
  name: team?.name ?? '',
  confirmed: team?.confirmedAt !== undefined,
});

export const publishSchedule = mutation({
  args: { seasonId: v.id('seasons'), expected: v.number() },
  returns: v.object({
    published: v.number(),
    heldTeamNames: v.array(v.string()),
    heldPastCount: v.number(),
  }),
  handler: async (ctx, { seasonId, expected }) => {
    const { season } = requireNotArchived(await requireSeasonOrganizer(ctx, seasonId));
    if (season.status !== 'published') refuse('seasonNotPublished');
    const drafts = await draftsOfSeason(ctx, seasonId);
    const team = lookup(ctx, 'teams');
    const games = [];
    for (const { _id, status, date, teamAId, teamBId } of drafts) {
      games.push({
        gameId: _id,
        status,
        date,
        teamA: teamInGame(await team(teamAId), teamAId),
        teamB: teamInGame(await team(teamBId), teamBId),
      });
    }
    const plan = planPublish(games, dateAtUtcMinus12(Date.now()));
    if (plan.publish.length !== expected) refuse('scheduleChanged');
    await publishGames(ctx, seasonId, plan.publish);
    return {
      published: plan.publish.length,
      heldTeamNames: plan.heldTeamNames,
      heldPastCount: plan.heldPast.length,
    };
  },
});

const organizerTeamValidator = v.object({
  teamId: v.id('teams'),
  name: v.string(),
  confirmed: v.boolean(),
});

async function reportsByGame(
  ctx: ReadCtx,
  seasonId: Id<'seasons'>,
): Promise<Map<Id<'leagueGames'>, Doc<'leagueScoreReports'>[]>> {
  const rows = await ctx.db
    .query('leagueScoreReports')
    .withIndex('by_seasonId', (q) => q.eq('seasonId', seasonId))
    .take(SEASON_GAMES_LIMIT * REPORTS_PER_LEAGUE_GAME);
  const byGame = new Map<Id<'leagueGames'>, Doc<'leagueScoreReports'>[]>();
  for (const row of rows) byGame.set(row.gameId, [...(byGame.get(row.gameId) ?? []), row]);
  return byGame;
}

export const listForOrganizer = query({
  args: { seasonId: v.id('seasons') },
  returns: v.array(
    v.object({
      gameId: v.id('leagueGames'),
      date: v.string(),
      startTime: v.string(),
      teamA: organizerTeamValidator,
      teamB: organizerTeamValidator,
      locationId: v.id('locations'),
      locationName: v.string(),
      status: leagueGameStatusValidator,
      result: v.union(v.null(), leagueResultViewValidator),
      /** Team A's first, each team's latest. */
      reports: v.array(
        v.object({ teamId: v.id('teams'), score: scoreValidator, reportedAt: v.number() }),
      ),
    }),
  ),
  handler: async (ctx, { seasonId }) => {
    await requireSeasonOrganizer(ctx, seasonId);
    const reports = await reportsByGame(ctx, seasonId);
    const games = await ctx.db
      .query('leagueGames')
      .withIndex('by_seasonId_and_date_and_startTime', (q) => q.eq('seasonId', seasonId))
      .take(SEASON_GAMES_LIMIT);
    const team = lookup(ctx, 'teams');
    const location = lookup(ctx, 'locations');
    const rows = [];
    for (const game of games) {
      rows.push({
        gameId: game._id,
        date: game.date,
        startTime: game.startTime,
        teamA: teamInGame(await team(game.teamAId), game.teamAId),
        teamB: teamInGame(await team(game.teamBId), game.teamBId),
        locationId: game.locationId,
        locationName: (await location(game.locationId))?.name ?? '',
        status: game.status,
        result: resultViewOf(game),
        reports: [game.teamAId, game.teamBId].flatMap((teamId) =>
          (reports.get(game._id) ?? [])
            .filter((report) => report.teamId === teamId)
            .map(({ score, reportedAt }) => ({ teamId, score, reportedAt })),
        ),
      });
    }
    return rows;
  },
});

const teamGameValidator = v.object({
  gameId: v.id('leagueGames'),
  date: v.string(),
  startTime: v.string(),
  /** Team A, then team B: one is the team asked about, and the other its opponent. */
  teams: v.array(v.object({ teamId: v.id('teams'), name: v.string() })),
  locationName: v.string(),
  result: v.union(v.null(), leagueResultViewValidator),
  /** Set for the team's captain alone. */
  captain: v.optional(
    v.object({
      /** The team's own report; the other team's stays with the organizer. */
      report: v.union(v.null(), v.object({ score: scoreValidator, reportedAt: v.number() })),
      /** The game has no result and both teams are confirmed. The date is not part of it, because a query is not rerun as time passes. */
      canReport: v.boolean(),
      reportFrom: v.string(),
      opponentConfirmed: v.boolean(),
    }),
  ),
});

const teamGamesValidator = v.object({
  sport: sportValidator,
  setsPerGame: v.number(),
  /** Set for the team's captain alone: the team's own state, with what it still needs. */
  captain: v.optional(v.object(confirmationFields)),
  /** Games with no result in date and time order, then games with a result, latest first. */
  games: v.array(teamGameValidator),
});

const byDateAndTime = (a: Doc<'leagueGames'>, b: Doc<'leagueGames'>) =>
  `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`);

async function publishedGamesOfTeam(
  ctx: ReadCtx,
  teamId: Id<'teams'>,
): Promise<Doc<'leagueGames'>[]> {
  const asTeamA = await ctx.db
    .query('leagueGames')
    .withIndex('by_teamAId_and_date', (q) => q.eq('teamAId', teamId))
    .take(SEASON_GAMES_LIMIT);
  const asTeamB = await ctx.db
    .query('leagueGames')
    .withIndex('by_teamBId_and_date', (q) => q.eq('teamBId', teamId))
    .take(SEASON_GAMES_LIMIT);
  const games = [...asTeamA, ...asTeamB]
    .filter(({ status }) => status === 'published')
    .sort(byDateAndTime);
  return [
    ...games.filter(({ score }) => score === undefined),
    ...games.filter(({ score }) => score !== undefined).reverse(),
  ];
}

export const forTeam = query({
  args: { teamId: v.id('teams') },
  returns: teamGamesValidator,
  handler: async (ctx, { teamId }) => {
    const own = await ctx.db.get('teams', teamId);
    const league = own?.leagueId && (await ctx.db.get('leagues', own.leagueId));
    const season = own?.seasonId && (await ctx.db.get('seasons', own.seasonId));
    if (!own || !league || !season) throw forbidden();
    const { user } = await requireSeasonMemberOrOrganizer(ctx, own);
    // The captain's part is only for reporting scores, which an archived league does not take.
    const isCaptain = own.captainUserId === user._id && league.status !== 'archived';
    const team = lookup(ctx, 'teams');
    const location = lookup(ctx, 'locations');
    const captainView = async (game: Doc<'leagueGames'>) => {
      const opponent = await team(game.teamAId === teamId ? game.teamBId : game.teamAId);
      const opponentConfirmed = opponent?.confirmedAt !== undefined;
      const report = (await reportsOfLeagueGame(ctx, game._id)).find(
        (row) => row.teamId === teamId,
      );
      return {
        report: report ? { score: report.score, reportedAt: report.reportedAt } : null,
        canReport: game.score === undefined && own.confirmedAt !== undefined && opponentConfirmed,
        reportFrom: game.date,
        opponentConfirmed,
      };
    };
    const games = [];
    for (const game of await publishedGamesOfTeam(ctx, teamId)) {
      games.push({
        gameId: game._id,
        date: game.date,
        startTime: game.startTime,
        teams: [
          { teamId: game.teamAId, name: (await team(game.teamAId))?.name ?? '' },
          { teamId: game.teamBId, name: (await team(game.teamBId))?.name ?? '' },
        ],
        locationName: (await location(game.locationId))?.name ?? '',
        result: resultViewOf(game),
        ...(isCaptain && { captain: await captainView(game) }),
      });
    }
    return {
      sport: league.sport,
      setsPerGame: setsPerGameOfSeason(season),
      ...(isCaptain && { captain: await teamConfirmation(ctx, own, season) }),
      games,
    };
  },
});

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: a published schedule, read by an anonymous public page, with no identity read and no ids returned.
export const listPublic = query({
  args: seasonSlugsValidator.fields,
  returns: publicSeasonScheduleValidator,
  handler: async (ctx, slugs): Promise<PublicSeasonSchedule> => {
    const found = await findSeasonBySlugs(ctx, slugs);
    // A draft answers like an unknown season, as the season page's query does.
    if (found?.league.status !== 'published' || found.season.status !== 'published') return [];
    const games = await ctx.db
      .query('leagueGames')
      .withIndex('by_seasonId_and_status_and_date_and_startTime', (q) =>
        q.eq('seasonId', found.season._id).eq('status', 'published'),
      )
      .take(SEASON_GAMES_LIMIT);
    const team = lookup(ctx, 'teams');
    const location = lookup(ctx, 'locations');
    const rows = [];
    for (const game of games) {
      rows.push({
        date: game.date,
        startTime: game.startTime,
        teamAName: (await team(game.teamAId))?.name ?? '',
        teamBName: (await team(game.teamBId))?.name ?? '',
        locationName: (await location(game.locationId))?.name ?? '',
        ...publicResultOf(game),
      });
    }
    return rows;
  },
});
