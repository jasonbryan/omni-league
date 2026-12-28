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
  /** `null` also for a dispute that closed with nothing lost. */
  dispute: 'open' | 'lost' | null;
}

/** What a refund or a dispute says beside a payment, which stays paid. */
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

/** What a refund can still give back. The payer's bank may already return a disputed part, so a refund of it could pay them twice. */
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

/** One person on one team, however often they were removed and rostered again. */
function personKey({ userId, minorName }: Doc<'rosterEntries'>): string {
  return JSON.stringify(minorName === undefined ? [userId] : [userId, minorNameKey(minorName)]);
}

/**
 * For each of the team's rostered `entries`: its own payment first, then what the same person paid
 * for an entry since removed, which no other line on the page stands for.
 */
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
