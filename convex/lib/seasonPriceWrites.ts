import type { Doc } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  currentFloorCents,
  requireNewPrices,
  requirePriceChange,
  requirePublishableFees,
  type CopiedFees,
} from './priceWrites';
import { PRICES_LOCKED_MESSAGE, seasonPriceLimits, type SeasonPriceLimits } from './seasonPricing';
import { teamPriceFields, type TeamPrices } from './teamPricing';

/** `null` while the fee settings are unset or invalid. */
export function currentPriceLimits(season: {
  minimumRosterSize: number;
  feeFloorCents?: number | undefined;
}): SeasonPriceLimits | null {
  const floorCents = currentFloorCents(season);
  return floorCents === null ? null : seasonPriceLimits(floorCents, season.minimumRosterSize);
}

export function requireNewSeasonPrices(prices: TeamPrices, minimumRosterSize: number): void {
  requireNewPrices(prices, teamPriceFields(minimumRosterSize));
}

export function requirePublishableSeason(season: Doc<'seasons'>): CopiedFees {
  return requirePublishableFees(season, teamPriceFields(season.minimumRosterSize));
}

export async function pricesLocked(
  ctx: Pick<QueryCtx, 'db'>,
  season: Doc<'seasons'>,
): Promise<boolean> {
  if (season.teamCount > 0 || season.waitlistCount > 0) return true;
  const freeAgent = await ctx.db
    .query('freeAgents')
    .withIndex('by_seasonId_and_userId', (q) => q.eq('seasonId', season._id))
    .first();
  return freeAgent !== null;
}

export async function setSeasonPrices(
  ctx: MutationCtx,
  season: Doc<'seasons'>,
  prices: Required<TeamPrices>,
  expected: Required<TeamPrices> | undefined,
): Promise<void> {
  const fees = requirePriceChange(season, {
    fields: teamPriceFields(season.minimumRosterSize),
    prices,
    expected,
    locked: await pricesLocked(ctx, season),
    lockedMessage: PRICES_LOCKED_MESSAGE,
  });
  await ctx.db.patch('seasons', season._id, {
    teamPriceCents: prices.teamPriceCents || undefined,
    playerPriceCents: prices.playerPriceCents || undefined,
    ...(season.status === 'published' && fees),
  });
}
