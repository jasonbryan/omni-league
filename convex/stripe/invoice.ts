import type Stripe from 'stripe';
import type { StripeInvoice, StripeInvoiceStatus } from '../lib/platformBills';

const STATUSES: ReadonlyMap<string, StripeInvoiceStatus> = new Map([
  ['draft', 'draft'],
  ['open', 'open'],
  ['paid', 'paid'],
  ['void', 'void'],
  ['uncollectible', 'uncollectible'],
]);

/** `payments` and each PaymentIntent are there only when the request expands them, and a list can stop short. Stripe marks an invoice paid a moment after its payment succeeds, so until then the answer does not say. */
function paymentProcessingOf({
  payments,
  status: invoiceStatus,
}: Stripe.Invoice): boolean | undefined {
  if (payments === undefined) return undefined;
  const intents = payments.data
    .filter(({ payment }) => payment.type === 'payment_intent')
    .map(({ payment }) => payment.payment_intent);
  const read = intents.filter((intent) => typeof intent === 'object');
  if (read.some(({ status }) => status === 'processing')) return true;
  if (invoiceStatus === 'open' && read.some(({ status }) => status === 'succeeded')) {
    return undefined;
  }
  return read.length === intents.length && !payments.has_more ? false : undefined;
}

export function stripeInvoiceOf(invoice: Stripe.Invoice): StripeInvoice {
  const paymentProcessing = paymentProcessingOf(invoice);
  return {
    id: invoice.id,
    status: STATUSES.get(invoice.status ?? '') ?? null,
    stripeAccountId: invoice.customer_account,
    currency: invoice.currency,
    total: invoice.total,
    hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
    dueAt: invoice.due_date === null ? null : invoice.due_date * 1000,
    ...(paymentProcessing !== undefined && { paymentProcessing }),
  };
}
