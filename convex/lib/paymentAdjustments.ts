import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { minorNameKey } from './minorName';
import { playerPaymentsOfTeam } from './payments';
import { formatUsd } from './price';

type AdjustedPayment = Pick<
  Doc<'payments'>,
  'amount' | 'refundedAmount' | 'disputeAmount' | 'disputeStatus'
>;

export interface PaymentAdjustments {
  refundedCents: number;
  fullyRefunded: boolean;
  dispute: 'open' | 'lost' | null;
}

export function paymentAdjustments({
  amount,
  refundedAmount: refundedCents = 0,
  disputeStatus,
}: AdjustedPayment): PaymentAdjustments {
  return {
    refundedCents,
    fullyRefunded: refundedCents >= amount,
    dispute: disputeStatus === undefined || disputeStatus === 'closed' ? null : disputeStatus,
  };
}

export function refundableCents(payment: AdjustedPayment): number {
  const { refundedCents, dispute } = paymentAdjustments(payment);
  const disputedCents = dispute === null ? 0 : (payment.disputeAmount ?? 0);
  return Math.max(0, payment.amount - refundedCents - disputedCents);
}

const DISPUTE_TEXTS = { open: 'Disputed', lost: 'Dispute lost' } as const;

export function adjustmentText(payment: AdjustedPayment): string | null {
  const { refundedCents, fullyRefunded, dispute } = paymentAdjustments(payment);
  const texts: string[] = [];
  if (fullyRefunded) texts.push('Refunded');
  else if (refundedCents > 0) texts.push(`Partly refunded (${formatUsd(refundedCents)})`);
  if (dispute !== null) texts.push(DISPUTE_TEXTS[dispute]);
  return texts.length === 0 ? null : texts.join(' · ');
}

function personKey({ userId, minorName }: Doc<'rosterEntries'>): string {
  return JSON.stringify(minorName === undefined ? [userId] : [userId, minorNameKey(minorName)]);
}

export async function playerAdjustments(
  ctx: Pick<QueryCtx, 'db'>,
  teamId: Id<'teams'>,
  entries: readonly Doc<'rosterEntries'>[],
): Promise<ReadonlyMap<Id<'rosterEntries'>, string[]>> {
  const current = new Map<Id<'rosterEntries'>, string[]>();
  const earlier = new Map<Id<'rosterEntries'>, string[]>();
  const rostered = new Set(entries.map(({ _id }) => _id));
  const entryOfPerson = new Map(entries.map((entry) => [personKey(entry), entry._id]));
  for (const payment of await playerPaymentsOfTeam(ctx, teamId, 'paid')) {
    const text = adjustmentText(payment);
    const paidFor = payment.rosterEntryId;
    if (text === null || paidFor === undefined) continue;
    if (rostered.has(paidFor)) {
      current.set(paidFor, [text]);
      continue;
    }
    const removed = await ctx.db.get('rosterEntries', paidFor);
    const now = removed?.status === 'removed' ? entryOfPerson.get(personKey(removed)) : undefined;
    if (now !== undefined) {
      earlier.set(now, [...(earlier.get(now) ?? []), `Earlier payment: ${text}`]);
    }
  }
  return new Map(
    entries.map(({ _id }) => [_id, [...(current.get(_id) ?? []), ...(earlier.get(_id) ?? [])]]),
  );
}
