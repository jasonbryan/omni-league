import { ConvexError } from 'convex/values';
import {
  LEAGUE_GAME_MESSAGES,
  formatGameDate,
  formatGameDay,
  formatGameTime,
  type PublishPlan,
} from '../../../../convex/lib/leagueGameInput';

const LIST = new Intl.ListFormat('en-US', { type: 'conjunction' });

const gamesText = (count: number) => `${count} ${count === 1 ? 'game' : 'games'}`;

export interface QuestionText {
  heading: string;
  body: string;
}

function heldForTeamsText(count: number, teamNames: readonly string[]): string {
  const stays = count === 1 ? 'game stays a draft' : 'games stay drafts';
  const are = teamNames.length === 1 ? 'is' : 'are';
  return `${count} ${stays} until ${LIST.format(teamNames)} ${are} confirmed.`;
}

function heldPastText(count: number): string {
  return count === 1
    ? '1 game stays a draft because its date has passed. Change its date to publish it.'
    : `${count} games stay drafts because their dates have passed. Change their dates to publish them.`;
}

export function publishQuestion(plan: PublishPlan<unknown>): QuestionText {
  const count = plan.publish.length;
  const parts = [`Players and visitors will see ${count === 1 ? 'it' : 'them'}.`];
  if (plan.heldForTeams.length > 0) {
    parts.push(heldForTeamsText(plan.heldForTeams.length, plan.heldTeamNames));
  }
  if (plan.heldPast.length > 0) parts.push(heldPastText(plan.heldPast.length));
  return { heading: `Publish ${gamesText(count)}?`, body: parts.join(' ') };
}

export const publishedText = (count: number): string => `${gamesText(count)} published.`;

export const NOTHING_TO_PUBLISH =
  "No draft game can be published yet: each has a team that isn't confirmed or a date that has passed.";

/** Why Publish schedule does nothing, or `null` when it can publish. */
export function publishBlockedText(
  seasonPublished: boolean,
  plan: PublishPlan<unknown>,
): string | null {
  if (!seasonPublished) return LEAGUE_GAME_MESSAGES.seasonNotPublished;
  return plan.publish.length === 0 ? NOTHING_TO_PUBLISH : null;
}

export function deleteQuestion({ date }: { date: string }): QuestionText {
  return {
    heading: `Delete the game on ${formatGameDate(date)}?`,
    body: "It goes off the public schedule. This can't be undone.",
  };
}

interface NamedGame {
  date: string;
  startTime: string;
  teamA: { name: string };
  teamB: { name: string };
}

/** Tells one row's buttons from another's for a screen reader. */
export function gameName({ date, startTime, teamA, teamB }: NamedGame): string {
  return `${teamA.name} v ${teamB.name}, ${formatGameDay(date)}, ${formatGameTime(startTime)}`;
}

/** What a function of `convex/leagueGames.ts` refused, or `null` for any other failure. */
export function refusalOf(failure: unknown): { code: string; message: string } | null {
  if (!(failure instanceof ConvexError)) return null;
  const { code, message } = failure.data as Record<string, unknown>;
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : null;
}
