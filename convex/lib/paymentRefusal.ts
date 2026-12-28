// Imports only `convex/values`, so the app can import it.
import { ConvexError } from 'convex/values';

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
export type BillingRefusal = 'platform_bill_past_due';

/** Holds the code only, because players get it too. */
export function billingRefused(code: BillingRefusal): ConvexError<{ code: BillingRefusal }> {
  return new ConvexError({ code });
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

export function isPaymentRefusal(failure: unknown, code: PaymentRefusal | BillingRefusal): boolean {
  if (!(failure instanceof ConvexError)) return false;
  const data: unknown = failure.data;
  return typeof data === 'object' && data !== null && (data as { code?: unknown }).code === code;
}
