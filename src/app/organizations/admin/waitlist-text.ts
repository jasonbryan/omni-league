import { ConvexError } from 'convex/values';
import type { FeeLimit } from '../../../../convex/lib/billedFeeLimit';
import { TEAM_MESSAGES } from '../../../../convex/lib/teamInput';
import type { AlertText } from './alert-text';
import { feeLimitIn, feeLimitText } from './billed-fee-limit-text';
import { disconnectedText, pastDueBillText } from './platform-bill-text';
import type { PaymentsViewer } from './payments-viewer';

export type WaitlistSubject = 'season' | 'tournament';

export type PromoteFailure =
  | { kind: 'noRoom' }
  | { kind: 'captainOnTeam'; teamName: string }
  | { kind: 'alreadyPromoted' }
  | { kind: 'bracketCreated' }
  | { kind: 'paymentsUnavailable'; organizationName: string }
  | { kind: 'billPastDue' }
  | { kind: 'stripeDisconnected' }
  | { kind: 'overFeeLimit'; feeLimit: FeeLimit | null }
  | { kind: 'failed' };

/** Only a refusal's code is read: any other failure's message is server detail the page never shows. */
export function promoteFailureOf(error: unknown): PromoteFailure {
  if (!(error instanceof ConvexError)) return { kind: 'failed' };
  const data: unknown = error.data;
  if (typeof data !== 'object' || data === null) return { kind: 'failed' };
  const { code, teamName, organizationName } = data as Record<string, unknown>;
  if (code === 'noRoom') return { kind: 'noRoom' };
  if (code === 'alreadyPromoted') return { kind: 'alreadyPromoted' };
  if (code === 'bracketCreated') return { kind: 'bracketCreated' };
  if (code === 'platform_bill_past_due') return { kind: 'billPastDue' };
  if (code === 'stripe_disconnected') return { kind: 'stripeDisconnected' };
  if (code === 'billed_fee_cap') return { kind: 'overFeeLimit', feeLimit: feeLimitIn(error) };
  if (code === 'payments_unavailable' && typeof organizationName === 'string') {
    return { kind: 'paymentsUnavailable', organizationName };
  }
  if (
    (code === 'alreadyOnTeam' || code === 'alreadyOnAnotherTeam') &&
    typeof teamName === 'string'
  ) {
    return { kind: 'captainOnTeam', teamName };
  }
  return { kind: 'failed' };
}

export function promoteFailureText(
  failure: PromoteFailure,
  teamName: string,
  captainName: string,
  subject: WaitlistSubject,
  viewer: PaymentsViewer,
): AlertText {
  const title = `${teamName} could not be promoted.`;
  switch (failure.kind) {
    case 'noRoom':
      return {
        title,
        description: subject === 'season' ? TEAM_MESSAGES.noRoom : TEAM_MESSAGES.noRoomInTournament,
      };
    case 'captainOnTeam':
      return { title, description: `${captainName} is already on ${failure.teamName}.` };
    case 'alreadyPromoted':
      return { title, description: TEAM_MESSAGES.alreadyPromoted };
    case 'bracketCreated':
      return { title, description: TEAM_MESSAGES.promoteBracketCreated };
    case 'paymentsUnavailable':
      return {
        title,
        description: `${failure.organizationName} isn't taking payments right now, so teams can't be moved into this ${subject}.`,
      };
    case 'billPastDue':
      return { title, ...pastDueBillText(viewer) };
    case 'stripeDisconnected':
      return { title, ...disconnectedText(viewer) };
    case 'overFeeLimit':
      return { title, ...feeLimitText(failure.feeLimit, viewer) };
    case 'failed':
      return { title, description: 'Check your connection and try again.' };
  }
}

export function promoteOfflineText(teamName: string): string {
  return `${teamName} is still waiting. Try again when you’re connected.`;
}

export function promotedText(
  teamName: string,
  captainName: string,
  teamCount: number,
  maxTeams: number | undefined,
  subject: WaitlistSubject,
): AlertText {
  const teams = maxTeams === undefined ? `${teamCount}` : `${teamCount} of ${maxTeams}`;
  return {
    title: `${teamName} is a team now.`,
    description: `${captainName} is its captain and can invite players. The ${subject} has ${teams} teams.`,
  };
}

export function waitlistEmptyText(subject: WaitlistSubject): string {
  return `When the ${subject} is full, teams that register wait here in the order they joined.`;
}

export function waitlistNote(
  teamCount: number,
  maxTeams: number | undefined,
  subject: WaitlistSubject,
): AlertText {
  if (maxTeams !== undefined && teamCount >= maxTeams) {
    return {
      title: `The ${subject} is full`,
      description: 'Raise the maximum teams to promote a waiting team.',
    };
  }
  const room =
    maxTeams === undefined
      ? 'Room for more teams'
      : `Room for ${maxTeams - teamCount} more ${maxTeams - teamCount === 1 ? 'team' : 'teams'}`;
  return {
    title: room,
    description:
      'While teams are waiting, new teams still join the waitlist, so promote to fill the places.',
  };
}

export const WAITLIST_LOCKED_NOTE: AlertText = {
  title: 'The bracket is created',
  description: 'Waiting teams cannot be promoted now.',
};
