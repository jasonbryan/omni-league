import type Stripe from 'stripe';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import { paymentOfIntent } from '../lib/payments';
import { applyDispute, applyRefund, type StripeObjectReport } from '../lib/paymentWrites';
import type { StripeEventOutcome } from '../lib/stripeEvents';

type DisputeStatus = NonNullable<Doc<'payments'>['disputeStatus']>;

const FINISHED_STATUSES: ReadonlyMap<string, DisputeStatus> = new Map([
  ['lost', 'lost'],
  ['won', 'closed'],
  ['warning_closed', 'closed'],
  ['prevented', 'closed'],
]);
const RESPONSE_STATUSES: readonly string[] = ['needs_response', 'warning_needs_response'];

const milliseconds = (seconds: number) => seconds * 1000;

/** The organization also has charges of its own on the account, which no payment here stands for. */
async function paymentBehind(
  ctx: MutationCtx,
  { payment_intent: intent }: Pick<Stripe.Charge | Stripe.Dispute, 'payment_intent'>,
): Promise<Doc<'payments'> | null> {
  const id = typeof intent === 'string' ? intent : intent?.id;
  return id === undefined ? null : paymentOfIntent(ctx, id);
}

function reportOf(
  event: Stripe.Event,
  { organizationId }: Doc<'connectedAccounts'>,
  { amount, currency }: Pick<Stripe.Charge | Stripe.Dispute, 'amount' | 'currency'>,
): StripeObjectReport {
  return {
    organizationId,
    stripeAccountId: event.account ?? '',
    amount,
    currency,
    at: milliseconds(event.created),
  };
}

export async function applyRefundEvent(
  ctx: MutationCtx,
  event: Stripe.Event,
  connectedAccount: Doc<'connectedAccounts'>,
): Promise<StripeEventOutcome> {
  if (event.type !== 'charge.refunded') throw new Error(`Not a refund event: ${event.type}`);
  const charge = event.data.object;
  const payment = await paymentBehind(ctx, charge);
  if (payment === null) return 'ignored_unknown_payment';
  return applyRefund(ctx, payment, {
    ...reportOf(event, connectedAccount, charge),
    refundedAmount: charge.amount_refunded,
  });
}

function disputeOf(event: Stripe.Event): Stripe.Dispute {
  switch (event.type) {
    case 'charge.dispute.created':
    case 'charge.dispute.updated':
    case 'charge.dispute.closed':
      return event.data.object;
    default:
      throw new Error(`Not a dispute event: ${event.type}`);
  }
}

export async function applyDisputeEvent(
  ctx: MutationCtx,
  event: Stripe.Event,
  connectedAccount: Doc<'connectedAccounts'>,
): Promise<StripeEventOutcome> {
  const dispute = disputeOf(event);
  const payment = await paymentBehind(ctx, dispute);
  if (payment === null) return 'ignored_unknown_payment';
  const { due_by: dueBy } = dispute.evidence_details;
  return applyDispute(ctx, payment, {
    ...reportOf(event, connectedAccount, dispute),
    disputeId: dispute.id,
    status: FINISHED_STATUSES.get(dispute.status) ?? 'open',
    needsResponse: RESPONSE_STATUSES.includes(dispute.status),
    // Stripe sends 0 when the payer's bank takes no response.
    evidenceDueBy: dueBy ? milliseconds(dueBy) : null,
  });
}
