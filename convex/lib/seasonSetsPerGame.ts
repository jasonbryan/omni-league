import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { SEASON_GAMES_LIMIT } from './leagueGameInput';

export async function setsPerGameLockedFor(
  ctx: Pick<QueryCtx, 'db'>,
  { _id: seasonId }: Doc<'seasons'>,
): Promise<boolean> {
  const report = await ctx.db
    .query('leagueScoreReports')
    .withIndex('by_seasonId', (q) => q.eq('seasonId', seasonId))
    .first();
  if (report) return true;
  const games = await ctx.db
    .query('leagueGames')
    .withIndex('by_seasonId_and_date_and_startTime', (q) => q.eq('seasonId', seasonId))
    .take(SEASON_GAMES_LIMIT);
  return games.some(({ score }) => score !== undefined);
}
