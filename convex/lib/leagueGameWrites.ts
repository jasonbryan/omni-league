// The only file that writes `leagueGames`, `leagueScoreReports`, and `seasons.earliestPublishedGameDate`. Access and the rules in `leagueGameInput.ts` are the caller's.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import type { LeagueGameValues } from './leagueGameInput';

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

export async function deleteGame(ctx: MutationCtx, game: Doc<'leagueGames'>): Promise<void> {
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
