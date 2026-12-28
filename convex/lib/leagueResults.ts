// When a season's game takes a score, and what the score decides. Imports only `convex/values` and `convex/lib` files that import nothing from the server, so the app can import it.
import { v, type Infer } from 'convex/values';
import { formatGameDate, type LeagueGameStatus } from './leagueGameInput';
import {
  DEFAULT_SETS_PER_GAME,
  POOL_PLAY_TIES,
  checkScore,
  forfeitScore,
  scoreValidator,
  scoreWinnerSide,
  type Score,
  type ScoreIssue,
  type SetsPerGame,
  type Sport,
} from './sports';

export const setsPerGameOfSeason = ({ setsPerGame }: { setsPerGame?: SetsPerGame | undefined }) =>
  setsPerGame ?? DEFAULT_SETS_PER_GAME;

export const LEAGUE_RESULT_MESSAGES = {
  notPublished: 'This game is not published yet.',
  notYetPlayed: (date: string) =>
    `This game is on ${formatGameDate(date)}. Its score can be entered from that date.`,
  reportsWaitFor: (teamName: string) => `Scores can be reported once ${teamName} is confirmed.`,
  gameHasReports: 'This game has a score report, so its teams cannot change.',
  gameHasStatLines: 'This game has stat lines, so its teams cannot change.',
  gameHasResult: 'This game has a result. Clear the result first.',
} as const;

/** What an organizer sends back to put a result back. */
export const leagueResultValidator = v.object({
  score: scoreValidator,
  forfeitTeamId: v.optional(v.id('teams')),
});

/** A game's result as its organizers and its teams read it. */
export const leagueResultViewValidator = v.object({
  score: scoreValidator,
  /** `null` for a tie. */
  winnerTeamId: v.union(v.null(), v.id('teams')),
  forfeitTeamId: v.union(v.null(), v.id('teams')),
  /** What a change sends back as `expected`, so it acts only on this result. */
  resultEnteredAt: v.number(),
});

export type LeagueResultView = Infer<typeof leagueResultViewValidator>;

export interface LeagueResultRefusal {
  code: 'notPublished' | 'notYetPlayed' | 'teamNotConfirmed' | 'opponentNotConfirmed';
  message: string;
}

/** Whether the game's date has come: `today` is the caller's clock as a calendar date (`dateAtUtcMinus12`). */
export const scoreDateHasCome = ({ date }: { date: string }, today: string): boolean =>
  date <= today;

export function gameTakesNoScore(
  game: { status: LeagueGameStatus; date: string },
  today: string,
): LeagueResultRefusal | null {
  if (game.status !== 'published') {
    return { code: 'notPublished', message: LEAGUE_RESULT_MESSAGES.notPublished };
  }
  return scoreDateHasCome(game, today)
    ? null
    : { code: 'notYetPlayed', message: LEAGUE_RESULT_MESSAGES.notYetPlayed(game.date) };
}

interface NamedTeam {
  name: string;
  confirmed: boolean;
}

/** The reporting team comes first, so a captain is told what they can put right themselves. */
export function reportWaitsFor(own: NamedTeam, opponent: NamedTeam): LeagueResultRefusal | null {
  if (!own.confirmed) {
    return { code: 'teamNotConfirmed', message: LEAGUE_RESULT_MESSAGES.reportsWaitFor(own.name) };
  }
  return opponent.confirmed
    ? null
    : {
        code: 'opponentNotConfirmed',
        message: LEAGUE_RESULT_MESSAGES.reportsWaitFor(opponent.name),
      };
}

export const leagueTiesAllowed = (sport: Sport): boolean => POOL_PLAY_TIES[sport];

export function checkLeagueScore(
  sport: Sport,
  setsPerGame: SetsPerGame,
  score: Score,
): ScoreIssue | null {
  return checkScore(sport, setsPerGame, score, { allowTie: leagueTiesAllowed(sport) });
}

export interface LeagueOutcome<TeamId> {
  score: Score;
  /** Absent for a tie. */
  winnerTeamId?: TeamId;
  forfeitTeamId?: TeamId;
}

/** `teamIds` are the game's teams in order, whose sides the score names `a` and `b`. */
export function outcomeOfScore<TeamId>(
  teamIds: readonly [TeamId, TeamId],
  score: Score,
): LeagueOutcome<TeamId> {
  const side = scoreWinnerSide(score);
  return side === null ? { score } : { score, winnerTeamId: teamIds[side] };
}

/** `null` for a team that is not in the game. */
export function outcomeOfForfeit<TeamId>(
  sport: Sport,
  setsPerGame: SetsPerGame,
  teamIds: readonly [TeamId, TeamId],
  forfeitTeamId: TeamId,
): LeagueOutcome<TeamId> | null {
  const side = teamIds.indexOf(forfeitTeamId);
  if (side !== 0 && side !== 1) return null;
  const score = forfeitScore(sport, setsPerGame, side);
  return { ...outcomeOfScore(teamIds, score), forfeitTeamId };
}
