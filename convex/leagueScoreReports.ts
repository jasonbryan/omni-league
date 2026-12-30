import { v } from 'convex/values';
import { mutation } from './_generated/server';
import { requireUser } from './lib/access';
import { requireNotArchived } from './lib/archived';
import { BRACKET_MESSAGES } from './lib/bracket';
import {
  refuseInvalidLeagueScore,
  refuseLeagueGame,
  refuseWhileNoScore,
  teamsOfGame,
} from './lib/leagueGameResults';
import { saveScoreReport } from './lib/leagueGameWrites';
import { reportWaitsFor, setsPerGameOfSeason } from './lib/leagueResults';
import { scoreValidator } from './lib/sports';

/** The reporting team is the caller's own in the game, never a field of the caller's. */
export const report = mutation({
  args: { gameId: v.id('leagueGames'), score: scoreValidator },
  returns: v.object({ reportedAt: v.number() }),
  handler: async (ctx, { gameId, score }) => {
    const user = await requireUser(ctx);
    const game = await ctx.db.get('leagueGames', gameId);
    const league = game && (await ctx.db.get('leagues', game.leagueId));
    const season = game && (await ctx.db.get('seasons', game.seasonId));
    if (!game || !league || !season) throw new Error('Not allowed');
    const teams = await teamsOfGame(ctx, game);
    const own = teams.find((team) => team.captainUserId === user._id);
    if (!own) throw new Error('Not allowed');
    requireNotArchived({ league });
    refuseWhileNoScore(game);
    if (game.score !== undefined) {
      refuseLeagueGame({ code: 'reportsClosed', message: BRACKET_MESSAGES.reportsClosed });
    }
    const [ownState, opponentState] = [own, teams.find((team) => team !== own)!].map(
      ({ name, confirmedAt }) => ({ name, confirmed: confirmedAt !== undefined }),
    );
    const waits = reportWaitsFor(ownState, opponentState);
    if (waits) refuseLeagueGame({ ...waits });
    refuseInvalidLeagueScore(league.sport, setsPerGameOfSeason(season), score);
    const reportedAt = await saveScoreReport(ctx, game, {
      teamId: own._id,
      reportedByUserId: user._id,
      score,
    });
    return { reportedAt };
  },
});
