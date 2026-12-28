import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { freeRegistrationFeeCents, newBilledFeeCents } from './feeAssessmentWrites';
import type { ParentDoc } from './parent';
import { billingRefused, type BillingRefusal } from './paymentRefusal';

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

/** Read from the bills each time, so a bill that is paid, voided, or cleared refuses nothing from then on. */
export async function billingRefusal(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<BillingRefusal | null> {
  const overdue = await overdueBillsOf(ctx, organizationId);
  return overdue.length === 0 ? null : 'platform_bill_past_due';
}

export async function assertNoBillingRefusal(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<void> {
  const refusal = await billingRefusal(ctx, organizationId);
  if (refusal !== null) throw billingRefused(refusal);
}

/** Refuses new entries whose fee would go on the organization's bill, and only those. `team` is `null` for a team not written yet. */
export async function assertNewEntriesBillable(
  ctx: Ctx,
  parent: ParentDoc,
  team: Doc<'teams'> | null,
  newEntryCount: number,
): Promise<void> {
  if ((await newBilledFeeCents(ctx, parent, team, newEntryCount)) === 0) return;
  await assertNoBillingRefusal(ctx, parent.organizationId);
}

/** The same for a registration that no payment carries the fee of. */
export async function assertFreeRegistrationBillable(
  ctx: Ctx,
  program: Doc<'camps'> | Doc<'trainings'>,
): Promise<void> {
  if (freeRegistrationFeeCents(program) === 0) return;
  await assertNoBillingRefusal(ctx, program.organizationId);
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
