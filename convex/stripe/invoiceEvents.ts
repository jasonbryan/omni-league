import type Stripe from 'stripe';
import type { MutationCtx } from '../_generated/server';
import {
  isInvoiceOfBill,
  platformBillOfInvoice,
  type StripeInvoiceStatus,
} from '../lib/platformBills';
import { applyInvoice } from '../lib/platformBillWrites';
import type { StripeEventOutcome } from '../lib/stripeEvents';
import { stripeInvoiceOf } from './invoice';

interface InvoiceEvent {
  invoice: Stripe.Invoice;
  /** `null` for a failed payment, which leaves the invoice open to be paid again. */
  status: StripeInvoiceStatus | null;
}

function invoiceEventOf(event: Stripe.Event): InvoiceEvent {
  switch (event.type) {
    case 'invoice.payment_failed':
      return { invoice: event.data.object, status: null };
    case 'invoice.finalized':
      return { invoice: event.data.object, status: 'open' };
    case 'invoice.paid':
      return { invoice: event.data.object, status: 'paid' };
    case 'invoice.voided':
      return { invoice: event.data.object, status: 'void' };
    case 'invoice.marked_uncollectible':
      return { invoice: event.data.object, status: 'uncollectible' };
    default:
      throw new Error(`Not an invoice event: ${event.type}`);
  }
}

export async function applyInvoiceEvent(
  ctx: MutationCtx,
  event: Stripe.Event,
): Promise<StripeEventOutcome> {
  const { invoice, status } = invoiceEventOf(event);
  const bill = await platformBillOfInvoice(ctx, invoice.id);
  if (bill === null) return 'ignored_unknown_bill';
  const reported = stripeInvoiceOf(invoice);
  if (status === null) return isInvoiceOfBill(bill, reported) ? 'applied' : 'rejected_mismatch';
  return applyInvoice(ctx, bill._id, { ...reported, status });
}
