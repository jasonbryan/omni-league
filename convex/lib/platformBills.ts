import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { STRIPE_MINIMUM_CHARGE_CENTS } from '../payments/fee';
import { PAYMENT_CURRENCY } from './payments';

type Ctx = Pick<QueryCtx, 'db'>;

/** Stripe refuses an invoice with more items. */
export const MAX_BILL_GROUPS = 250;
export const MIN_BILL_CENTS = STRIPE_MINIMUM_CHARGE_CENTS;
export const PLATFORM_BILL_LIMIT = 24;
export const BILL_DAYS_UNTIL_DUE = 14;

const statusValidator = v.union(
  v.literal('draft'),
  v.literal('open'),
  v.literal('paid'),
  v.literal('void'),
  v.literal('uncollectible'),
);

export type PlatformBillStatus = Infer<typeof statusValidator>;

export const platformBillFields = {
  organizationId: v.id('organizations'),
  /** The UTC month the bill closes, as `YYYY-MM`. */
  period: v.string(),
  /** The account the bill was closed for, which Stripe sends the invoice to. */
  stripeAccountId: v.string(),
  /** The sum of the bill's groups. */
  amountCents: v.number(),
  status: statusValidator,
  stripeInvoiceId: v.optional(v.string()),
  hostedInvoiceUrl: v.optional(v.string()),
  dueAt: v.optional(v.number()),
};

/** What Stripe says about an invoice, from an answer or from an event. */
export const stripeInvoiceValidator = v.object({
  id: v.string(),
  /** `null` for a status the system does not know. */
  status: v.union(v.null(), statusValidator),
  /** The account the invoice bills. */
  stripeAccountId: v.union(v.null(), v.string()),
  currency: v.string(),
  total: v.number(),
  hostedInvoiceUrl: v.union(v.null(), v.string()),
  dueAt: v.union(v.null(), v.number()),
});

export type StripeInvoice = Infer<typeof stripeInvoiceValidator>;

export function isInvoiceOfBill(
  bill: Pick<Doc<'platformBills'>, 'stripeAccountId' | 'amountCents'>,
  invoice: StripeInvoice,
): boolean {
  return (
    invoice.stripeAccountId === bill.stripeAccountId &&
    invoice.currency === PAYMENT_CURRENCY &&
    invoice.total === bill.amountCents
  );
}

export const platformBillViewValidator = v.object({
  period: v.string(),
  amountCents: v.number(),
  status: statusValidator,
  /** Both are `null` unless the bill is `open`. */
  dueAt: v.union(v.null(), v.number()),
  hostedInvoiceUrl: v.union(v.null(), v.string()),
});

export type PlatformBillView = Infer<typeof platformBillViewValidator>;

export function platformBillView(bill: Doc<'platformBills'>): PlatformBillView {
  const { period, amountCents, status } = bill;
  const isOpen = status === 'open';
  return {
    period,
    amountCents,
    status,
    dueAt: isOpen ? (bill.dueAt ?? null) : null,
    hostedInvoiceUrl: isOpen ? (bill.hostedInvoiceUrl ?? null) : null,
  };
}

/** The UTC month before the one `now` is in, as `YYYY-MM`. */
export function periodBefore(now: number): string {
  const date = new Date(now);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1))
    .toISOString()
    .slice(0, 'YYYY-MM'.length);
}

export function platformBillOfPeriod(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  period: string,
): Promise<Doc<'platformBills'> | null> {
  return ctx.db
    .query('platformBills')
    .withIndex('by_organizationId_and_period', (q) =>
      q.eq('organizationId', organizationId).eq('period', period),
    )
    .unique();
}

export function platformBillOfInvoice(
  ctx: Ctx,
  stripeInvoiceId: string,
): Promise<Doc<'platformBills'> | null> {
  return ctx.db
    .query('platformBills')
    .withIndex('by_stripeInvoiceId', (q) => q.eq('stripeInvoiceId', stripeInvoiceId))
    .unique();
}
