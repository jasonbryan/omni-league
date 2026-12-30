// Imports only `convex/values`, so the app can import it.
import { type Infer, v } from 'convex/values';

/** Only for someone who may open the Payments page, beside a `billed_fee_cap` refusal: the most the organization may owe, and what lifts the limit. */
export const feeLimitValidator = v.object({
  capCents: v.number(),
  /** Absent where nothing the organization can do now lifts it. */
  lift: v.optional(
    v.union(
      v.object({ by: v.literal('pay_bill') }),
      v.object({ by: v.literal('set_up_stripe') }),
      v.object({ by: v.literal('next_bill'), sentAt: v.number() }),
    ),
  ),
});

export type FeeLimit = Infer<typeof feeLimitValidator>;

/** Where the organization stands before its first paid bill. */
export const firstBillLimitValidator = v.object({
  capCents: v.number(),
  owedCents: v.number(),
  /** Set when more is owed than `owedCents` holds. */
  more: v.optional(v.literal(true)),
});

export type FirstBillLimit = Infer<typeof firstBillLimitValidator>;
