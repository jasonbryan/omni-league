import { ConvexError } from 'convex/values';
import type { FeeLimit } from '../../../../convex/lib/billedFeeLimit';
import { formatUsd } from '../../../../convex/lib/price';
import type { AlertText, OfflineAlertText } from '../admin/alert-text';
import { feeLimitIn, feeLimitText } from '../admin/billed-fee-limit-text';
import { disconnectedText, pastDueBillText } from '../admin/platform-bill-text';
import type { SeasonFreeAgents } from './season-context';
import type { PaymentsViewer } from '../admin/payments-viewer';

export type PlaceFailure =
  | { kind: 'offline' }
  | { kind: 'onTeam'; teamName: string }
  | { kind: 'alreadyPlaced' }
  | { kind: 'teamFull' }
  | { kind: 'unpaid' }
  | { kind: 'paymentsUnavailable'; organizationName: string }
  | { kind: 'billPastDue' }
  | { kind: 'stripeDisconnected' }
  | { kind: 'overFeeLimit'; feeLimit: FeeLimit | null }
  | { kind: 'failed' };

type FreeAgentPayment = NonNullable<SeasonFreeAgents['rows'][number]['payment']>;

export type PlaceAlertView =
  ({ kind: 'offline' } & OfflineAlertText) | ({ kind: 'failed' } & AlertText);

const players = (count: number) => `${count} ${count === 1 ? 'player' : 'players'}`;

/** Only a refusal's code is read: any other failure's message is server detail the page never shows. */
export function placeFailureOf(error: unknown): PlaceFailure {
  if (!(error instanceof ConvexError)) return { kind: 'failed' };
  const data: unknown = error.data;
  if (typeof data !== 'object' || data === null) return { kind: 'failed' };
  const { code, teamName, organizationName } = data as Record<string, unknown>;
  if (
    (code === 'alreadyOnTeam' || code === 'alreadyOnAnotherTeam') &&
    typeof teamName === 'string'
  ) {
    return { kind: 'onTeam', teamName };
  }
  if (code === 'alreadyPlaced') return { kind: 'alreadyPlaced' };
  if (code === 'teamFull') return { kind: 'teamFull' };
  if (code === 'freeAgentUnpaid') return { kind: 'unpaid' };
  if (code === 'platform_bill_past_due') return { kind: 'billPastDue' };
  if (code === 'stripe_disconnected') return { kind: 'stripeDisconnected' };
  if (code === 'billed_fee_cap') return { kind: 'overFeeLimit', feeLimit: feeLimitIn(error) };
  if (code === 'payments_unavailable' && typeof organizationName === 'string') {
    return { kind: 'paymentsUnavailable', organizationName };
  }
  return { kind: 'failed' };
}

export function placeFailureText(
  failure: PlaceFailure,
  name: string,
  viewer: PaymentsViewer,
): PlaceAlertView {
  const title = `${name} could not be placed.`;
  switch (failure.kind) {
    case 'offline':
      return {
        kind: 'offline',
        description: `${name} is still waiting. Try again when you’re connected.`,
      };
    case 'onTeam':
      return {
        kind: 'failed',
        title,
        description: `They’re already on ${failure.teamName} in this season.`,
      };
    case 'alreadyPlaced':
      return { kind: 'failed', title, description: 'They’ve already been placed on a team.' };
    case 'teamFull':
      return { kind: 'failed', title, description: 'The team is full.' };
    case 'unpaid':
      return { kind: 'failed', title, description: `${name} hasn't paid the player price yet.` };
    case 'paymentsUnavailable':
      return {
        kind: 'failed',
        title,
        description: `${failure.organizationName} isn't taking payments right now, so players can't be placed on this team.`,
      };
    case 'billPastDue':
      return { kind: 'failed', title, ...pastDueBillText(viewer) };
    case 'stripeDisconnected':
      return { kind: 'failed', title, ...disconnectedText(viewer) };
    case 'overFeeLimit':
      return { kind: 'failed', title, ...feeLimitText(failure.feeLimit, viewer) };
    case 'failed':
      return { kind: 'failed', title, description: 'Check your connection and try again.' };
  }
}

const PAYMENT_TEXTS = {
  due: 'Payment due',
  processing: 'Payment processing…',
  paid: 'Paid',
} as const satisfies Record<FreeAgentPayment['state'], string>;

/** A refund or a dispute stands in for "Paid", which it implies. */
export function freeAgentPaymentText({
  state,
  adjustments,
  paidOffline,
}: FreeAgentPayment): string {
  return adjustments?.join(' · ') ?? (paidOffline ? 'Paid offline' : PAYMENT_TEXTS[state]);
}

export const RETURN_BY_HAND = "Return their money yourself if you don't place them.";

/** What the organization owes back once nobody places them; `null` for nothing. */
export function freeAgentRefundText({
  refundableCents,
  paidOffline,
}: FreeAgentPayment): string | null {
  if (paidOffline) return RETURN_BY_HAND;
  return refundableCents === undefined
    ? null
    : `Refund ${formatUsd(refundableCents)} if you don't place them.`;
}

export function placedText(
  name: string,
  teamName: string,
  rosterCount: number,
  minimumRosterSize: number,
): AlertText {
  const roster =
    rosterCount <= minimumRosterSize
      ? `${rosterCount} of ${players(minimumRosterSize)}`
      : players(rosterCount);
  return { title: `${name} is on ${teamName} now.`, description: `${teamName} has ${roster}.` };
}
