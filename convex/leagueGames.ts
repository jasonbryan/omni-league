import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type QueryCtx } from './_generated/server';
import { requireLeagueGameOrganizer, requireSeasonGameOrganizer } from './lib/access';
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
  deleteGame,
  insertDraftGame,
  publishGames,
  restoreGame,
  updateGame,
} from './lib/leagueGameWrites';
import { publicSeasonScheduleValidator, type PublicSeasonSchedule } from './lib/publicPage';
import { dateAtUtcMinus12 } from './lib/registration';
import { findSeasonBySlugs, seasonSlugsValidator } from './lib/seasonLookup';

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
    | 'scheduleChanged',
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

/** Every write checks here, an undo too, so none can name a team or a location from elsewhere. */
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

async function requireRoomForGame(ctx: ReadCtx, seasonId: Id<'seasons'>): Promise<void> {
  const games = await ctx.db
    .query('leagueGames')
    .withIndex('by_seasonId_and_date_and_startTime', (q) => q.eq('seasonId', seasonId))
    .take(SEASON_GAMES_LIMIT);
  if (games.length >= SEASON_GAMES_LIMIT) refuse('seasonGamesLimit');
}

export const create = mutation({
  args: { seasonId: v.id('seasons'), ...leagueGameValuesFields },
  returns: v.object({ gameId: v.id('leagueGames') }),
  handler: async (ctx, { seasonId, ...values }) => {
    const access = await requireSeasonGameOrganizer(ctx, seasonId);
    await requireValidGame(ctx, access, values);
    await requireRoomForGame(ctx, seasonId);
    return { gameId: await insertDraftGame(ctx, access.season, values) };
  },
});

export const update = mutation({
  args: { gameId: v.id('leagueGames'), ...leagueGameValuesFields },
  returns: v.object({ earlier: leagueGameValuesValidator, written: storedGameValidator }),
  handler: async (ctx, { gameId, ...values }) => {
    const access = await requireLeagueGameOrganizer(ctx, gameId);
    const { game } = access;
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
    const access = await requireLeagueGameOrganizer(ctx, gameId);
    const { game, season } = access;
    if (game.status !== written.status || !holds(game, written)) refuse('changedSince');
    // Every date a published game has held is on or after this one, so an earlier date is a caller's own value.
    const firstDate = season.earliestPublishedGameDate;
    if (game.status === 'published' && firstDate !== undefined && earlier.date < firstDate) {
      throw new Error('Not allowed');
    }
    await requireValidGame(ctx, access, earlier, { stored: game, restoring: true });
    await restoreGame(ctx, game, earlier);
    return null;
  },
});

export const remove = mutation({
  args: { gameId: v.id('leagueGames'), shownStatus: leagueGameStatusValidator },
  returns: v.object({ removed: storedGameValidator }),
  handler: async (ctx, { gameId, shownStatus }) => {
    const { game } = await requireLeagueGameOrganizer(ctx, gameId);
    if (game.status !== shownStatus) refuse('changedBeforeDelete');
    await deleteGame(ctx, game);
    return { removed: { ...valuesOf(game), status: game.status } };
  },
});

export const undoRemove = mutation({
  args: { seasonId: v.id('seasons'), game: leagueGameValuesValidator },
  returns: v.object({ gameId: v.id('leagueGames') }),
  handler: async (ctx, { seasonId, game }) => {
    const access = await requireSeasonGameOrganizer(ctx, seasonId);
    await requireValidGame(ctx, access, game, { restoring: true });
    await requireRoomForGame(ctx, seasonId);
    return { gameId: await insertDraftGame(ctx, access.season, game) };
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
    const { season } = await requireSeasonGameOrganizer(ctx, seasonId);
    if (season.status !== 'published') refuse('seasonNotPublished');
    const drafts = await ctx.db
      .query('leagueGames')
      .withIndex('by_seasonId_and_status_and_date_and_startTime', (q) =>
        q.eq('seasonId', seasonId).eq('status', 'draft'),
      )
      .take(SEASON_GAMES_LIMIT);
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
    }),
  ),
  handler: async (ctx, { seasonId }) => {
    await requireSeasonGameOrganizer(ctx, seasonId);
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
      });
    }
    return rows;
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
      });
    }
    return rows;
  },
});
