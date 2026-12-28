// The only writer of `platformBills`. A bill only moves forward, whether Stripe's answer or its event comes first.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { closeFeeGroup } from './feeAssessmentWrites';
import { feeGroupParent } from './feeGroupParent';
import { feeReasonText } from './feeReasonText';
import {
  isInvoiceOfBill,
  isPastDue,
  MAX_BILL_GROUPS,
  MIN_BILL_CENTS,
  type PlatformBillStatus,
  type StripeInvoice,
} from './platformBills';
import type { StripeEventOutcome } from './stripeEvents';

type Ctx = Pick<MutationCtx, 'db'>;

type NewBill = Pick<
  Doc<'platformBills'>,
  'organizationId' | 'period' | 'stripeAccountId' | 'closedOnDisconnect'
>;

export function insertDraftBill(
  ctx: Ctx,
  bill: NewBill & Pick<Doc<'platformBills'>, 'amountCents'>,
): Promise<Id<'platformBills'>> {
  return ctx.db.insert('platformBills', { ...bill, status: 'draft' });
}

/** Closes the organization's pending fees onto one bill. `null` when they are too few to bill, and the groups past the limit stay `pending` for the next bill. */
export async function closePendingFees(
  ctx: MutationCtx,
  bill: NewBill,
): Promise<Id<'platformBills'> | null> {
  const groups = await ctx.db
    .query('billedFeeGroups')
    .withIndex('by_organizationId_and_status', (q) =>
      q.eq('organizationId', bill.organizationId).eq('status', 'pending'),
    )
    .take(MAX_BILL_GROUPS);
  const amountCents = groups.reduce((sum, group) => sum + group.amountCents, 0);
  if (amountCents < MIN_BILL_CENTS) return null;
  const platformBillId = await insertDraftBill(ctx, { ...bill, amountCents });
  for (const group of groups) {
    const itemDescription = await itemDescriptionOf(ctx, group);
    await closeFeeGroup(ctx, group, { platformBillId, itemDescription });
  }
  return platformBillId;
}

/** A name that is gone is left out, so one group never holds up the organization's bill. */
async function itemDescriptionOf(
  ctx: Pick<QueryCtx, 'db'>,
  group: Doc<'billedFeeGroups'>,
): Promise<string> {
  const parent = await feeGroupParent(ctx, group);
  const names =
    parent.kind === 'season' ? [parent.league?.name, parent.season?.name] : [parent.program?.name];
  const reason = feeReasonText({ ...group, parent: parent.kind });
  return [...names, reason].filter((part) => part !== undefined).join(' · ');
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
