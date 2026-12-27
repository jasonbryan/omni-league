import { describe, expect, test } from 'vitest';
import { priceLine } from './priceLine';

const TEAM = { label: 'Team', cents: 40000 };
const PLAYER = { label: 'Player', cents: 6000 };
const NO_TEAM = { label: 'Team', cents: 0 };
const NO_PLAYER = { label: 'Player', cents: 0 };

describe('priceLine', () => {
  test.each([
    ['both prices', [TEAM, PLAYER], 'Team $400.00 · Player $60.00'],
    ['one price beside a price of 0', [TEAM, NO_PLAYER], 'Team $400.00'],
    ['the other price beside a price of 0', [NO_TEAM, PLAYER], 'Player $60.00'],
    ['a price with no label', [{ cents: 15000 }], '$150.00'],
    ['a price in the thousands', [{ label: 'Team', cents: 100050 }], 'Team $1,000.50'],
  ])('writes %s, and adds the fee only when the payer pays it', (_, prices, line) => {
    expect(priceLine(prices)).toBe(line);
    expect(priceLine(prices, false)).toBe(line);
    expect(priceLine(prices, true)).toBe(`${line} plus a platform fee`);
  });

  test.each([
    ['every price 0', [NO_TEAM, NO_PLAYER]],
    ['a price of 0 with no label', [{ cents: 0 }]],
  ])('reads Free for %s, whoever pays the fee', (_, prices) => {
    expect(priceLine(prices, false)).toBe('Free');
    expect(priceLine(prices, true)).toBe('Free');
  });
});
