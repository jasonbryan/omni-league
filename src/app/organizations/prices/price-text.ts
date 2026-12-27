import { ConvexError } from 'convex/values';
import { CAMP_SESSION_PRICE_LOCKED_MESSAGE } from '../../../../convex/lib/campSessionPricing';
import { formatUsd } from '../../../../convex/lib/price';
import {
  centsOf,
  PRICES_CHANGED_CODE,
  PRICES_CHANGED_MESSAGE,
  PRICES_LOCKED_CODE,
  type Prices,
} from '../../../../convex/lib/priceFields';
import { PRICES_LOCKED_MESSAGE } from '../../../../convex/lib/seasonPricing';
import { TOURNAMENT_PRICES_LOCKED_MESSAGE } from '../../../../convex/lib/teamPricing';
import { TRAINING_PRICES_LOCKED_MESSAGE } from '../../../../convex/lib/trainingPricing';
import type { FeeSettingsErrorCode } from '../../../../convex/payments/feeSettings';

/** What the shared price parts say about one type of program. */
export interface PriceTexts {
  free: string;
  freeHint: (floorCents: number) => string;
  lockedNote: string;
  lockedRefusal: string;
}

export const SEASON_PRICE_TEXTS: PriceTexts = {
  free: 'Free season',
  freeHint: (floorCents) =>
    `Free seasons: your organization is billed ${formatUsd(floorCents)} per rostered player.`,
  lockedNote: 'Prices are locked because a team or player has registered.',
  lockedRefusal: PRICES_LOCKED_MESSAGE,
};

export const TOURNAMENT_PRICE_TEXTS: PriceTexts = {
  free: 'Free tournament',
  freeHint: (floorCents) =>
    `Free tournaments: your organization is billed ${formatUsd(floorCents)} per rostered player.`,
  lockedNote: 'Prices are locked because a team has registered.',
  lockedRefusal: TOURNAMENT_PRICES_LOCKED_MESSAGE,
};

export const TRAINING_PRICE_TEXTS: PriceTexts = {
  free: 'Free training',
  freeHint: (floorCents) =>
    `Free training: your organization is billed ${formatUsd(floorCents)} per registrant.`,
  lockedNote: 'Prices are locked because someone has registered.',
  lockedRefusal: TRAINING_PRICES_LOCKED_MESSAGE,
};

export const CAMP_SESSION_PRICE_TEXTS: PriceTexts = {
  free: 'Free session',
  freeHint: (floorCents) =>
    `Free sessions: your organization is billed ${formatUsd(floorCents)} per registrant.`,
  lockedNote: 'The price is locked because someone has registered.',
  lockedRefusal: CAMP_SESSION_PRICE_LOCKED_MESSAGE,
};

export const PRICES_UNAVAILABLE =
  "Payment settings aren't ready, so prices can't be set yet. Try again later.";

export type PriceRefusal =
  /** `sessionName` is the camp session whose price stops a publish. */
  | { kind: 'field'; field: string; message: string; sessionName?: string }
  | { kind: 'changed'; message: string; current: Prices }
  | { kind: 'locked'; message: string }
  | { kind: 'settings'; message: string };

const FEE_SETTINGS_CODES: readonly FeeSettingsErrorCode[] = [
  'fee_settings_unset',
  'fee_settings_invalid',
];

export function arePaymentSettingsRefused(failure: unknown): boolean {
  return priceRefusalOf(failure, [], { lockedRefusal: '' })?.kind === 'settings';
}

/** `null` when the failure is not one the price functions refuse with. */
export function priceRefusalOf(
  failure: unknown,
  fields: readonly { field: string }[],
  { lockedRefusal }: Pick<PriceTexts, 'lockedRefusal'>,
): PriceRefusal | null {
  if (!(failure instanceof ConvexError)) return null;
  const data: unknown = failure.data;
  if (typeof data !== 'object' || data === null) return null;
  const { field, code, message, current, sessionName } = data as Record<string, unknown>;
  if (code === PRICES_LOCKED_CODE) return { kind: 'locked', message: lockedRefusal };
  if (code === PRICES_CHANGED_CODE) {
    return { kind: 'changed', message: PRICES_CHANGED_MESSAGE, current: current as Prices };
  }
  if (FEE_SETTINGS_CODES.some((known) => known === code)) {
    return { kind: 'settings', message: PRICES_UNAVAILABLE };
  }
  const known = fields.find((each) => each.field === field);
  if (!known || typeof message !== 'string') return null;
  return {
    kind: 'field',
    field: known.field,
    message,
    ...(typeof sessionName === 'string' && { sessionName }),
  };
}

/** Why a draft with prices could not be published; `null` when the prices are not why. */
export function publishRefusalText(
  failure: unknown,
  { noun, fields }: { noun: string; fields: readonly { field: string; label: string }[] },
): string | null {
  const refusal = priceRefusalOf(failure, fields, { lockedRefusal: '' });
  if (refusal?.kind === 'settings') {
    return `Payment settings aren't ready, so the ${noun} stays a draft. Try again later.`;
  }
  if (refusal?.kind !== 'field') return null;
  const label = refusal.sessionName ?? fields.find(({ field }) => field === refusal.field)?.label;
  return `${label}: ${refusal.message} Edit the prices, then publish.`;
}

export function priceDescription(minimumCents: number | undefined): string {
  return minimumCents === undefined
    ? 'Blank for none.'
    : `Blank for none, or at least ${formatUsd(minimumCents)}.`;
}

export const amountText = (cents: number) => (cents ? formatUsd(cents) : 'None');

/** "Team price: $450.00. Player price: None." */
export function pricesText(
  prices: Prices,
  fields: readonly { field: string; label: string }[],
): string {
  return fields
    .map(({ field, label }) => `${label}: ${amountText(centsOf(prices, field))}.`)
    .join(' ');
}

/** `team-price` for the field `teamPrice`. */
export function priceFieldId(field: string): string {
  return field.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
