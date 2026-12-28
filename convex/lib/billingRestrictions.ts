import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { feeLimitOf, passesBilledFeeCap } from './billedFeeCap';
import { freeRegistrationFeeCents, newBilledFeeCents } from './feeAssessmentWrites';
import type { ParentDoc } from './parent';
import {
  billingRefused,
  billingRefusedOverLimit,
  isPaymentRefusal,
  type BillingRefusal,
} from './paymentRefusal';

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
    .sort((a, b) => (a.period < b.period ? -1 : 1));
}

export async function hasOverdueBill(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<boolean> {
  return (await overdueBillsOf(ctx, organizationId)).length > 0;
}

/** For what adds no fee itself. */
export async function assertNoOverdueBill(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<void> {
  if (await hasOverdueBill(ctx, organizationId)) throw billingRefused('platform_bill_past_due');
}

/** Read from the bills each time, so a bill that is paid, voided, or cleared refuses nothing from then on. An overdue bill comes first, because paying it ends both. */
export async function billingRefusal(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  newFeeCents: number,
): Promise<BillingRefusal | null> {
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
  const refusal = await billingRefusal(ctx, organizationId, newFeeCents);
  if (refusal !== null) throw billingRefused(refusal);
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

/** Tells an org admin what lifts the cap that refuses `act`. Everyone else gets the code only. */
export async function withFeeLimit<T>(
  ctx: Ctx,
  membership: Doc<'memberships'> | null,
  act: () => Promise<T>,
): Promise<T> {
  try {
    return await act();
  } catch (failure) {
    if (membership?.role !== 'orgAdmin' || !isPaymentRefusal(failure, 'billed_fee_cap')) {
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

export async function overdueBillsField(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<{ overdueBills?: OverdueBills }> {
  const bills = await overdueBillsOf(ctx, organizationId);
  if (bills.length === 0) return {};
  const [{ hostedInvoiceUrl }] = bills;
  return {
    overdueBills: {
      count: bills.length,
      amountCents: bills.reduce((sum, { amountCents }) => sum + amountCents, 0),
      ...(hostedInvoiceUrl !== undefined && { hostedInvoiceUrl }),
    },
  };
}
