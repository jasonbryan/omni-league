import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { copiedFees } from './seasonPriceWrites';
import type { SeasonFees } from './tenantWrites';

/** A team in a season that charges the price, with the fee settings the season copied at publish. */
export interface Priced {
  team: Doc<'teams'>;
  season: Doc<'seasons'>;
  priceCents: number;
  fees: SeasonFees;
}

/** `null` for a tournament team and for a season without this price. */
export async function pricedAt(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
  price: 'teamPriceCents' | 'playerPriceCents',
): Promise<Priced | null> {
  const season = team.seasonId === undefined ? null : await ctx.db.get('seasons', team.seasonId);
  const priceCents = season?.[price];
  if (!season || !priceCents) return null;
  const fees = copiedFees(season);
  if (fees === null) throw new Error('A season with a price has no copied fee settings');
  return { team, season, priceCents, fees };
}
