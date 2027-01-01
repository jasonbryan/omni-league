import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { CheckoutFee } from '../payments/fee';
import { leftInTime } from './feeAssessmentWrites';
import { checkoutFee, pricedAt, type ParentPrice, type Priced } from './priced';
import { freePrepaidSlots, isEntryActive, isPaidAssessment } from './teamConfirmation';

type Ctx = Pick<QueryCtx, 'db'>;

export function pricedPlayers(ctx: Ctx, team: Doc<'teams'>): Promise<Priced | null> {
  return pricedAt(ctx, team, 'playerPriceCents');
}

export interface PlayerCharge {
  heldByTeamPayment: boolean;
  active: boolean;
  count: 0 | 1;
  fee: CheckoutFee;
}

export async function playerCharge(
  ctx: Ctx,
  price: Priced,
  entry: Doc<'rosterEntries'>,
): Promise<PlayerCharge> {
  const assessment = await ctx.db
    .query('feeAssessments')
    .withIndex('by_rosterEntryId', (q) => q.eq('rosterEntryId', entry._id))
    .first();
  const heldByTeamPayment =
    assessment === null
      ? await teamPaymentHoldsSlot(ctx, price)
      : assessment.status === 'reserved' && (await isTeamPayment(ctx, assessment.paymentId));
  const placeIsPaid = assessment !== null && isPaidAssessment(assessment);
  const count = placeIsPaid || heldByTeamPayment ? 0 : 1;
  return {
    heldByTeamPayment,
    active: isEntryActive(entry, assessment),
    count,
    fee: checkoutFee(price, count),
  };
}

export interface NewEntryPlace {
  freeSlots: number;
  heldByTeamPayment: boolean;
}

export async function newEntryPlace(ctx: Ctx, price: Priced): Promise<NewEntryPlace> {
  const freeSlots = await freePrepaidSlots(ctx, price.team._id);
  return {
    freeSlots,
    heldByTeamPayment: freeSlots === 0 && (await teamPaymentHoldsSlot(ctx, price)),
  };
}

export function newEntryFee(price: ParentPrice, freeSlots: number): CheckoutFee {
  return checkoutFee(price, freeSlots > 0 ? 0 : 1);
}

async function teamPaymentHoldsSlot(ctx: Ctx, { team, parent }: Priced): Promise<boolean> {
  const reserved = await ctx.db
    .query('feeAssessments')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', team._id).eq('status', 'reserved'))
    .collect();
  for (const { rosterEntryId, paymentId } of reserved) {
    if (rosterEntryId === undefined) return true;
    const passesOn = await leftInTime(ctx, rosterEntryId, parent);
    if (passesOn && (await isTeamPayment(ctx, paymentId))) return true;
  }
  return false;
}

async function isTeamPayment(ctx: Ctx, paymentId: Id<'payments'> | undefined): Promise<boolean> {
  const payment = paymentId && (await ctx.db.get('payments', paymentId));
  return payment?.kind === 'team';
}
