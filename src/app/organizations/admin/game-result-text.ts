import { ConvexError } from 'convex/values';
import {
  forfeitScore,
  isScoreField,
  scoresEqual,
  scoreText,
  scoreKindOf,
  TIED_GAME_TEXT,
  type Score,
  type ScoreField,
  type Sport,
} from '../../../../convex/lib/sports';
import type { AlertText } from './alert-text';

const CHECK_CONNECTION = 'Check your connection and try again.';

/** Only the field and words the server gave for a score it refused; any other failure's message is server detail. */
export function scoreRefusalOf(error: unknown): { field: ScoreField; message: string } | null {
  if (!(error instanceof ConvexError)) return null;
  const data: unknown = error.data;
  if (typeof data !== 'object' || data === null) return null;
  const { code, field, message } = data as { code?: unknown; field?: unknown; message?: unknown };
  if (code !== 'invalidScore' || typeof message !== 'string') return null;
  if (!isScoreField(field)) return null;
  return { field, message };
}

export function pointsLabel(sport: Sport, teamName: string): string {
  const unit = { sets: 'points', goals: 'goals', runs: 'runs' }[scoreKindOf(sport)];
  return `${teamName} ${unit}`;
}

export function forfeitNote(sport: Sport, setsPerGame: number): string {
  // Side 1 forfeits, so the first team's side of the score is the winner's.
  return `The other team wins ${scoreText(forfeitScore(sport, setsPerGame, 1))}.`;
}

export interface PlayedGame {
  teams: readonly [string, string];
  score: Score;
  /** `null` for a tied pool game. */
  winnerName: string | null;
  forfeitName: string | null;
}

export type GameStage = 'bracket' | 'pool';

export function playedText({ teams, score, winnerName, forfeitName }: PlayedGame): string {
  const forfeited = forfeitName === null ? '' : ` ${forfeitName} forfeited.`;
  const outcome = winnerName === null ? TIED_GAME_TEXT : `${winnerName} won.`;
  return `${teams[0]} ${scoreText(score)} ${teams[1]}.${forfeited} ${outcome}`;
}

function advancesText(
  winnerName: string | null,
  advancesTo: string | null,
  stage: GameStage = 'bracket',
): string {
  if (winnerName === null) return TIED_GAME_TEXT;
  if (stage === 'pool') return `${winnerName} won.`;
  return advancesTo === null
    ? `${winnerName} wins the tournament.`
    : `${winnerName} advances to the ${advancesTo}.`;
}

export function reportedText(
  reporter: string,
  teams: readonly [string, string],
  score: Score,
): string {
  return `${reporter} reported ${teams[0]} ${scoreText(score)} ${teams[1]}.`;
}

/** One line for reports that agree, naming both teams, and one for each that does not. */
export function reportLines<Report extends { teamName: string; score: Score }>(
  teams: readonly [string, string],
  reports: readonly Report[],
): { report: Report; text: string }[] {
  const [first] = reports;
  if (reports.length > 1 && reports.every(({ score }) => scoresEqual(score, first.score))) {
    return [{ report: first, text: reportedText('Both teams', teams, first.score) }];
  }
  return reports.map((report) => ({
    report,
    text: reportedText(report.teamName, teams, report.score),
  }));
}

export function confirmedText(
  winnerName: string | null,
  advancesTo: string | null,
  stage: GameStage = 'bracket',
): AlertText {
  return { title: 'Report confirmed', description: advancesText(winnerName, advancesTo, stage) };
}

export function confirmFailedText(refusal: string | null): AlertText {
  return { title: 'The report could not be confirmed.', description: refusal ?? CHECK_CONNECTION };
}

export const CONFIRM_OFFLINE = 'The game is still reported. Try again when you’re connected.';

export function savedText(
  winnerName: string | null,
  advancesTo: string | null,
  corrected: boolean,
  stage: GameStage = 'bracket',
): AlertText {
  return {
    title: corrected ? 'Result corrected' : 'Result saved',
    description: advancesText(winnerName, advancesTo, stage),
  };
}

export function restoredText(
  winnerName: string | null,
  advancesTo: string | null,
  stage: GameStage = 'bracket',
): AlertText {
  return { title: 'Result restored', description: advancesText(winnerName, advancesTo, stage) };
}

export const CLEARED_TEXT: AlertText = {
  title: 'Result cleared',
  description: 'The game is waiting for a result again.',
};

export function undoneText(restored: boolean): AlertText {
  return restored
    ? { title: 'Earlier result restored', description: 'The game has its earlier result again.' }
    : { title: 'Result undone', description: 'The game is waiting for a result again.' };
}

export function saveFailedText(corrected: boolean, refusal: string | null): AlertText {
  return {
    title: `The result could not be ${corrected ? 'corrected' : 'saved'}.`,
    description: refusal ?? CHECK_CONNECTION,
  };
}

export function undoFailedText(refusal: string | null): AlertText {
  return { title: 'The result could not be undone.', description: refusal ?? CHECK_CONNECTION };
}

export function clearFailedText(refusal: string | null): AlertText {
  return { title: 'The result could not be cleared.', description: refusal ?? CHECK_CONNECTION };
}

export function restoreFailedText(refusal: string | null): AlertText {
  return { title: 'The result could not be restored.', description: refusal ?? CHECK_CONNECTION };
}

export const SAVE_OFFLINE = 'Your scores are still here. Try again when you’re connected.';

export const UNDO_OFFLINE = 'The result is unchanged. Try again when you’re connected.';

export const RESTORE_OFFLINE = 'The game still has no result. Try again when you’re connected.';

export const UNDO_AFTER_SETS_CHANGE = 'Sets per game has changed since. Enter the result again.';

export const FORFEIT_CHOICE_ERROR = 'Choose the team that forfeits.';
