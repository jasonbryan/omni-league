// The only writer of `platformBills`. A bill only moves forward, whether Stripe's answer or its event comes first.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import { isInvoiceOfBill, type PlatformBillStatus, type StripeInvoice } from './platformBills';
import type { StripeEventOutcome } from './stripeEvents';

type Ctx = Pick<MutationCtx, 'db'>;

export function insertDraftBill(
  ctx: Ctx,
  bill: Pick<Doc<'platformBills'>, 'organizationId' | 'period' | 'stripeAccountId' | 'amountCents'>,
): Promise<Id<'platformBills'>> {
  return ctx.db.insert('platformBills', { ...bill, status: 'draft' });
}

/** Answers the bill's one invoice: the first id stored, when two runs created one each. */
export async function storeInvoiceId(
  ctx: Ctx,
  platformBillId: Id<'platformBills'>,
  stripeInvoiceId: string,
): Promise<string> {
  const bill = await ctx.db.get('platformBills', platformBillId);
  if (bill === null) throw new Error('No platform bill has this id');
  if (bill.stripeInvoiceId !== undefined) return bill.stripeInvoiceId;
  await ctx.db.patch('platformBills', platformBillId, { stripeInvoiceId });
  return stripeInvoiceId;
}

/** `paid` and `void` are final. An uncollectible bill can still be paid or voided. */
const STEP: Record<PlatformBillStatus, number> = {
  draft: 0,
  open: 1,
  uncollectible: 2,
  paid: 3,
  void: 3,
};

export async function applyInvoice(
  ctx: Ctx,
  platformBillId: Id<'platformBills'>,
  invoice: StripeInvoice,
): Promise<Extract<StripeEventOutcome, 'applied' | 'rejected_mismatch'>> {
  const bill = await ctx.db.get('platformBills', platformBillId);
  if (bill === null) throw new Error('No platform bill has this id');
  const { status, hostedInvoiceUrl, dueAt } = invoice;
  if (status === null || invoice.id !== bill.stripeInvoiceId || !isInvoiceOfBill(bill, invoice)) {
    return 'rejected_mismatch';
  }
  if (status !== bill.status && STEP[status] <= STEP[bill.status]) return 'applied';
  await ctx.db.patch('platformBills', platformBillId, {
    status,
    ...(hostedInvoiceUrl !== null && { hostedInvoiceUrl }),
    ...(dueAt !== null && { dueAt }),
  });
  return 'applied';
}
