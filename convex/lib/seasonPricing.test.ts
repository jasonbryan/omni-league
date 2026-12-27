import { describe, expect, test } from 'vitest';
import { checkSeasonPrices, sameSeasonPrices, seasonPriceLimits } from './seasonPricing';
import { chargesNothing } from './teamPricing';

const LIMITS = seasonPriceLimits(200, 4);

describe('seasonPriceLimits', () => {
  test('a team price carries the floor for the minimum roster, a player price for one player', () => {
    expect(LIMITS).toEqual({
      floorCents: 200,
      minimumTeamPriceCents: 850,
      minimumPlayerPriceCents: 250,
    });
  });
});

describe('checkSeasonPrices', () => {
  test('accepts no prices, either price at its minimum, and both', () => {
    expect(checkSeasonPrices({}, LIMITS)).toEqual({});
    expect(checkSeasonPrices({ teamPriceCents: 850 }, LIMITS)).toEqual({});
    expect(checkSeasonPrices({ teamPriceCents: 0, playerPriceCents: 250 }, LIMITS)).toEqual({});
    expect(checkSeasonPrices({ teamPriceCents: 40000, playerPriceCents: 6000 }, LIMITS)).toEqual(
      {},
    );
  });

  test('names the field of each refusal and says its own minimum', () => {
    expect(checkSeasonPrices({ teamPriceCents: 500, playerPriceCents: 200 }, LIMITS)).toEqual({
      teamPrice: {
        field: 'teamPrice',
        code: 'priceBelowMinimum',
        message: 'Use $0 for no team price, or at least $8.50.',
      },
      playerPrice: {
        field: 'playerPrice',
        code: 'priceBelowMinimum',
        message: 'Use $0 for no player price, or at least $2.50.',
      },
    });
  });
});

describe('comparing prices', () => {
  test('neither price charges nothing', () => {
    expect(chargesNothing({})).toBe(true);
    expect(chargesNothing({ teamPriceCents: 0, playerPriceCents: 0 })).toBe(true);
    expect(chargesNothing({ playerPriceCents: 6000 })).toBe(false);
  });

  test('no price and $0 are the same', () => {
    expect(sameSeasonPrices({ teamPriceCents: 0 }, {})).toBe(true);
    expect(sameSeasonPrices({ teamPriceCents: 40000 }, { teamPriceCents: 40000 })).toBe(true);
    expect(sameSeasonPrices({ teamPriceCents: 40000 }, { playerPriceCents: 40000 })).toBe(false);
  });
});
