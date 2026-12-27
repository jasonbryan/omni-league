// Imports only a file that imports nothing from the server, so the app can import it.
import { checkPrice, minimumPriceCents, type PriceCode } from './price';

export interface PriceField<F extends string = string> {
  field: F;
  label: string;
  /** What a refusal calls it, as in "Use $0 for no team price". */
  name: string;
  /** The players whose per-player floor the lowest price covers. */
  players: number;
}

export interface PriceRule<F extends string = string> {
  field: F;
  label: string;
  name: string;
  /** Undefined while the page waits for the floor, which leaves that rule to the server. */
  minimumCents: number | undefined;
}

/** `teamPriceCents` for the field `teamPrice`. Absent and 0 are both no price. */
export type Prices = Readonly<Record<`${string}Cents`, number | undefined>>;

export interface PriceError<F extends string = string> {
  field: F;
  code: PriceCode;
  message: string;
}

export const PRICES_LOCKED_CODE = 'prices_locked';
export const PRICES_CHANGED_CODE = 'prices_changed';

export const PRICES_CHANGED_MESSAGE = 'Someone else has changed the prices since.';

export function centsOf(prices: Prices, field: string): number {
  return prices[`${field}Cents`] ?? 0;
}

export function priceRules<F extends string>(
  fields: readonly PriceField<F>[],
  floorCents: number | undefined,
): PriceRule<F>[] {
  return fields.map(({ field, label, name, players }) => ({
    field,
    label,
    name,
    minimumCents: floorCents === undefined ? undefined : minimumPriceCents(floorCents, players),
  }));
}

export function checkPrices<F extends string>(
  prices: Prices,
  rules: readonly PriceRule<F>[],
): Partial<Record<F, PriceError<F>>> {
  const errors: Partial<Record<F, PriceError<F>>> = {};
  for (const { field, name, minimumCents } of rules) {
    const error = checkPrice(centsOf(prices, field), { name, minimumCents });
    if (error) errors[field] = { field, ...error };
  }
  return errors;
}

export function isFree(prices: Prices, fields: readonly { field: string }[]): boolean {
  return fields.every(({ field }) => centsOf(prices, field) === 0);
}

export function samePrices(a: Prices, b: Prices, fields: readonly { field: string }[]): boolean {
  return fields.every(({ field }) => centsOf(a, field) === centsOf(b, field));
}
