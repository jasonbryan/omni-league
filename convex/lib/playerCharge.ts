import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { CheckoutFee } from '../payments/fee';
import { leftBeforeStart } from './feeAssessmentWrites';
import { checkoutFee, pricedAt, type Priced, type SeasonPrice } from './priced';
import { freePrepaidSlots, isEntryActive, isPaidAssessment } from './teamConfirmation';

type Ctx = Pick<QueryCtx, 'db'>;

/** `null` for a tournament team and for a season with no player price. */
export function pricedPlayers(ctx: Ctx, team: Doc<'teams'>): Promise<Priced | null> {
  return pricedAt(ctx, team, 'playerPriceCents');
}

export interface PlayerCharge {
  /** The team's pending payment pays for the entry's place, or may, so a player payment now could pay for it twice. */
  heldByTeamPayment: boolean;
  /** Already, before this payment. */
  active: boolean;
  /** 1 when this payment is the first to pay for the entry's place. */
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
  /** As `PlayerCharge.heldByTeamPayment`, for an entry not yet on the roster. */
  heldByTeamPayment: boolean;
}

export async function newEntryPlace(ctx: Ctx, price: Priced): Promise<NewEntryPlace> {
  const freeSlots = await freePrepaidSlots(ctx, price.team._id);
  return {
    freeSlots,
    heldByTeamPayment: freeSlots === 0 && (await teamPaymentHoldsSlot(ctx, price)),
  };
}

/** The fee `playerCharge` gives an entry once it is rostered, where it takes a free slot first. */
export function newEntryFee(price: SeasonPrice, freeSlots: number): CheckoutFee {
  return checkoutFee(price, freeSlots > 0 ? 0 : 1);
}

/** The place of a player who left before the season started passes on once the payment is paid, so it counts as empty already. */
async function teamPaymentHoldsSlot(ctx: Ctx, { team, season }: Priced): Promise<boolean> {
  const reserved = await ctx.db
    .query('feeAssessments')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', team._id).eq('status', 'reserved'))
    .collect();
  for (const { rosterEntryId, paymentId } of reserved) {
    if (rosterEntryId === undefined) return true;
    const passesOn = await leftBeforeStart(ctx, rosterEntryId, season);
    if (passesOn && (await isTeamPayment(ctx, paymentId))) return true;
  }
  return false;
}

async function isTeamPayment(ctx: Ctx, paymentId: Id<'payments'> | undefined): Promise<boolean> {
  const payment = paymentId && (await ctx.db.get('payments', paymentId));
  return payment?.kind === 'team';
}
