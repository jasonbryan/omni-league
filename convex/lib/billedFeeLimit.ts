import { type Infer, v } from 'convex/values';

export const feeLimitValidator = v.object({
  capCents: v.number(),
  lift: v.optional(
    v.union(
      v.object({ by: v.literal('pay_bill') }),
      v.object({ by: v.literal('set_up_stripe') }),
      v.object({ by: v.literal('next_bill'), sentAt: v.number() }),
    ),
  ),
});

export type FeeLimit = Infer<typeof feeLimitValidator>;

export const firstBillLimitValidator = v.object({
  capCents: v.number(),
  owedCents: v.number(),
  more: v.optional(v.literal(true)),
});

export type FirstBillLimit = Infer<typeof firstBillLimitValidator>;
