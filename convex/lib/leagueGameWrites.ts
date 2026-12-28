// The only file that writes `leagueGames`, `leagueScoreReports`, and `seasons.earliestPublishedGameDate`. Access and the rules in `leagueGameInput.ts` are the caller's.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { LeagueGameValues } from './leagueGameInput';
import type { LeagueOutcome } from './leagueResults';
import type { Score } from './sports';
import { deleteStatLinesOfGame } from './statLineWrites';

/** A team reports once for its game, and a game has two teams. */
export const REPORTS_PER_LEAGUE_GAME = 2;

/** Only ever lowers it: a place reused after a published game's date must stay judged by that date, whatever happens to the game. */
async function lowerEarliestPublishedGameDate(
  ctx: MutationCtx,
  seasonId: Id<'seasons'>,
  date: string,
): Promise<void> {
  const season = await ctx.db.get('seasons', seasonId);
  if (!season) throw new Error('No season has this id');
  const current = season.earliestPublishedGameDate;
  if (current !== undefined && current <= date) return;
  await ctx.db.patch('seasons', seasonId, { earliestPublishedGameDate: date });
}

export function insertDraftGame(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  { teamAId, teamBId, date, startTime, locationId }: LeagueGameValues,
): Promise<Id<'leagueGames'>> {
  return ctx.db.insert('leagueGames', {
    organizationId: season.organizationId,
    leagueId: season.leagueId,
    seasonId: season._id,
    teamAId,
    teamBId,
    date,
    startTime,
    locationId,
    status: 'draft',
    createdAt: Date.now(),
  });
}

export async function updateGame(
  ctx: MutationCtx,
  game: Doc<'leagueGames'>,
  { teamAId, teamBId, date, startTime, locationId }: LeagueGameValues,
): Promise<void> {
  await ctx.db.patch('leagueGames', game._id, { teamAId, teamBId, date, startTime, locationId });
  if (game.status === 'published' && date !== game.date) {
    await lowerEarliestPublishedGameDate(ctx, game.seasonId, date);
  }
}

/** Puts back values the game has held, so it leaves the earliest published date alone. */
export async function restoreGame(
  ctx: MutationCtx,
  game: Doc<'leagueGames'>,
  { teamAId, teamBId, date, startTime, locationId }: LeagueGameValues,
): Promise<void> {
  await ctx.db.patch('leagueGames', game._id, { teamAId, teamBId, date, startTime, locationId });
}

export function reportsOfLeagueGame(
  ctx: Pick<QueryCtx, 'db'>,
  gameId: Id<'leagueGames'>,
): Promise<Doc<'leagueScoreReports'>[]> {
  return ctx.db
    .query('leagueScoreReports')
    .withIndex('by_gameId_and_teamId', (q) => q.eq('gameId', gameId))
    .take(REPORTS_PER_LEAGUE_GAME);
}

export async function deleteGame(ctx: MutationCtx, game: Doc<'leagueGames'>): Promise<void> {
  for (const { _id } of await reportsOfLeagueGame(ctx, game._id)) {
    await ctx.db.delete('leagueScoreReports', _id);
  }
  await deleteStatLinesOfGame(ctx, game._id);
  await ctx.db.delete('leagueGames', game._id);
}

export async function publishGames(
  ctx: MutationCtx,
  seasonId: Id<'seasons'>,
  games: readonly { gameId: Id<'leagueGames'>; date: string }[],
): Promise<void> {
  if (games.length === 0) return;
  const publishedAt = Date.now();
  for (const { gameId } of games) {
    await ctx.db.patch('leagueGames', gameId, { status: 'published', publishedAt });
  }
  const dates = games.map(({ date }) => date).sort();
  await lowerEarliestPublishedGameDate(ctx, seasonId, dates[0]);
}

/** Replaces the team's earlier report. The score rules are the caller's. */
export async function saveScoreReport(
  ctx: MutationCtx,
  game: Doc<'leagueGames'>,
  {
    teamId,
    reportedByUserId,
    score,
  }: { teamId: Id<'teams'>; reportedByUserId: Id<'users'>; score: Score },
): Promise<number> {
  const existing = (await reportsOfLeagueGame(ctx, game._id)).find(
    (report) => report.teamId === teamId,
  );
  // Later than the report it replaces, even within one millisecond, so a Confirm shown the earlier one is refused.
  const reportedAt = Math.max(Date.now(), (existing?.reportedAt ?? 0) + 1);
  const row = { score, reportedAt, reportedByUserId };
  if (existing) {
    await ctx.db.patch('leagueScoreReports', existing._id, row);
  } else {
    await ctx.db.insert('leagueScoreReports', {
      organizationId: game.organizationId,
      seasonId: game.seasonId,
      gameId: game._id,
      teamId,
      ...row,
    });
  }
  return reportedAt;
}

/** The reports stay, so a cleared game still shows them. */
export async function saveGameResult(
  ctx: MutationCtx,
  game: Doc<'leagueGames'>,
  { score, winnerTeamId, forfeitTeamId }: LeagueOutcome<Id<'teams'>>,
  enteredBy: Id<'users'>,
): Promise<number> {
  // Later than the result it replaces, even within one millisecond, so an Undo shown the earlier one is refused.
  const resultEnteredAt = Math.max(Date.now(), (game.resultEnteredAt ?? 0) + 1);
  await ctx.db.patch('leagueGames', game._id, {
    score,
    winnerTeamId,
    forfeitTeamId,
    resultEnteredAt,
    resultEnteredBy: enteredBy,
  });
  return resultEnteredAt;
}

export async function clearGameResult(ctx: MutationCtx, game: Doc<'leagueGames'>): Promise<void> {
  await ctx.db.patch('leagueGames', game._id, {
    score: undefined,
    winnerTeamId: undefined,
    forfeitTeamId: undefined,
    resultEnteredAt: undefined,
    resultEnteredBy: undefined,
  });
}
