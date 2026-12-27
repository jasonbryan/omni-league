import { type Infer, v } from 'convex/values';

export const stripeEndpointValidator = v.union(v.literal('platform'), v.literal('connect'));

export type StripeEndpoint = Infer<typeof stripeEndpointValidator>;

const STORED_OUTCOMES = [
  v.literal('applied'),
  v.literal('ignored_type'),
  v.literal('ignored_livemode'),
  v.literal('ignored_unknown_account'),
  v.literal('ignored_unknown_payment'),
  v.literal('ignored_unknown_bill'),
  v.literal('rejected_mismatch'),
  v.literal('owner_review'),
] as const;

export const stripeEventOutcomeValidator = v.union(...STORED_OUTCOMES);

export type StripeEventOutcome = Infer<typeof stripeEventOutcomeValidator>;

export const stripeDeliveryResultValidator = v.union(...STORED_OUTCOMES, v.literal('duplicate'));

export type StripeDeliveryResult = Infer<typeof stripeDeliveryResultValidator>;

export const stripeEventFields = {
  eventId: v.string(),
  endpoint: stripeEndpointValidator,
  type: v.string(),
  account: v.optional(v.string()),
  livemode: v.boolean(),
  outcome: stripeEventOutcomeValidator,
  receivedAt: v.number(),
};
