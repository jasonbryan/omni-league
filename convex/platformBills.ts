// The monthly platform bill. Closing one is a transaction with no Stripe call; sending it can stop at any call and start again.
import { type Infer, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  internalAction,
  internalMutation,
  internalQuery,
  type ActionCtx,
  type QueryCtx,
} from './_generated/server';
import { canBeBilled, connectedAccountOf } from './lib/connectedAccounts';
import { closeFeeGroup, storeInvoiceItem } from './lib/feeAssessmentWrites';
import { feeGroupParent } from './lib/feeGroupParent';
import { feeReasonText } from './lib/feeReasonText';
import {
  isInvoiceOfBill,
  MAX_BILL_GROUPS,
  MIN_BILL_CENTS,
  periodBefore,
  platformBillOfPeriod,
  stripeInvoiceValidator,
  type StripeInvoice,
} from './lib/platformBills';
import { applyInvoice, insertDraftBill, storeInvoiceId } from './lib/platformBillWrites';
import { billsPlatformFees } from './lib/stripeConfig';
import { gatewayFailureReason, stripeGateway } from './stripe/gateway';

export const BILL_PAGE_SIZE = 100;

const cursorArg = { cursor: v.optional(v.union(v.string(), v.null())) };
const billArgs = { platformBillId: v.id('platformBills') };

/** Every page gets the period of the first one, so a run that passes midnight closes one month. */
export const closeBills = internalMutation({
  args: { ...cursorArg, period: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { cursor = null, period = periodBefore(Date.now()) }) => {
    if (!billsPlatformFees()) return null;
    const { page, isDone, continueCursor } = await ctx.db
      .query('connectedAccounts')
      .paginate({ cursor, numItems: BILL_PAGE_SIZE });
    for (const account of page) {
      if (!canBeBilled(account)) continue;
      await ctx.scheduler.runAfter(0, internal.platformBills.closeBill, {
        organizationId: account.organizationId,
        period,
      });
    }
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.platformBills.closeBills, {
        cursor: continueCursor,
        period,
      });
    }
    return null;
  },
});

/** The groups past the limit stay `pending` for the next month's bill. */
export const closeBill = internalMutation({
  args: { organizationId: v.id('organizations'), period: v.string() },
  returns: v.null(),
  handler: async (ctx, { organizationId, period }) => {
    if (!billsPlatformFees()) return null;
    const account = await connectedAccountOf(ctx, organizationId);
    if (!canBeBilled(account)) return null;
    if ((await platformBillOfPeriod(ctx, organizationId, period)) !== null) return null;
    const groups = await ctx.db
      .query('billedFeeGroups')
      .withIndex('by_organizationId_and_status', (q) =>
        q.eq('organizationId', organizationId).eq('status', 'pending'),
      )
      .take(MAX_BILL_GROUPS);
    const amountCents = groups.reduce((sum, group) => sum + group.amountCents, 0);
    if (amountCents < MIN_BILL_CENTS) return null;
    const { stripeAccountId } = account;
    const platformBillId = await insertDraftBill(ctx, {
      organizationId,
      period,
      stripeAccountId,
      amountCents,
    });
    for (const group of groups) {
      const itemDescription = await itemDescriptionOf(ctx, group);
      await closeFeeGroup(ctx, group, { platformBillId, itemDescription });
    }
    await ctx.scheduler.runAfter(0, internal.platformBills.sendBill, { platformBillId });
    return null;
  },
});

/** A name that is gone is left out, so one group never holds up the organization's bill. */
async function itemDescriptionOf(
  ctx: Pick<QueryCtx, 'db'>,
  group: Doc<'billedFeeGroups'>,
): Promise<string> {
  const parent = await feeGroupParent(ctx, group);
  const names =
    parent.kind === 'tournament'
      ? [parent.program?.name]
      : [parent.league?.name, parent.season?.name];
  const reason = feeReasonText({ ...group, parent: parent.kind });
  return [...names, reason].filter((part) => part !== undefined).join(' · ');
}

const unsentBillValidator = v.object({
  stripeAccountId: v.string(),
  amountCents: v.number(),
  stripeInvoiceId: v.union(v.null(), v.string()),
  groupsWithoutItem: v.array(
    v.object({
      billedFeeGroupId: v.id('billedFeeGroups'),
      description: v.string(),
      amountCents: v.number(),
    }),
  ),
});

type UnsentBill = Infer<typeof unsentBillValidator>;

/** `null` once Stripe has finalized the bill's invoice. */
export const unsentBill = internalQuery({
  args: billArgs,
  returns: v.union(v.null(), unsentBillValidator),
  handler: async (ctx, { platformBillId }): Promise<UnsentBill | null> => {
    if (!billsPlatformFees()) return null;
    const bill = await ctx.db.get('platformBills', platformBillId);
    if (bill?.status !== 'draft') return null;
    const groups = await ctx.db
      .query('billedFeeGroups')
      .withIndex('by_platformBillId', (q) => q.eq('platformBillId', platformBillId))
      .collect();
    return {
      stripeAccountId: bill.stripeAccountId,
      amountCents: bill.amountCents,
      stripeInvoiceId: bill.stripeInvoiceId ?? null,
      groupsWithoutItem: groups
        .filter(({ stripeInvoiceItemId }) => stripeInvoiceItemId === undefined)
        .map(({ _id, itemDescription = '', amountCents }) => ({
          billedFeeGroupId: _id,
          description: itemDescription,
          amountCents,
        })),
    };
  },
});

export const storeInvoice = internalMutation({
  args: { ...billArgs, stripeInvoiceId: v.string() },
  returns: v.string(),
  handler: (ctx, { platformBillId, stripeInvoiceId }) =>
    storeInvoiceId(ctx, platformBillId, stripeInvoiceId),
});

export const storeItem = internalMutation({
  args: { billedFeeGroupId: v.id('billedFeeGroups'), stripeInvoiceItemId: v.string() },
  returns: v.null(),
  handler: async (ctx, { billedFeeGroupId, stripeInvoiceItemId }) => {
    await storeInvoiceItem(ctx, billedFeeGroupId, stripeInvoiceItemId);
    return null;
  },
});

export const storeFinalized = internalMutation({
  args: { ...billArgs, invoice: stripeInvoiceValidator },
  returns: v.boolean(),
  handler: async (ctx, { platformBillId, invoice }) =>
    (await applyInvoice(ctx, platformBillId, invoice)) === 'applied',
});

/**
 * Every id is stored before the next call, and every key and parameter comes from what the close
 * stored, so a run that stopped anywhere, or that overlaps another, asks Stripe for the same objects.
 */
export const sendBill = internalAction({
  args: billArgs,
  returns: v.null(),
  handler: async (ctx, { platformBillId }): Promise<null> => {
    try {
      const mismatched = await sendInvoice(ctx, platformBillId);
      if (mismatched !== null) {
        console.error(
          `Platform bill ${platformBillId} does not match Stripe invoice ${mismatched}, which was not finalized or applied`,
        );
      }
    } catch (error) {
      console.error(`Platform bill ${platformBillId} was not sent: ${gatewayFailureReason(error)}`);
    }
    return null;
  },
});

/** Answers the invoice's id when it is not the bill's own: another account, currency, or total. */
async function sendInvoice(
  ctx: ActionCtx,
  platformBillId: Id<'platformBills'>,
): Promise<string | null> {
  const bill: UnsentBill | null = await ctx.runQuery(internal.platformBills.unsentBill, {
    platformBillId,
  });
  if (bill === null) return null;
  const gateway = stripeGateway(ctx);
  const { stripeAccountId } = bill;

  let stripeInvoiceId = bill.stripeInvoiceId;
  if (stripeInvoiceId === null) {
    const created = await gateway.invoices.create(
      { platformBillId, stripeAccountId },
      { idempotencyKey: `invoice:${platformBillId}` },
    );
    const stored: string = await ctx.runMutation(internal.platformBills.storeInvoice, {
      platformBillId,
      stripeInvoiceId: created.id,
    });
    stripeInvoiceId = stored;
  }
  for (const group of bill.groupsWithoutItem) {
    const item = await gateway.invoiceItems.create(
      { ...group, stripeInvoiceId, stripeAccountId },
      { idempotencyKey: `invoice-item:${group.billedFeeGroupId}` },
    );
    await ctx.runMutation(internal.platformBills.storeItem, {
      billedFeeGroupId: group.billedFeeGroupId,
      stripeInvoiceItemId: item.id,
    });
  }

  let invoice: StripeInvoice = await gateway.invoices.retrieve(stripeInvoiceId);
  if (!isInvoiceOfBill(bill, invoice)) return stripeInvoiceId;
  if (invoice.status === 'draft') {
    invoice = await gateway.invoices.finalize(stripeInvoiceId, {
      idempotencyKey: `invoice-finalize:${platformBillId}`,
    });
  }
  const applied: boolean = await ctx.runMutation(internal.platformBills.storeFinalized, {
    platformBillId,
    invoice,
  });
  return applied ? null : stripeInvoiceId;
}

/** Starts again each bill that a failed call left as a draft. */
export const sendDraftBills = internalMutation({
  args: cursorArg,
  returns: v.null(),
  handler: async (ctx, { cursor = null }) => {
    if (!billsPlatformFees()) return null;
    const { page, isDone, continueCursor } = await ctx.db
      .query('platformBills')
      .withIndex('by_status', (q) => q.eq('status', 'draft'))
      .paginate({ cursor, numItems: BILL_PAGE_SIZE });
    for (const { _id } of page) {
      await ctx.scheduler.runAfter(0, internal.platformBills.sendBill, { platformBillId: _id });
    }
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.platformBills.sendDraftBills, {
        cursor: continueCursor,
      });
    }
    return null;
  },
});
