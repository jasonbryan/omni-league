import { STRIPE_MINIMUM_CHARGE_CENTS } from '../payments/fee';

export const MAX_PRICE_CENTS = 1_000_000;

export type PriceCode =
  'priceInvalid' | 'priceNotWholeCents' | 'priceAboveMaximum' | 'priceBelowMinimum';

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatUsd(cents: number): string {
  return USD.format(cents / 100);
}

export function priceFieldText(cents: number | undefined): string {
  if (!cents) return '';
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

const PRICE_TEXT = /^(-?)\$?(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/;

export function centsFromText(text: string): number {
  const trimmed = text.trim();
  if (trimmed === '') return 0;
  const match = PRICE_TEXT.exec(trimmed);
  if (!match) return Number.NaN;
  const [, minus, dollars, decimals = ''] = match;
  const cents = decimals.padEnd(2, '0');
  const value = Number(
    `${dollars.replaceAll(',', '')}${cents.slice(0, 2)}.${cents.slice(2) || '0'}`,
  );
  return minus && value !== 0 ? -value : value;
}

export function minimumPriceCents(floorCents: number, players: number): number {
  return floorCents * players + STRIPE_MINIMUM_CHARGE_CENTS;
}

export function checkPrice(
  cents: number,
  { name, minimumCents }: { name: string; minimumCents: number | undefined },
): { code: PriceCode; message: string } | null {
  if (cents === 0) return null;
  if (Number.isNaN(cents)) {
    return {
      code: 'priceInvalid',
      message: 'Enter a price in dollars, such as 400 or 60.50.',
    };
  }
  if (cents > MAX_PRICE_CENTS) {
    return { code: 'priceAboveMaximum', message: `Use ${formatUsd(MAX_PRICE_CENTS)} or less.` };
  }
  if (!Number.isInteger(cents)) {
    return { code: 'priceNotWholeCents', message: 'Round to the cent, such as 40.01.' };
  }
  if (minimumCents !== undefined && cents < minimumCents) {
    return {
      code: 'priceBelowMinimum',
      message: `Use $0 for no ${name}, or at least ${formatUsd(minimumCents)}.`,
    };
  }
  return null;
}
