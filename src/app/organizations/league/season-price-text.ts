import { ConvexError } from 'convex/values';
import { formatUsd } from '../../../../convex/lib/price';
import {
  PRICES_LOCKED_CODE,
  PRICES_LOCKED_MESSAGE,
  SEASON_PRICE_FIELDS,
  type SeasonPriceField,
} from '../../../../convex/lib/seasonPricing';
import type { FeeSettingsErrorCode } from '../../../../convex/payments/feeSettings';

export const PRICES_UNAVAILABLE =
  "Payment settings aren't ready, so prices can't be set yet. Try again later.";

export type PriceRefusal =
  | { kind: 'field'; field: SeasonPriceField; message: string }
  | { kind: 'locked'; message: string }
  | { kind: 'settings'; message: string };

const FEE_SETTINGS_CODES: readonly FeeSettingsErrorCode[] = [
  'fee_settings_unset',
  'fee_settings_invalid',
];

/** `null` when the failure is not one the price functions refuse with. */
export function priceRefusalOf(failure: unknown): PriceRefusal | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  if (typeof data !== 'object' || data === null) return null;
  const { field, code, message } = data as Record<string, unknown>;
  if (code === PRICES_LOCKED_CODE) return { kind: 'locked', message: PRICES_LOCKED_MESSAGE };
  if (FEE_SETTINGS_CODES.some((known) => known === code)) {
    return { kind: 'settings', message: PRICES_UNAVAILABLE };
  }
  const priceField = SEASON_PRICE_FIELDS.find((known) => known === field);
  return priceField && typeof message === 'string'
    ? { kind: 'field', field: priceField, message }
    : null;
}

export function priceDescription(minimumCents: number | undefined): string {
  return minimumCents === undefined
    ? 'Blank for none.'
    : `Blank for none, or at least ${formatUsd(minimumCents)}.`;
}

export function freeSeasonHint(floorCents: number): string {
  return `Free seasons: your organization is billed ${formatUsd(floorCents)} per rostered player.`;
}
