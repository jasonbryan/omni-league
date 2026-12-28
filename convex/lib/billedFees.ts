import { type Infer, v } from 'convex/values';
import { firstBillLimitValidator } from './billedFeeLimit';
import { feeParentIdFields } from './parent';
import { registrationIdFields } from './registrationRef';

export const NEXT_BILL_GROUP_LIMIT = 200;

const reasonValidator = v.union(
  v.literal('free_season'),
  v.literal('team_only_late_addition'),
  v.literal('shortfall'),
  v.literal('offline'),
);

export type BilledFeeReason = Infer<typeof reasonValidator>;

export const billedFeeFields = {
  organizationId: v.id('organizations'),
  ...feeParentIdFields,
  reason: reasonValidator,
  /** The entry the fee was billed for, where a team plays, except for a `shortfall` and an `offline` fee. It may be gone: the fee is still owed. */
  rosterEntryId: v.optional(v.id('rosterEntries')),
  /** The registration the fee was billed for, in a camp or a training program. It may be gone too. */
  ...registrationIdFields,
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
  /** Whether the fee is on a platform bill is in its group. */
  groupId: v.id('billedFeeGroups'),
  billedAt: v.number(),
};

export const billedFeeGroupFields = {
  organizationId: v.id('organizations'),
  ...feeParentIdFields,
  reason: reasonValidator,
  /** The fees in the group, and their sum. */
  count: v.number(),
  amountCents: v.number(),
  /** `pending` waits for the next platform bill. An `invoiced` group is on one for good, and that bill's status says whether it was paid. */
  status: v.union(v.literal('pending'), v.literal('invoiced')),
  /** Set with `invoiced`. The description is fixed then, so a retry sends Stripe the same item. */
  platformBillId: v.optional(v.id('platformBills')),
  itemDescription: v.optional(v.string()),
  stripeInvoiceItemId: v.optional(v.string()),
  updatedAt: v.number(),
};

export const nextBillValidator = v.object({
  groups: v.array(
    v.object({
      leagueName: v.string(),
      seasonName: v.string(),
      /** Set for a tournament, whose `leagueName` and `seasonName` hold the organization's name and the tournament's, as the previous frontend reads them. */
      tournamentName: v.optional(v.string()),
      /** The same for a camp or a training program. */
      programName: v.optional(v.string()),
      reason: reasonValidator,
      count: v.number(),
      amountCents: v.number(),
    }),
  ),
  /** The sum of `groups`, so not the whole bill when there are `more`. */
  totalCents: v.number(),
  more: v.boolean(),
  /** Absent once a platform bill is paid. */
  firstBillLimit: v.optional(firstBillLimitValidator),
});

export type NextBill = Infer<typeof nextBillValidator>;
