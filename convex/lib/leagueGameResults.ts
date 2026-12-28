import { ConvexError, v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { requireLeagueGameOrganizer } from './access';
import { BRACKET_MESSAGES } from './bracket';
import { LEAGUE_GAME_MESSAGES } from './leagueGameInput';
import { reportsOfLeagueGame, saveGameResult } from './leagueGameWrites';
import {
  LEAGUE_RESULT_MESSAGES,
  checkLeagueScore,
  gameTakesNoScore,
  leagueResultValidator,
  type LeagueOutcome,
  type LeagueResultView,
} from './leagueResults';
import type { PublicSeasonSchedule } from './publicPage';
import { dateAtUtcMinus12 } from './registration';
import type { Score, SetsPerGame, Sport } from './sports';
import { gameHasStatLines } from './statLineWrites';

type ReadCtx = Pick<QueryCtx, 'db'>;
type Game = Doc<'leagueGames'>;
type Access = Awaited<ReturnType<typeof requireLeagueGameOrganizer>>;

export function refuseLeagueGame(refusal: {
  code: string;
  message: string;
  field?: string;
}): never {
  throw new ConvexError({ ...refusal });
}

export const changedResultValidator = v.object({
  /** `null` for a tie, and after a clear. */
  winnerName: v.union(v.null(), v.string()),
  /** What Undo sends back as `expected`; `null` after a clear. */
  resultEnteredAt: v.union(v.null(), v.number()),
  /** The result this replaced or cleared, which Undo puts back. */
  previous: v.union(v.null(), leagueResultValidator),
});

type ChangedResult = Infer<typeof changedResultValidator>;

export function resultViewOf(game: Game): LeagueResultView | null {
  if (game.score === undefined || game.resultEnteredAt === undefined) return null;
  return {
    score: game.score,
    winnerTeamId: game.winnerTeamId ?? null,
    forfeitTeamId: game.forfeitTeamId ?? null,
    resultEnteredAt: game.resultEnteredAt,
  };
}

/** A forfeit is a side and never its stored score, which the page would otherwise show as a played game. */
export function publicResultOf(
  game: Game,
): Pick<PublicSeasonSchedule[number], 'winner' | 'score' | 'forfeit'> {
  if (game.score === undefined) return {};
  const sideOf = (teamId: Id<'teams'>) => (teamId === game.teamAId ? 0 : 1);
  return {
    ...(game.winnerTeamId !== undefined && { winner: sideOf(game.winnerTeamId) }),
    ...(game.forfeitTeamId === undefined
      ? { score: game.score }
      : { forfeit: sideOf(game.forfeitTeamId) }),
  };
}

export function storedResultOf({ score, forfeitTeamId }: Game): ChangedResult['previous'] {
  if (score === undefined) return null;
  return { score, ...(forfeitTeamId !== undefined && { forfeitTeamId }) };
}

export async function teamsOfGame(
  ctx: ReadCtx,
  { teamAId, teamBId }: Pick<Game, 'teamAId' | 'teamBId'>,
): Promise<[Doc<'teams'>, Doc<'teams'>]> {
  const teamA = await ctx.db.get('teams', teamAId);
  const teamB = await ctx.db.get('teams', teamBId);
  if (!teamA || !teamB) throw new Error('Not allowed');
  return [teamA, teamB];
}

export function refuseWhileNoScore(game: Game): void {
  const refusal = gameTakesNoScore(game, dateAtUtcMinus12(Date.now()));
  if (refusal) refuseLeagueGame(refusal);
}

export function refuseInvalidLeagueScore(
  sport: Sport,
  setsPerGame: SetsPerGame,
  score: Score,
): void {
  const issue = checkLeagueScore(sport, setsPerGame, score);
  if (issue) refuseLeagueGame({ code: 'invalidScore', ...issue });
}

/** `expected` is the `resultEnteredAt` the page showed, absent when the game had no result. */
export function refuseStaleResult(
  { resultEnteredAt }: Pick<Game, 'resultEnteredAt'>,
  expected: number | undefined,
): void {
  if (expected === resultEnteredAt) return;
  const code = expected === undefined ? 'resultExists' : 'resultChanged';
  refuseLeagueGame({ code, message: BRACKET_MESSAGES[code] });
}

/** What every result an organizer writes passes, in the order the row on the page explains it. */
export async function refuseUnlessTakesResult(
  ctx: ReadCtx,
  game: Game,
  expected: number | undefined,
): Promise<void> {
  refuseWhileNoScore(game);
  refuseStaleResult(game, expected);
  const waiting = (await teamsOfGame(ctx, game)).find((team) => team.confirmedAt === undefined);
  if (waiting) {
    refuseLeagueGame({
      code: 'teamNotConfirmed',
      message: LEAGUE_GAME_MESSAGES.teamNotConfirmed(waiting.name),
    });
  }
}

export async function saveOutcome(
  ctx: MutationCtx,
  { game, user }: Access,
  outcome: LeagueOutcome<Id<'teams'>>,
): Promise<ChangedResult> {
  const { winnerTeamId } = outcome;
  const winner = winnerTeamId && (await ctx.db.get('teams', winnerTeamId));
  return {
    winnerName: winner ? winner.name : null,
    resultEnteredAt: await saveGameResult(ctx, game, outcome, user._id),
    previous: storedResultOf(game),
  };
}

/** A score and its stat lines are for the teams that played, so a scored game keeps both, each on its side. */
export async function refuseTeamChangeOfScoredGame(
  ctx: ReadCtx,
  game: Game,
  { teamAId, teamBId }: Pick<Game, 'teamAId' | 'teamBId'>,
): Promise<void> {
  if (teamAId === game.teamAId && teamBId === game.teamBId) return;
  const refuse = (code: 'gameHasResult' | 'gameHasReports' | 'gameHasStatLines') =>
    refuseLeagueGame({ field: 'teamAId', code, message: LEAGUE_RESULT_MESSAGES[code] });
  if (game.score !== undefined) refuse('gameHasResult');
  if ((await reportsOfLeagueGame(ctx, game._id)).length > 0) refuse('gameHasReports');
  if (await gameHasStatLines(ctx, game._id)) refuse('gameHasStatLines');
}
