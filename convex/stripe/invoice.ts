import type Stripe from 'stripe';
import type { PlatformBillStatus, StripeInvoice } from '../lib/platformBills';

const STATUSES: ReadonlyMap<string, PlatformBillStatus> = new Map([
  ['draft', 'draft'],
  ['open', 'open'],
  ['paid', 'paid'],
  ['void', 'void'],
  ['uncollectible', 'uncollectible'],
]);

export function stripeInvoiceOf(invoice: Stripe.Invoice): StripeInvoice {
  return {
    id: invoice.id,
    status: STATUSES.get(invoice.status ?? '') ?? null,
    stripeAccountId: invoice.customer_account,
    currency: invoice.currency,
    total: invoice.total,
    hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
    dueAt: invoice.due_date === null ? null : invoice.due_date * 1000,
  };
}
