// The only writer of `feeAssessments`, so a roster place is reserved by one payment at a time.
// Every exported write ends with the refresh, so a team's confirmation changes in the same transaction.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { isPaidAssessment, seasonTeam, writeTeamConfirmation } from './teamConfirmation';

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
  await refreshTeamConfirmation(ctx, payment.teamId);
}

type SettledPayment = Pick<Doc<'payments'>, '_id' | 'teamId'>;

/** Call it once the payment is stored as paid: the refresh reads the payment too. */
export async function carryAssessments(
  ctx: MutationCtx,
  { _id, teamId }: SettledPayment,
): Promise<void> {
  for (const row of await reservedBy(ctx, _id)) {
    await ctx.db.patch('feeAssessments', row._id, {
      status: row.rosterEntryId === undefined ? 'prepaid_slot' : 'carried',
    });
  }
  await refreshTeamConfirmation(ctx, teamId);
}

export async function releaseAssessments(
  ctx: MutationCtx,
  { _id, teamId }: SettledPayment,
): Promise<void> {
  for (const row of await reservedBy(ctx, _id)) {
    await ctx.db.delete('feeAssessments', row._id);
  }
  await refreshTeamConfirmation(ctx, teamId);
}

/**
 * Gives the free slots to the rostered entries no payment has assessed, then stores whether the team
 * is confirmed. A gone team or season is left alone, because account deletion calls it and must not throw.
 */
export async function refreshTeamConfirmation(
  ctx: Pick<MutationCtx, 'db'>,
  teamId: Id<'teams'>,
): Promise<void> {
  const found = await seasonTeam(ctx, teamId);
  if (!found) return;
  await fillFreeSlots(ctx, teamId);
  await writeTeamConfirmation(ctx, found);
}

async function fillFreeSlots(ctx: Pick<MutationCtx, 'db'>, teamId: Id<'teams'>): Promise<void> {
  const assessments = await ctx.db
    .query('feeAssessments')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId))
    .collect();
  const freeSlots = assessments
    .filter((row) => row.rosterEntryId === undefined && isPaidAssessment(row))
    .sort((a, b) => a._creationTime - b._creationTime);
  if (freeSlots.length === 0) return;
  const assessed = new Set(assessments.map(({ rosterEntryId }) => rosterEntryId));
  const rostered = await ctx.db
    .query('rosterEntries')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'rostered'))
    .collect();
  // The index gives the order the entries were written in, which the stable sort keeps for a guardian
  // and a minor added at the same moment.
  const waiting = rostered
    .filter(({ _id }) => !assessed.has(_id))
    .sort((a, b) => a.addedAt - b.addedAt);
  for (const [index, slot] of freeSlots.slice(0, waiting.length).entries()) {
    await ctx.db.patch('feeAssessments', slot._id, { rosterEntryId: waiting[index]._id });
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
