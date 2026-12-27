import { type Infer, v } from 'convex/values';

export const stripeOperationValidator = v.union(
  v.literal('accounts.create'),
  v.literal('accountLinks.create'),
  v.literal('accounts.retrieve'),
  v.literal('checkout.sessions.create'),
  v.literal('checkout.sessions.retrieve'),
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
