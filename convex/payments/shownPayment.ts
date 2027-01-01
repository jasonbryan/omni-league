import { type ObjectType, v } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { isUnconfirmed } from '../lib/connectedAccounts';
import type { PaymentStatus } from '../lib/payments';
import type { ParentPrice } from '../lib/priced';
import { shownChargeFields, type ShownCharge } from '../lib/shownCharge';
import type { PricePaid } from '../lib/teamConfirmation';

export const paidOfflineField = { paidOffline: v.optional(v.literal(true)) };

export const adjustmentsField = { adjustments: v.optional(v.array(v.string())) };

export const unconfirmedField = { unconfirmed: v.optional(v.literal(true)) };

export const shownPaymentFields = {
  ...paidOfflineField,
  ...unconfirmedField,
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

export type NewestPayment = (status: PaymentStatus) => Promise<Doc<'payments'> | null>;

export async function shownPayment(
  ctx: Pick<QueryCtx, 'db'>,
  pricePaid: PricePaid | null,
  { priceCents }: Pick<ParentPrice, 'priceCents'>,
  newest: NewestPayment,
  chargeNow: () => ShownCharge | Promise<ShownCharge>,
): Promise<ShownPayment> {
  if (pricePaid === 'offline') {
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
    const unconfirmed = await isUnconfirmed(ctx, pending);
    return { state, ...(unconfirmed && { unconfirmed }), ...storedCharge(pending) };
  }
  const failedLast =
    failed !== null && (expired === null || failed._creationTime > expired._creationTime);
  return {
    state: failedLast && pending === null ? 'failed' : 'due',
    paymentId: null,
    ...(await chargeNow()),
  };
}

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
