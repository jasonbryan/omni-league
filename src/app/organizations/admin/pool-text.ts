import type { Pool } from '../../../../convex/lib/pools';
import type { AlertText } from './alert-text';
import { notConfirmedText } from './bracket-text';

const CHECK_CONNECTION = 'Check your connection and try again.';

export const teamsText = (count: number) => `${count} ${count === 1 ? 'team' : 'teams'}`;

export function movedToPoolText(teamName: string, pool: Pool, poolTeamCount: number): string {
  return `${teamName} moved to Pool ${pool}. Pool ${pool} has ${teamsText(poolTeamCount)}.`;
}

export function moveToPoolFailedText(teamName: string, refusal: string | null): AlertText {
  return {
    title: `${teamName} could not be moved.`,
    description: refusal ?? CHECK_CONNECTION,
  };
}

export function moveToPoolOfflineText(teamName: string): string {
  return `${teamName} keeps its pool. Try again when you’re connected.`;
}

export function splitFailedText(refusal: string | null): AlertText {
  return {
    title: 'The teams could not be split into pools.',
    description: refusal ?? CHECK_CONNECTION,
  };
}

export function splitOfflineText(): string {
  return 'The pools are unchanged. Try again when you’re connected.';
}

export function splitDoneText(poolCount: number, teamCount: number): AlertText {
  return {
    title: 'Teams split into pools',
    description: `${teamsText(teamCount)} in ${poolCount} pools, in snake order of the seeds. Move a team to change its pool, then create the pool games.`,
  };
}

export function gamesFailedText(recreating: boolean, refusal: string | null): AlertText {
  return {
    title: `The pool games could not be ${recreating ? 'recreated' : 'created'}.`,
    description: refusal ?? CHECK_CONNECTION,
  };
}

export function gamesOfflineText(recreating: boolean): string {
  return recreating
    ? 'The pool games are unchanged. Try again when you’re connected.'
    : 'No pool games were created. Try again when you’re connected.';
}

export function gamesCreatedText(
  recreated: boolean,
  gameCount: number,
  poolCount: number,
): AlertText {
  return {
    title: recreated ? 'Pool games recreated' : 'Pool games created',
    description: `${gameCount} ${gameCount === 1 ? 'game' : 'games'} in ${poolCount} pools. Structure and Sets per game are closed now. A moved team changes the games when you recreate them.`,
  };
}

export function unassignedNote(count: number): string {
  return `${count} confirmed ${count === 1 ? 'team is' : 'teams are'} in no pool. Split the teams again to place ${count === 1 ? 'it' : 'them'}.`;
}

export function unconfirmedPoolNote(count: number): string {
  return `${notConfirmedText(count)}, so ${count === 1 ? 'it is' : 'they are'} in no pool.`;
}

/** Teams that lost their confirmation after their pool's games were created. */
export function keptTeamsNote(count: number): string {
  return count === 1
    ? "1 team in the pools isn't confirmed. It keeps its games, but can't go on to the bracket until it is confirmed."
    : `${count} teams in the pools aren't confirmed. They keep their games, but can't go on to the bracket until they are confirmed.`;
}

export function poolTeamsText(confirmed: number, notConfirmed: number): string {
  return notConfirmed === 0
    ? teamsText(confirmed)
    : `${teamsText(confirmed)} · ${notConfirmed} not confirmed`;
}

export const STALE_GAMES_NOTE =
  'The pools changed after the games were created. Recreate the games to use the pools as they are.';

export function undoSplitFailedText(refusal: string | null): AlertText {
  return {
    title: 'The split could not be undone.',
    description: refusal ?? CHECK_CONNECTION,
  };
}

export function undoSplitOfflineText(): string {
  return 'The pools stay as they are. Try again when you’re connected.';
}

export const SPLIT_RESTORED_TEXT: AlertText = {
  title: 'Earlier pools restored',
  description: 'The teams are back in the pools they were in before the split.',
};
