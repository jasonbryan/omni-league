import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { STRIPE_MINIMUM_CHARGE_CENTS } from '../payments/fee';
import { PAYMENT_CURRENCY } from './payments';

type Ctx = Pick<QueryCtx, 'db'>;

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

const statusValidator = v.union(...stripeInvoiceStatusValidator.members, v.literal('past_due'));

export type PlatformBillStatus = Infer<typeof statusValidator>;

export const platformBillFields = {
  organizationId: v.id('organizations'),
  period: v.string(),
  stripeAccountId: v.string(),
  amountCents: v.number(),
  status: statusValidator,
  stripeInvoiceId: v.optional(v.string()),
  hostedInvoiceUrl: v.optional(v.string()),
  dueAt: v.optional(v.number()),
  openedAt: v.optional(v.number()),
  closedOnDisconnect: v.optional(v.literal(true)),
  restrictionClearedAt: v.optional(v.number()),
};

export const stripeInvoiceValidator = v.object({
  id: v.string(),
  status: v.union(v.null(), stripeInvoiceStatusValidator),
  stripeAccountId: v.union(v.null(), v.string()),
  currency: v.string(),
  total: v.number(),
  hostedInvoiceUrl: v.union(v.null(), v.string()),
  dueAt: v.union(v.null(), v.number()),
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
  platformBillId: v.optional(v.id('platformBills')),
  period: v.string(),
  amountCents: v.number(),
  status: stripeInvoiceStatusValidator,
  pastDue: v.optional(v.literal(true)),
  dueAt: v.union(v.null(), v.number()),
  hostedInvoiceUrl: v.union(v.null(), v.string()),
  closedOnDisconnect: v.optional(v.literal(true)),
});

export type PlatformBillView = Infer<typeof platformBillViewValidator>;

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

export function periodOf(now: number): string {
  return new Date(now).toISOString().slice(0, 'YYYY-MM'.length);
}

export function periodBefore(now: number): string {
  const date = new Date(now);
  return periodOf(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
}

export const BILL_RUN = { day: 1, hourUTC: 6, minuteUTC: 7 } as const;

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
