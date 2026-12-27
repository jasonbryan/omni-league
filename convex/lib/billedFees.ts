import { type Infer, v } from 'convex/values';

export const NEXT_BILL_GROUP_LIMIT = 200;

const reasonValidator = v.union(
  v.literal('free_season'),
  v.literal('team_only_late_addition'),
  v.literal('shortfall'),
  v.literal('offline'),
);

export type BilledFeeReason = Infer<typeof reasonValidator>;

/** Waiting for the next platform bill. */
const statusValidator = v.literal('pending');

export const billedFeeFields = {
  organizationId: v.id('organizations'),
  seasonId: v.id('seasons'),
  reason: reasonValidator,
  /** The entry the fee was billed for, except for a `shortfall` and an `offline` fee. It may be gone: the fee is still owed. */
  rosterEntryId: v.optional(v.id('rosterEntries')),
  /** The payment of a `shortfall`. */
  paymentId: v.optional(v.id('payments')),
  /** The mark of an `offline` fee. */
  offlinePaymentId: v.optional(v.id('offlinePayments')),
  amountCents: v.number(),
  /** What the amount was calculated from. */
  base: v.number(),
  bps: v.number(),
  floorCents: v.number(),
  count: v.number(),
  groupId: v.id('billedFeeGroups'),
  status: statusValidator,
  billedAt: v.number(),
};

export const billedFeeGroupFields = {
  organizationId: v.id('organizations'),
  seasonId: v.id('seasons'),
  reason: reasonValidator,
  /** The fees in the group, and their sum. */
  count: v.number(),
  amountCents: v.number(),
  status: statusValidator,
  updatedAt: v.number(),
};

export const nextBillValidator = v.object({
  groups: v.array(
    v.object({
      leagueName: v.string(),
      seasonName: v.string(),
      reason: reasonValidator,
      count: v.number(),
      amountCents: v.number(),
    }),
  ),
  /** The sum of `groups`, so not the whole bill when there are `more`. */
  totalCents: v.number(),
  more: v.boolean(),
});

export type NextBill = Infer<typeof nextBillValidator>;
