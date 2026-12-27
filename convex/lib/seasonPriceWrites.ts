import { ConvexError } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import { env, type MutationCtx, type QueryCtx } from '../_generated/server';
import { feeSettings, FeeSettingsError, type FeeSettings } from '../payments/feeSettings';
import {
  checkSeasonPrices,
  PRICES_LOCKED_CODE,
  PRICES_LOCKED_MESSAGE,
  sameSeasonPrices,
  seasonPriceLimits,
  type SeasonPriceLimits,
  type SeasonPrices,
} from './seasonPricing';

export type SeasonFees = Required<
  Pick<Doc<'seasons'>, 'feePercentBps' | 'feeFloorCents' | 'feeShownToPayer'>
>;

export function seasonFees({ bps, floorCents, shownToPayer }: FeeSettings): SeasonFees {
  return { feePercentBps: bps, feeFloorCents: floorCents, feeShownToPayer: shownToPayer };
}

function copiedFees(season: Doc<'seasons'>): SeasonFees | null {
  const { feePercentBps, feeFloorCents, feeShownToPayer } = season;
  if (feePercentBps === undefined || feeFloorCents === undefined || feeShownToPayer === undefined) {
    return null;
  }
  return { feePercentBps, feeFloorCents, feeShownToPayer };
}

function requireFeeSettings(): FeeSettings {
  try {
    return feeSettings(env);
  } catch (error) {
    if (error instanceof FeeSettingsError) throw new ConvexError({ code: error.code });
    throw error;
  }
}

function feeSettingsIfReady(): FeeSettings | null {
  try {
    return feeSettings(env);
  } catch (error) {
    if (error instanceof FeeSettingsError) return null;
    throw error;
  }
}

/** A published season keeps the floor it was published with. `null` while the fee settings are unset or invalid. */
export function currentPriceLimits(season: {
  minimumRosterSize: number;
  feeFloorCents?: number | undefined;
}): SeasonPriceLimits | null {
  const floorCents = season.feeFloorCents ?? feeSettingsIfReady()?.floorCents;
  return floorCents === undefined ? null : seasonPriceLimits(floorCents, season.minimumRosterSize);
}

function refuseInvalidPrices(prices: SeasonPrices, limits: SeasonPriceLimits): void {
  const { teamPrice, playerPrice } = checkSeasonPrices(prices, limits);
  const refusal = teamPrice ?? playerPrice;
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  if (refusal) throw new ConvexError({ ...refusal });
}

/** A season with no prices needs no floor, so it can be created before the fee settings are ready. */
export function requireNewSeasonPrices(prices: SeasonPrices, minimumRosterSize: number): void {
  if (sameSeasonPrices(prices, {})) return;
  refuseInvalidPrices(
    prices,
    seasonPriceLimits(requireFeeSettings().floorCents, minimumRosterSize),
  );
}

/** The fee settings a draft takes when it is published. */
export function requirePublishableFees(season: Doc<'seasons'>): SeasonFees {
  const settings = requireFeeSettings();
  refuseInvalidPrices(season, seasonPriceLimits(settings.floorCents, season.minimumRosterSize));
  return seasonFees(settings);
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
  prices: Required<SeasonPrices>,
): Promise<void> {
  if (await pricesLocked(ctx, season)) {
    throw new ConvexError({ code: PRICES_LOCKED_CODE, message: PRICES_LOCKED_MESSAGE });
  }
  const fees = copiedFees(season) ?? seasonFees(requireFeeSettings());
  refuseInvalidPrices(prices, seasonPriceLimits(fees.feeFloorCents, season.minimumRosterSize));
  await ctx.db.patch('seasons', season._id, {
    teamPriceCents: prices.teamPriceCents || undefined,
    playerPriceCents: prices.playerPriceCents || undefined,
    ...(season.status === 'published' && fees),
  });
}
