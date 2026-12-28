import { type Infer, v } from 'convex/values';
import { stripeInvoiceStatusValidator } from './platformBills';

export const stripeOperationValidator = v.union(
  v.literal('accounts.create'),
  v.literal('accountLinks.create'),
  v.literal('accounts.retrieve'),
  v.literal('checkout.sessions.create'),
  v.literal('checkout.sessions.retrieve'),
  v.literal('checkout.sessions.expire'),
  v.literal('invoices.create'),
  v.literal('invoices.retrieve'),
  v.literal('invoices.finalize'),
  v.literal('invoiceItems.create'),
);

export type StripeOperation = Infer<typeof stripeOperationValidator>;

export const stripeCallFields = {
  operation: stripeOperationValidator,
  account: v.optional(v.string()),
  idempotencyKey: v.optional(v.string()),
  amount: v.optional(v.number()),
  fee: v.optional(v.number()),
};

export const stripeCallValidator = v.object(stripeCallFields);

export type StripeCall = Infer<typeof stripeCallValidator>;

export const checkoutSessionStatusValidator = v.union(
  v.literal('open'),
  v.literal('complete'),
  v.literal('expired'),
);

export const checkoutPaymentStatusValidator = v.union(v.literal('paid'), v.literal('unpaid'));

/** What the fake gateway answers for a session it created, once a test has set it. */
export const testCheckoutSessionFields = {
  sessionId: v.string(),
  status: checkoutSessionStatusValidator,
  paymentStatus: checkoutPaymentStatusValidator,
  /** Absent for a session with no PaymentIntent. */
  paymentIntentStatus: v.optional(v.string()),
};

/** What a create was sent with its key, and when: Stripe replays a key for a day and refuses it with other parameters. */
const testKeyFields = {
  idempotencyKey: v.string(),
  params: v.string(),
  createdAt: v.number(),
};

/** An invoice the fake gateway created, which totals its own items. */
export const testInvoiceFields = {
  ...testKeyFields,
  invoiceId: v.string(),
  account: v.string(),
  status: stripeInvoiceStatusValidator,
  /** What a retrieve says about a processing payment, `false` until a test sets it. `null` leaves it out. */
  paymentProcessing: v.optional(v.union(v.null(), v.boolean())),
  finalizeKey: v.optional(v.string()),
  items: v.array(
    v.object({
      ...testKeyFields,
      itemId: v.string(),
      description: v.string(),
      amountCents: v.number(),
    }),
  ),
};
