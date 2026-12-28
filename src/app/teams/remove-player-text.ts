import { ConvexError } from 'convex/values';
import { placePassesOn, placeReuseCutoffDate } from '../../../convex/lib/placeReuse';
import type { AlertText, OfflineAlertText } from '../organizations/admin/alert-text';

export type RemoveFailure =
  { kind: 'offline' } | { kind: 'captainRequired' } | { kind: 'notRostered' } | { kind: 'failed' };

export type RemoveAlertView =
  ({ kind: 'offline' } & OfflineAlertText) | ({ kind: 'failed' } & AlertText);

/** What the team page says about the team's season or tournament. */
export interface PaidPlaceParent {
  kind: 'season' | 'tournament';
  startDate?: string;
  earliestPublishedGameDate?: string;
  hasPrice?: true;
  gamesCreated?: true;
  startMoved?: true;
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

/** A stored calendar date, such as `Feb 20, 2027`. */
const day = (date: string): string => DAY_FORMAT.format(new Date(`${date}T00:00:00Z`));

/** A placed free agent takes what they paid along, whatever the date. */
export const PAYMENT_LEAVES_TEXT =
  'What they paid goes with them, so their place doesn’t pass to another player.';

/** An invite refuses a waiting free agent, so only an organizer can bring them back. */
export const leavesText = (isPlacement: boolean): string =>
  isPlacement
    ? 'They’ll lose access to the team page and be a free agent again. An organizer can place them on a team.'
    : 'They’ll lose access to the team page. You can invite them again later.';

/** `null` where nobody on the team has paid for a place: a free season's or tournament's fees are only the organization's to know. */
export function paidPlaceText(parent: PaidPlaceParent, nowMs: number): string | null {
  const { kind, startDate, earliestPublishedGameDate, hasPrice, gamesCreated, startMoved } = parent;
  if (startDate === undefined || !hasPrice) return null;
  const limits = { startDate, earliestPublishedGameDate };
  const cutoffDate = placeReuseCutoffDate(limits);
  const passesOn = placePassesOn(limits, nowMs);
  if (cutoffDate !== startDate) {
    // The game may since have moved or been deleted, so neither line says that one is on this date.
    return passesOn
      ? `Their place is paid for, and it’s before ${day(cutoffDate)}, the first date a game was scheduled for, so it passes to the next player who needs one.`
      : `Their place is paid for, but a game was scheduled for ${day(cutoffDate)}, so it doesn’t pass to another player.`;
  }
  if (!passesOn) {
    return `Their place is paid for, but the ${kind} has started, so it doesn’t pass to another player.`;
  }
  if (gamesCreated) {
    return `Their place is paid for, but the ${kind}’s games are made, so it doesn’t pass to another player.`;
  }
  if (startMoved) {
    return `Their place is paid for, but the ${kind}’s first start date has come, so it doesn’t pass to another player.`;
  }
  return `Their place is paid for, and the ${kind} hasn’t started (it starts ${day(startDate)}), so it passes to the next player who needs one.`;
}

/** Only a refusal's code is read: any other failure's message is server detail the page never shows. */
export function removeFailureOf(error: unknown): RemoveFailure {
  if (!(error instanceof ConvexError)) return { kind: 'failed' };
  const data: unknown = error.data;
  if (typeof data !== 'object' || data === null) return { kind: 'failed' };
  const { code } = data as { code?: unknown };
  if (code === 'captainRequired') return { kind: 'captainRequired' };
  if (code === 'notRostered') return { kind: 'notRostered' };
  return { kind: 'failed' };
}

export function removeFailureText(failure: RemoveFailure, name: string): RemoveAlertView {
  const title = `${name} could not be removed.`;
  switch (failure.kind) {
    case 'offline':
      return {
        kind: 'offline',
        description: `${name} is still on the team. Try again when you’re connected.`,
      };
    case 'captainRequired':
      return { kind: 'failed', title, description: 'A team needs its captain.' };
    case 'notRostered':
      return { kind: 'failed', title, description: 'They’re no longer on the team.' };
    case 'failed':
      return { kind: 'failed', title, description: 'Check your connection and try again.' };
  }
}

export function removedText(name: string, teamName: string, isPlacement: boolean): AlertText {
  return {
    title: `${name} was removed from ${teamName}.`,
    description: isPlacement
      ? 'They can no longer open this page. They’re a free agent again, and an organizer can place them.'
      : 'They can no longer open this page. You can invite them again.',
  };
}
