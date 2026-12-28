import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

type Ctx = Pick<QueryCtx, 'db'>;

const OVERDUE_STATUSES = ['past_due', 'uncollectible'] as const;

/** Every bill the organization still owes after its due date, oldest first. */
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
  return groups.flat().sort((a, b) => (a.period < b.period ? -1 : 1));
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
