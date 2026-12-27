import type Stripe from 'stripe';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import { applyCheckoutSession, type CheckoutResult } from '../lib/paymentWrites';
import type { StripeEventOutcome } from '../lib/stripeEvents';

interface CheckoutEvent {
  session: Stripe.Checkout.Session;
  result: CheckoutResult;
}

function checkoutEventOf(event: Stripe.Event): CheckoutEvent {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object;
      return { session, result: session.payment_status === 'paid' ? 'paid' : 'processing' };
    }
    case 'checkout.session.async_payment_succeeded':
      return { session: event.data.object, result: 'paid' };
    case 'checkout.session.async_payment_failed':
      return { session: event.data.object, result: 'failed' };
    case 'checkout.session.expired':
      return { session: event.data.object, result: 'expired' };
    default:
      throw new Error(`Not a Checkout Session event: ${event.type}`);
  }
}

/** An organization can create sessions of its own, with any metadata, on the account it owns. */
async function paymentNamedBy(
  ctx: MutationCtx,
  session: Stripe.Checkout.Session,
): Promise<Doc<'payments'> | null> {
  const named = session.metadata?.['paymentId'];
  const paymentId = typeof named === 'string' ? ctx.db.normalizeId('payments', named) : null;
  return paymentId === null ? null : ctx.db.get('payments', paymentId);
}

export async function applyCheckoutEvent(
  ctx: MutationCtx,
  event: Stripe.Event,
  { organizationId }: Doc<'connectedAccounts'>,
): Promise<StripeEventOutcome> {
  const { session, result } = checkoutEventOf(event);
  const payment = await paymentNamedBy(ctx, session);
  if (payment === null) return 'ignored_unknown_payment';
  const intent = session.payment_intent;
  return applyCheckoutSession(ctx, payment, {
    organizationId,
    stripeAccountId: event.account ?? '',
    sessionId: session.id,
    amountTotal: session.amount_total,
    currency: session.currency,
    paymentIntentId: typeof intent === 'string' ? intent : (intent?.id ?? null),
    result,
  });
}
