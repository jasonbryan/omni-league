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
  rosterEntryId: v.optional(v.id('rosterEntries')),
  ...registrationIdFields,
  paymentId: v.optional(v.id('payments')),
  offlinePaymentId: v.optional(v.id('offlinePayments')),
  amountCents: v.number(),
  base: v.number(),
  bps: v.number(),
  floorCents: v.number(),
  count: v.number(),
  groupId: v.id('billedFeeGroups'),
  billedAt: v.number(),
};

export const billedFeeGroupFields = {
  organizationId: v.id('organizations'),
  ...feeParentIdFields,
  reason: reasonValidator,
  count: v.number(),
  amountCents: v.number(),
  status: v.union(v.literal('pending'), v.literal('invoiced')),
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
      tournamentName: v.optional(v.string()),
      programName: v.optional(v.string()),
      reason: reasonValidator,
      count: v.number(),
      amountCents: v.number(),
    }),
  ),
  totalCents: v.number(),
  more: v.boolean(),
  firstBillLimit: v.optional(firstBillLimitValidator),
});

export type NextBill = Infer<typeof nextBillValidator>;
