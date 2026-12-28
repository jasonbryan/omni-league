import { ConvexError } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import { env } from '../_generated/server';
import { feeSettings, FeeSettingsError, type FeeSettings } from '../payments/feeSettings';
import {
  checkPrices,
  isFree,
  priceRules,
  PRICES_CHANGED_CODE,
  PRICES_CHANGED_MESSAGE,
  PRICES_LOCKED_CODE,
  samePrices,
  type PriceField,
  type Prices,
} from './priceFields';

/** The fee settings a season, tournament, camp or training program keeps from its publish on. */
export type CopiedFees = Required<
  Pick<Doc<'seasons'>, 'feePercentBps' | 'feeFloorCents' | 'feeShownToPayer'>
>;

export type MayHoldFees = { [K in keyof CopiedFees]?: CopiedFees[K] | undefined };

export function feesOf({ bps, floorCents, shownToPayer }: FeeSettings): CopiedFees {
  return { feePercentBps: bps, feeFloorCents: floorCents, feeShownToPayer: shownToPayer };
}

export function copiedFees(parent: MayHoldFees): CopiedFees | null {
  const { feePercentBps, feeFloorCents, feeShownToPayer } = parent;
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

/** The floor copied at publish, else the current one. `null` while the fee settings are unset or invalid. */
export function currentFloorCents(parent: Pick<MayHoldFees, 'feeFloorCents'> = {}): number | null {
  return parent.feeFloorCents ?? feeSettingsIfReady()?.floorCents ?? null;
}

function refuseInvalidPrices(
  prices: Prices,
  fields: readonly PriceField[],
  floorCents: number,
  about: Readonly<Record<string, string>> = {},
): void {
  const errors = checkPrices(prices, priceRules(fields, floorCents));
  for (const { field } of fields) {
    const refusal = errors[field];
    // Spread: `ConvexError` data must be a plain object value, which an interface is not.
    if (refusal) throw new ConvexError({ ...refusal, ...about });
  }
}

/** A program with no prices needs no floor, so it can be created before the fee settings are ready. */
export function requireNewPrices(prices: Prices, fields: readonly PriceField[]): void {
  if (isFree(prices, fields)) return;
  refuseInvalidPrices(prices, fields, requireFeeSettings().floorCents);
}

/** The fee settings a draft takes when it is published. A refusal carries `about`, which says whose price it is. */
export function requirePublishableFees(
  held: Prices,
  fields: readonly PriceField[],
  about?: Readonly<Record<string, string>>,
): CopiedFees {
  const settings = requireFeeSettings();
  refuseInvalidPrices(held, fields, settings.floorCents, about);
  return feesOf(settings);
}

export interface PriceChange {
  fields: readonly PriceField[];
  prices: Prices;
  /** What the organizer last saw, so a save never replaces a price someone else has set unseen. */
  expected?: Prices;
  locked: boolean;
  lockedMessage: string;
}

/** Refuses a change the parent cannot take, and returns the fee settings a published one then holds. */
export function requirePriceChange(
  held: Prices & MayHoldFees,
  { fields, prices, expected, locked, lockedMessage }: PriceChange,
): CopiedFees {
  if (locked) throw new ConvexError({ code: PRICES_LOCKED_CODE, message: lockedMessage });
  if (expected && !samePrices(held, expected, fields) && !samePrices(held, prices, fields)) {
    throw new ConvexError({
      code: PRICES_CHANGED_CODE,
      message: PRICES_CHANGED_MESSAGE,
      current: Object.fromEntries(
        fields.map(({ field }) => [`${field}Cents`, held[`${field}Cents`] ?? 0]),
      ),
    });
  }
  const fees = copiedFees(held) ?? feesOf(requireFeeSettings());
  refuseInvalidPrices(prices, fields, fees.feeFloorCents);
  return fees;
}
