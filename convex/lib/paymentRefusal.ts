// Imports only `convex/values`, so the app can import it.
import { ConvexError } from 'convex/values';
import type { FeeLimit } from './billedFeeLimit';

export type PaymentRefusal =
  | 'not_priced'
  | 'not_rostered'
  | 'not_waiting'
  | 'already_paid'
  | 'payment_processing'
  | 'payment_in_progress'
  | 'payments_unavailable'
  | 'payments_not_configured'
  | 'site_url_unset'
  | 'checkout_expiring'
  | 'checkout_replaced'
  | 'checkout_failed';

/** Why nothing more can be added to an organization's platform bill. */
export type BillingRefusal = 'platform_bill_past_due' | 'stripe_disconnected' | 'billed_fee_cap';

/** Holds the code only, because players get it too. */
export function billingRefused(code: BillingRefusal): ConvexError<{ code: BillingRefusal }> {
  return new ConvexError({ code });
}

/** For someone who may open the organization's Payments page. */
export function billingRefusedOverLimit(
  feeLimit: FeeLimit,
): ConvexError<{ code: BillingRefusal; feeLimit: FeeLimit }> {
  return new ConvexError({ code: 'billed_fee_cap' as const, feeLimit });
}

export function paymentRefused(code: PaymentRefusal): ConvexError<{ code: PaymentRefusal }> {
  return new ConvexError({ code });
}

/** For a refusal outside a payment, where the page may not hold the organization's name. */
export function paymentsUnavailable(
  organizationName: string,
): ConvexError<{ code: 'payments_unavailable'; organizationName: string }> {
  return new ConvexError({ code: 'payments_unavailable', organizationName });
}

export const STRIPE_NOT_ACTIVE_MESSAGE =
  "Your organization's Stripe account must be able to take payments before you publish.";

/** Holds the message too, for a page from an earlier release that shows it as it is. `paymentsPath` is only for someone who may open that page. */
export function stripeNotActive(
  paymentsPath: string | null,
): ConvexError<{ code: 'stripe_not_active'; message: string; paymentsPath?: string }> {
  return new ConvexError({
    code: 'stripe_not_active',
    message: STRIPE_NOT_ACTIVE_MESSAGE,
    ...(paymentsPath !== null && { paymentsPath }),
  });
}

/** Whichever the reason, a player is told only that joining is paused. */
export const isBillingRefusal = (failure: unknown): boolean =>
  isPaymentRefusal(failure, 'platform_bill_past_due') ||
  isPaymentRefusal(failure, 'stripe_disconnected') ||
  isPaymentRefusal(failure, 'billed_fee_cap');

/** `null` for any other failure. */
export function stripeNotActiveOf(failure: unknown): { paymentsPath: string | null } | null {
  if (!isPaymentRefusal(failure, 'stripe_not_active')) return null;
  const { paymentsPath } = (failure as ConvexError<{ paymentsPath?: string }>).data;
  return { paymentsPath: paymentsPath ?? null };
}

export function isPaymentRefusal(
  failure: unknown,
  code: PaymentRefusal | BillingRefusal | 'stripe_not_active',
): boolean {
  if (!(failure instanceof ConvexError)) return false;
  const data: unknown = failure.data;
  return typeof data === 'object' && data !== null && (data as { code?: unknown }).code === code;
}
