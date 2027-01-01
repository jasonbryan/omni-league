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

async function billingPause(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<Exclude<BillingRefusal, 'billed_fee_cap'> | null> {
  if (await hasOverdueBill(ctx, organizationId)) return 'platform_bill_past_due';
  const account = await connectedAccountOf(ctx, organizationId);
  return awaitsReconnect(account) ? 'stripe_disconnected' : null;
}

export async function assertBillingNotPaused(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<void> {
  const pause = await billingPause(ctx, organizationId);
  if (pause !== null) throw billingRefused(pause);
}

export async function billingRefusal(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  newFeeCents: number,
): Promise<Exclude<BillingRefusal, 'stripe_disconnected'> | null> {
  if (await hasOverdueBill(ctx, organizationId)) return 'platform_bill_past_due';
  return (await passesBilledFeeCap(ctx, organizationId, newFeeCents)) ? 'billed_fee_cap' : null;
}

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

export async function assertNewEntriesBillable(
  ctx: Ctx,
  parent: ParentDoc,
  team: Doc<'teams'> | null,
  newEntryCount: number,
): Promise<void> {
  const newFeeCents = await newBilledFeeCents(ctx, parent, team, newEntryCount);
  await assertFeeBillable(ctx, parent.organizationId, newFeeCents);
}

export async function assertFreeRegistrationBillable(
  ctx: Ctx,
  program: Doc<'camps'> | Doc<'trainings'>,
): Promise<void> {
  await assertFeeBillable(ctx, program.organizationId, freeRegistrationFeeCents(program));
}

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
  hostedInvoiceUrl: v.optional(v.string()),
});

export type OverdueBills = Infer<typeof overdueBillsValidator>;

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
