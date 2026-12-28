// The only writer of `platformBills`. A bill only moves forward, whether Stripe's answer or its event comes first.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import {
  isInvoiceOfBill,
  isPastDue,
  type PlatformBillStatus,
  type StripeInvoice,
} from './platformBills';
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
  past_due: 2,
  uncollectible: 3,
  paid: 4,
  void: 4,
};

type InvoiceOutcome = Extract<StripeEventOutcome, 'applied' | 'rejected_mismatch'>;

export async function applyInvoice(
  ctx: Ctx,
  platformBillId: Id<'platformBills'>,
  invoice: StripeInvoice,
  now = Date.now(),
): Promise<InvoiceOutcome> {
  const bill = await ctx.db.get('platformBills', platformBillId);
  if (bill === null) throw new Error('No platform bill has this id');
  const { hostedInvoiceUrl, dueAt } = invoice;
  if (
    invoice.status === null ||
    invoice.id !== bill.stripeInvoiceId ||
    !isInvoiceOfBill(bill, invoice)
  ) {
    return 'rejected_mismatch';
  }
  const status =
    invoice.status === 'open' && bill.status === 'past_due' ? 'past_due' : invoice.status;
  if (status !== bill.status && STEP[status] <= STEP[bill.status]) return 'applied';
  await ctx.db.patch('platformBills', platformBillId, {
    status,
    ...(status === 'open' && bill.status !== 'open' && { openedAt: now }),
    ...(hostedInvoiceUrl !== null && { hostedInvoiceUrl }),
    ...(dueAt !== null && { dueAt }),
  });
  return 'applied';
}

/** The bill stays `uncollectible`, and can still be paid or voided. */
export async function clearBillRestriction(
  ctx: Ctx,
  platformBillId: Id<'platformBills'>,
): Promise<void> {
  const bill = await ctx.db.get('platformBills', platformBillId);
  if (bill?.status !== 'uncollectible') {
    throw new Error('Only an uncollectible bill can be cleared');
  }
  await ctx.db.patch('platformBills', platformBillId, { restrictionClearedAt: Date.now() });
}

/** Applies what Stripe answered about an unpaid bill, then marks it past due if it is still open. */
export async function applyCheckedInvoice(
  ctx: Ctx,
  platformBillId: Id<'platformBills'>,
  invoice: StripeInvoice,
): Promise<InvoiceOutcome> {
  const outcome = await applyInvoice(ctx, platformBillId, invoice);
  const bill = await ctx.db.get('platformBills', platformBillId);
  if (outcome === 'applied' && bill?.status === 'open' && isPastDue(bill, invoice, Date.now())) {
    await ctx.db.patch('platformBills', platformBillId, { status: 'past_due' });
  }
  return outcome;
}
