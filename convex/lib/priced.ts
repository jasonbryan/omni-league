import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { applicationFee, type ApplicationFee, type CheckoutFee } from '../payments/fee';
import { copiedFees, type CopiedFees } from './priceWrites';

type PriceName = 'teamPriceCents' | 'playerPriceCents';

/** A price a season charges, with the fee settings the season copied at publish. */
export interface SeasonPrice {
  season: Doc<'seasons'>;
  priceCents: number;
  fees: CopiedFees;
}

export interface Priced extends SeasonPrice {
  team: Doc<'teams'>;
}

/** `null` for a season without this price. */
export function seasonPrice(season: Doc<'seasons'>, price: PriceName): SeasonPrice | null {
  const priceCents = season[price];
  if (!priceCents) return null;
  const fees = copiedFees(season);
  if (fees === null) throw new Error('A season with a price has no copied fee settings');
  return { season, priceCents, fees };
}

/** `null` for a tournament team and for a season without this price. */
export async function pricedAt(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
  price: PriceName,
): Promise<Priced | null> {
  const season = team.seasonId === undefined ? null : await ctx.db.get('seasons', team.seasonId);
  const charged = season && seasonPrice(season, price);
  return charged && { ...charged, team };
}

/** As `checkoutFee`, for a price paid outside the platform, where no charge carries any of the fee. */
export function billedFee(
  { priceCents, fees }: Pick<SeasonPrice, 'priceCents' | 'fees'>,
  count: number,
): ApplicationFee {
  return applicationFee({
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count,
    shownToPayer: fees.feeShownToPayer,
    checkout: false,
  });
}

/** `count` is the places this payment is the first to pay for. */
export function checkoutFee(
  { priceCents, fees }: Pick<SeasonPrice, 'priceCents' | 'fees'>,
  count: number,
): CheckoutFee {
  return applicationFee({
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count,
    shownToPayer: fees.feeShownToPayer,
    checkout: true,
  });
}
