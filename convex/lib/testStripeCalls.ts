import { type Infer, v } from 'convex/values';

export const stripeOperationValidator = v.union(
  v.literal('accounts.create'),
  v.literal('accountLinks.create'),
  v.literal('accounts.retrieve'),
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
