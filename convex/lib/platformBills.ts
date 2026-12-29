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
const BILL_TERM_MS = BILL_DAYS_UNTIL_DUE * 24 * 60 * 60 * 1000;

export const stripeInvoiceStatusValidator = v.union(
  v.literal('draft'),
  v.literal('open'),
  v.literal('paid'),
  v.literal('void'),
  v.literal('uncollectible'),
);

export type StripeInvoiceStatus = Infer<typeof stripeInvoiceStatusValidator>;

/** Stripe has no `past_due`: its invoice stays `open` after the due date. */
const statusValidator = v.union(...stripeInvoiceStatusValidator.members, v.literal('past_due'));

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
  /** When the bill became `open`. Stripe counts the due date from the draft, which can be much older. */
  openedAt: v.optional(v.number()),
  /** Set on the bill closed because the organization disconnected the account, beside the month's own bill. */
  closedOnDisconnect: v.optional(v.literal(true)),
  /** When the owner let the organization go on without paying its uncollectible bill. */
  restrictionClearedAt: v.optional(v.number()),
};

/** What Stripe says about an invoice, from an answer or from an event. */
export const stripeInvoiceValidator = v.object({
  id: v.string(),
  /** `null` for a status the system does not know. */
  status: v.union(v.null(), stripeInvoiceStatusValidator),
  /** The account the invoice bills. */
  stripeAccountId: v.union(v.null(), v.string()),
  currency: v.string(),
  total: v.number(),
  hostedInvoiceUrl: v.union(v.null(), v.string()),
  dueAt: v.union(v.null(), v.number()),
  /** Whether a bank payment is on its way, which can take days. Absent when Stripe's answer does not say. */
  paymentProcessing: v.optional(v.boolean()),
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

/** Whether an open bill is past due, by Stripe's answer. It never is while a payment may be on its way. */
export function isPastDue(
  { dueAt, openedAt = 0 }: Pick<Doc<'platformBills'>, 'dueAt' | 'openedAt'>,
  { status, paymentProcessing }: StripeInvoice,
  now: number,
): boolean {
  return (
    status === 'open' &&
    paymentProcessing === false &&
    dueHasPassed({ dueAt }, now) &&
    now - openedAt >= BILL_TERM_MS
  );
}

export function dueHasPassed({ dueAt }: Pick<Doc<'platformBills'>, 'dueAt'>, now: number): boolean {
  return dueAt !== undefined && dueAt < now;
}

export const platformBillViewValidator = v.object({
  /** Two bills can have one period. Optional, because a page can be newer than the backend. */
  platformBillId: v.optional(v.id('platformBills')),
  period: v.string(),
  amountCents: v.number(),
  /** A past-due bill is `open` with `pastDue`, because an earlier release of the page has no words for another status. */
  status: stripeInvoiceStatusValidator,
  pastDue: v.optional(v.literal(true)),
  /** Both are `null` unless the bill is `open`. */
  dueAt: v.union(v.null(), v.number()),
  hostedInvoiceUrl: v.union(v.null(), v.string()),
  closedOnDisconnect: v.optional(v.literal(true)),
});

export type PlatformBillView = Infer<typeof platformBillViewValidator>;

/** The invoice link only for someone who may pay the bill. */
export function platformBillView(bill: Doc<'platformBills'>, mayPay: boolean): PlatformBillView {
  const { _id: platformBillId, period, amountCents, closedOnDisconnect } = bill;
  const [status, pastDue] =
    bill.status === 'past_due' ? (['open', true] as const) : ([bill.status] as const);
  const isOpen = status === 'open';
  return {
    platformBillId,
    period,
    amountCents,
    status,
    ...(pastDue && { pastDue }),
    dueAt: isOpen ? (bill.dueAt ?? null) : null,
    hostedInvoiceUrl: isOpen && mayPay ? (bill.hostedInvoiceUrl ?? null) : null,
    ...(closedOnDisconnect && { closedOnDisconnect }),
  };
}

/** The UTC month `now` is in, as `YYYY-MM`. */
export function periodOf(now: number): string {
  return new Date(now).toISOString().slice(0, 'YYYY-MM'.length);
}

export function periodBefore(now: number): string {
  const date = new Date(now);
  return periodOf(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
}

/** When the monthly run closes the bills, in UTC. */
export const BILL_RUN = { day: 1, hourUTC: 6, minuteUTC: 7 } as const;

/** The first monthly run after `now`. */
export function nextBillRunAt(now: number): number {
  const date = new Date(now);
  const runOf = (monthsAhead: number) =>
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth() + monthsAhead,
      BILL_RUN.day,
      BILL_RUN.hourUTC,
      BILL_RUN.minuteUTC,
    );
  return runOf(0) > now ? runOf(0) : runOf(1);
}

/** The month's own bill, never one closed at a disconnect. */
export async function platformBillOfPeriod(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  period: string,
): Promise<Doc<'platformBills'> | null> {
  const bills = await ctx.db
    .query('platformBills')
    .withIndex('by_organizationId_and_period', (q) =>
      q.eq('organizationId', organizationId).eq('period', period),
    )
    .collect();
  return bills.find(({ closedOnDisconnect }) => closedOnDisconnect === undefined) ?? null;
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
