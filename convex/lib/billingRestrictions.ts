import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { feeLimitOf, passesBilledFeeCap } from './billedFeeCap';
import { awaitsReconnect, connectedAccountOf } from './connectedAccounts';
import { freeRegistrationFeeCents, newBilledFeeCents } from './feeAssessmentWrites';
import type { ParentDoc } from './parent';
import {
  billingRefused,
  billingRefusedOverLimit,
  isPaymentRefusal,
  type BillingRefusal,
} from './paymentRefusal';
import { mayInOrganization } from './permissions';

type Ctx = Pick<QueryCtx, 'db'>;

const OVERDUE_STATUSES = ['past_due', 'uncollectible'] as const;

/** Every bill the organization still owes after its due date, oldest first, but the ones the owner has cleared. */
export async function overdueBillsOf(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<Doc<'platformBills'>[]> {
  const groups = await Promise.all(
    OVERDUE_STATUSES.map((status) =>
      ctx.db
        .query('platformBills')
        .withIndex('by_organizationId_and_status', (q) =>
          q.eq('organizationId', organizationId).eq('status', status),
        )
        .collect(),
    ),
  );
  return groups
    .flat()
    .filter(({ restrictionClearedAt }) => restrictionClearedAt === undefined)
    .sort((a, b) => a.period.localeCompare(b.period) || a._creationTime - b._creationTime);
}

export async function hasOverdueBill(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<boolean> {
  return (await overdueBillsOf(ctx, organizationId)).length > 0;
}

/** What refuses every new fee, whatever its amount. An overdue bill comes first, because connecting Stripe again does not end it. */
async function billingPause(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<Exclude<BillingRefusal, 'billed_fee_cap'> | null> {
  if (await hasOverdueBill(ctx, organizationId)) return 'platform_bill_past_due';
  const account = await connectedAccountOf(ctx, organizationId);
  return awaitsReconnect(account) ? 'stripe_disconnected' : null;
}

/** For what adds no fee itself. */
export async function assertBillingNotPaused(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<void> {
  const pause = await billingPause(ctx, organizationId);
  if (pause !== null) throw billingRefused(pause);
}

/** For an offline mark, which asks first whether the account can be billed. Read from the bills each time, so a bill that is paid, voided, or cleared refuses nothing from then on. An overdue bill comes first, because paying it ends both. */
export async function billingRefusal(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  newFeeCents: number,
): Promise<Exclude<BillingRefusal, 'stripe_disconnected'> | null> {
  if (await hasOverdueBill(ctx, organizationId)) return 'platform_bill_past_due';
  return (await passesBilledFeeCap(ctx, organizationId, newFeeCents)) ? 'billed_fee_cap' : null;
}

/** An action that bills nothing is never refused. */
async function assertFeeBillable(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  newFeeCents: number,
): Promise<void> {
  if (newFeeCents === 0) return;
  await assertBillingNotPaused(ctx, organizationId);
  if (await passesBilledFeeCap(ctx, organizationId, newFeeCents)) {
    throw billingRefused('billed_fee_cap');
  }
}

/** Refuses new entries whose fee would go on the organization's bill, and only those. `team` is `null` for a team not written yet. */
export async function assertNewEntriesBillable(
  ctx: Ctx,
  parent: ParentDoc,
  team: Doc<'teams'> | null,
  newEntryCount: number,
): Promise<void> {
  const newFeeCents = await newBilledFeeCents(ctx, parent, team, newEntryCount);
  await assertFeeBillable(ctx, parent.organizationId, newFeeCents);
}

/** The same for a registration that no payment carries the fee of. */
export async function assertFreeRegistrationBillable(
  ctx: Ctx,
  program: Doc<'camps'> | Doc<'trainings'>,
): Promise<void> {
  await assertFeeBillable(ctx, program.organizationId, freeRegistrationFeeCents(program));
}

/** Tells someone who may open the Payments page what lifts the cap that refuses `act`. Everyone else gets the code only. */
export async function withFeeLimit<T>(
  ctx: Ctx,
  membership: Doc<'memberships'> | null,
  act: () => Promise<T>,
): Promise<T> {
  try {
    return await act();
  } catch (failure) {
    if (
      !membership ||
      !mayInOrganization(membership.role, 'viewPayments') ||
      !isPaymentRefusal(failure, 'billed_fee_cap')
    ) {
      throw failure;
    }
    throw billingRefusedOverLimit(await feeLimitOf(ctx, membership.organizationId));
  }
}

export const overdueBillsValidator = v.object({
  count: v.number(),
  amountCents: v.number(),
  /** The oldest bill's. */
  hostedInvoiceUrl: v.optional(v.string()),
});

export type OverdueBills = Infer<typeof overdueBillsValidator>;

/** The invoice link only for someone who may pay the bill. */
export async function overdueBillsField(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  mayPay: boolean,
): Promise<{ overdueBills?: OverdueBills }> {
  const bills = await overdueBillsOf(ctx, organizationId);
  if (bills.length === 0) return {};
  const [{ hostedInvoiceUrl }] = bills;
  return {
    overdueBills: {
      count: bills.length,
      amountCents: bills.reduce((sum, { amountCents }) => sum + amountCents, 0),
      ...(mayPay && hostedInvoiceUrl !== undefined && { hostedInvoiceUrl }),
    },
  };
}
