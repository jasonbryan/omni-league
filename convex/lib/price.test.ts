import { describe, expect, test } from 'vitest';
import {
  centsFromText,
  checkPrice,
  formatUsd,
  MAX_PRICE_CENTS,
  minimumPriceCents,
  priceFieldText,
} from './price';

const PLAYER = { name: 'player price', minimumCents: 250 };

describe('centsFromText', () => {
  test.each([
    ['400', 40000],
    ['400.5', 40050],
    ['$400', 40000],
    ['1,000', 100000],
    ['1,000.00', 100000],
    ['1,234,567.89', 123456789],
    ['  60.50  ', 6050],
    ['19.99', 1999],
    ['1.10', 110],
    ['4.35', 435],
    ['8.500', 850],
    ['0', 0],
    ['-0', 0],
    ['', 0],
    ['   ', 0],
    ['-5', -500],
    ['-$5', -500],
  ])('reads %j as %d cents', (text, cents) => {
    expect(centsFromText(text)).toBe(cents);
  });

  test.each([
    'abc',
    '1,00',
    '4OO',
    '1,0000',
    ',100',
    '1e3',
    '4 00',
    '400.',
    '.5',
    '$',
    '--5',
    '€5',
  ])('reads %j as no price', (text) => {
    expect(centsFromText(text)).toBeNaN();
  });

  test('keeps a part of a cent, for the check to refuse', () => {
    expect(centsFromText('40.005')).toBe(4000.5);
  });
});

describe('checkPrice', () => {
  const messageOf = (text: string) => checkPrice(centsFromText(text), PLAYER)?.message ?? null;

  test.each(['', '0', '2.50', '60', '10,000.00'])('accepts %j', (text) => {
    expect(messageOf(text)).toBeNull();
  });

  test.each([
    ['abc', 'Enter a price in dollars, such as 400 or 60.50.'],
    ['1,00', 'Enter a price in dollars, such as 400 or 60.50.'],
    ['4OO', 'Enter a price in dollars, such as 400 or 60.50.'],
    ['40.005', 'Round to the cent, such as 40.01.'],
    ['-5', 'Use $0 for no player price, or at least $2.50.'],
    ['2.49', 'Use $0 for no player price, or at least $2.50.'],
    ['10000.01', 'Use $10,000.00 or less.'],
  ])('refuses %j with %j', (text, message) => {
    expect(messageOf(text)).toBe(message);
  });

  test('refuses numbers no field could send', () => {
    expect(checkPrice(Number.NaN, PLAYER)?.code).toBe('priceInvalid');
    expect(checkPrice(Number.POSITIVE_INFINITY, PLAYER)?.code).toBe('priceAboveMaximum');
    expect(checkPrice(Number.NEGATIVE_INFINITY, PLAYER)).not.toBeNull();
    expect(checkPrice(MAX_PRICE_CENTS + 1, PLAYER)?.code).toBe('priceAboveMaximum');
  });

  test('leaves the minimum to the server while it is unknown, and still checks the rest', () => {
    const unknown = { name: 'team price', minimumCents: undefined };
    expect(checkPrice(500, unknown)).toBeNull();
    expect(checkPrice(Number.NaN, unknown)?.code).toBe('priceInvalid');
  });
});

describe('minimumPriceCents', () => {
  test('is the floor for each player plus the smallest charge Stripe takes', () => {
    expect(minimumPriceCents(200, 4)).toBe(850);
    expect(minimumPriceCents(200, 1)).toBe(250);
    expect(minimumPriceCents(0, 7)).toBe(50);
  });
});

describe('writing prices', () => {
  test('formatUsd writes dollars and cents with thousands separators', () => {
    expect([formatUsd(0), formatUsd(850), formatUsd(1_000_000)]).toEqual([
      '$0.00',
      '$8.50',
      '$10,000.00',
    ]);
  });

  test.each([
    [undefined, ''],
    [0, ''],
    [40000, '400'],
    [6050, '60.50'],
    [1005, '10.05'],
  ])('priceFieldText writes %s as %j, which the field reads back', (cents, text) => {
    expect(priceFieldText(cents)).toBe(text);
    expect(centsFromText(text)).toBe(cents ?? 0);
  });
});
