// The only writer of `feeAssessments`, so a roster place is reserved by one payment at a time.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';

export interface ReservedPlaces {
  entryIds: readonly Id<'rosterEntries'>[];
  slots: number;
}

export async function reserveAssessments(
  ctx: MutationCtx,
  payment: Pick<Doc<'payments'>, '_id' | 'organizationId' | 'seasonId' | 'teamId'>,
  { entryIds, slots }: ReservedPlaces,
): Promise<void> {
  const row = {
    organizationId: payment.organizationId,
    seasonId: payment.seasonId,
    teamId: payment.teamId,
    paymentId: payment._id,
    status: 'reserved' as const,
  };
  for (const rosterEntryId of entryIds) {
    await ctx.db.insert('feeAssessments', { ...row, rosterEntryId });
  }
  for (let slot = 0; slot < slots; slot++) await ctx.db.insert('feeAssessments', row);
}

export async function carryAssessments(ctx: MutationCtx, paymentId: Id<'payments'>): Promise<void> {
  for (const row of await reservedBy(ctx, paymentId)) {
    await ctx.db.patch('feeAssessments', row._id, {
      status: row.rosterEntryId === undefined ? 'prepaid_slot' : 'carried',
    });
  }
}

export async function releaseAssessments(
  ctx: MutationCtx,
  paymentId: Id<'payments'>,
): Promise<void> {
  for (const row of await reservedBy(ctx, paymentId)) {
    await ctx.db.delete('feeAssessments', row._id);
  }
}

async function reservedBy(
  ctx: Pick<QueryCtx, 'db'>,
  paymentId: Id<'payments'>,
): Promise<Doc<'feeAssessments'>[]> {
  const rows = await ctx.db
    .query('feeAssessments')
    .withIndex('by_paymentId', (q) => q.eq('paymentId', paymentId))
    .collect();
  return rows.filter(({ status }) => status === 'reserved');
}
