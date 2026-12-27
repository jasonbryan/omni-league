import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { applicationFee, type CheckoutFee } from '../payments/fee';
import { pricedAt, type Priced } from './priced';
import { isPaidAssessment } from './teamConfirmation';

type Ctx = Pick<QueryCtx, 'db'>;

/** `null` for a tournament team and for a season with no player price. */
export function pricedPlayers(ctx: Ctx, team: Doc<'teams'>): Promise<Priced | null> {
  return pricedAt(ctx, team, 'playerPriceCents');
}

export interface PlayerCharge {
  /** The team's pending payment pays for the entry's place, or may, so a player payment now could pay for it twice. */
  heldByTeamPayment: boolean;
  /** 1 when this payment is the first to pay for the entry's place. */
  count: 0 | 1;
  fee: CheckoutFee;
}

export async function playerCharge(
  ctx: Ctx,
  { priceCents, fees }: Priced,
  entry: Doc<'rosterEntries'>,
): Promise<PlayerCharge> {
  const assessment = await ctx.db
    .query('feeAssessments')
    .withIndex('by_rosterEntryId', (q) => q.eq('rosterEntryId', entry._id))
    .first();
  const heldByTeamPayment =
    assessment === null
      ? await teamPaymentHoldsSlot(ctx, entry.teamId)
      : assessment.status === 'reserved' && (await isTeamPayment(ctx, assessment.paymentId));
  const placeIsPaid = assessment !== null && isPaidAssessment(assessment);
  const count = placeIsPaid || heldByTeamPayment ? 0 : 1;
  const fee = applicationFee({
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count,
    shownToPayer: fees.feeShownToPayer,
    checkout: true,
  });
  return { heldByTeamPayment, count, fee };
}

async function teamPaymentHoldsSlot(ctx: Ctx, teamId: Id<'teams'>): Promise<boolean> {
  const reserved = await ctx.db
    .query('feeAssessments')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'reserved'))
    .collect();
  return reserved.some(({ rosterEntryId }) => rosterEntryId === undefined);
}

async function isTeamPayment(ctx: Ctx, paymentId: Id<'payments'> | undefined): Promise<boolean> {
  const payment = paymentId && (await ctx.db.get('payments', paymentId));
  return payment?.kind === 'team';
}
