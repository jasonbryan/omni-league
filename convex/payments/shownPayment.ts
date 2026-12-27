import { type ObjectType, v } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { PaymentStatus } from '../lib/payments';
import type { ParentPrice } from '../lib/priced';
import { shownChargeFields, type ShownCharge } from '../lib/shownCharge';
import type { PricePaid } from '../lib/teamConfirmation';

/** Beside `paid`, for a price an organizer marked paid offline, so a page from before the mark still shows it paid. */
export const paidOfflineField = { paidOffline: v.optional(v.literal(true)) };

/** Refunds and disputes in words, each a line of its own, so a page from before a new word still shows it. */
export const adjustmentsField = { adjustments: v.optional(v.array(v.string())) };

export const shownPaymentFields = {
  ...paidOfflineField,
  paymentId: v.union(v.null(), v.id('payments')),
  ...shownChargeFields,
  ...adjustmentsField,
};

export const paymentStateValidator = v.union(
  v.literal('due'),
  v.literal('pending'),
  v.literal('processing'),
  v.literal('paid'),
  v.literal('failed'),
);

export type ShownPayment = ObjectType<
  { state: typeof paymentStateValidator } & typeof shownPaymentFields
>;

/** The newest payment of one price in a status. */
export type NewestPayment = (status: PaymentStatus) => Promise<Doc<'payments'> | null>;

/** What the payer of one price sees of it. */
export async function shownPayment(
  pricePaid: PricePaid | null,
  { priceCents }: Pick<ParentPrice, 'priceCents'>,
  newest: NewestPayment,
  chargeNow: () => ShownCharge | Promise<ShownCharge>,
): Promise<ShownPayment> {
  if (pricePaid === 'offline') {
    // The organizer took the price itself, so no fee is shown even where a Checkout shows one.
    const charge = { paymentId: null, priceCents, amountCents: priceCents };
    return { state: 'paid', paidOffline: true, ...charge };
  }
  const [paid, pending, failed, expired] = await Promise.all([
    newest('paid'),
    newest('pending'),
    newest('failed'),
    newest('expired'),
  ]);
  if (paid !== null) return { state: 'paid', ...storedCharge(paid) };
  if (pending !== null && isFixed(pending)) {
    const state = pending.checkoutCompletedAt === undefined ? 'pending' : 'processing';
    return { state, ...storedCharge(pending) };
  }
  const failedLast =
    failed !== null && (expired === null || failed._creationTime > expired._creationTime);
  return {
    state: failedLast && pending === null ? 'failed' : 'due',
    paymentId: null,
    ...(await chargeNow()),
  };
}

/** Its Checkout can no longer change, so the payer pays what was stored, whoever joins since. */
function isFixed(pending: Doc<'payments'>): boolean {
  return pending.checkoutSessionId !== undefined;
}

function storedCharge(payment: Doc<'payments'>): ShownCharge & Pick<ShownPayment, 'paymentId'> {
  return {
    paymentId: payment._id,
    priceCents: payment.base,
    amountCents: payment.amount,
    ...(payment.shownToPayer && payment.owed > 0 && { platformFeeCents: payment.owed }),
  };
}
