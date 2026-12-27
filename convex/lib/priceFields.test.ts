import { describe, expect, test } from 'vitest';
import { checkPrices, isFree, priceRules, samePrices } from './priceFields';
import { teamPriceFields } from './teamPricing';
import { offeredTrainingPrices, TRAINING_PRICE_FIELDS } from './trainingPricing';

const FLOOR = 200;
const teamRules = (minimumRosterSize: number) =>
  priceRules(teamPriceFields(minimumRosterSize), FLOOR);

describe('the lowest prices', () => {
  test('a team price covers the floor of the smallest team, every other price one player’s', () => {
    expect(teamRules(2).map(({ field, minimumCents }) => [field, minimumCents])).toEqual([
      ['teamPrice', 450],
      ['playerPrice', 250],
    ]);
    expect(
      priceRules(TRAINING_PRICE_FIELDS, FLOOR).map(({ field, minimumCents }) => [
        field,
        minimumCents,
      ]),
    ).toEqual([
      ['seriesPrice', 250],
      ['classPrice', 250],
    ]);
  });

  test('a price passes at its lowest, and is refused by its own name a cent below', () => {
    expect(checkPrices({ teamPriceCents: 450, playerPriceCents: 250 }, teamRules(2))).toEqual({});
    expect(checkPrices({ teamPriceCents: 449 }, teamRules(2)).teamPrice?.message).toBe(
      'Use $0 for no team price, or at least $4.50.',
    );
    const training = checkPrices(
      { seriesPriceCents: 249, classPriceCents: 249 },
      priceRules(TRAINING_PRICE_FIELDS, FLOOR),
    );
    expect(training.seriesPrice?.message).toBe('Use $0 for no series price, or at least $2.50.');
    expect(training.classPrice?.message).toBe('Use $0 for no class price, or at least $2.50.');
  });

  test('an unknown floor leaves that rule to the server and keeps the others', () => {
    const rules = priceRules(teamPriceFields(2), undefined);
    expect(checkPrices({ teamPriceCents: 1, playerPriceCents: 0.5 }, rules)).toEqual({
      playerPrice: expect.objectContaining({ code: 'priceNotWholeCents' }) as unknown,
    });
  });
});

describe('comparing prices', () => {
  const fields = teamPriceFields(2);

  test('no price and $0 are the same, and other fields do not count', () => {
    expect(isFree({ teamPriceCents: 0, feeFloorCents: 200 }, fields)).toBe(true);
    expect(isFree({ playerPriceCents: 250 }, fields)).toBe(false);
    expect(samePrices({ teamPriceCents: 0 }, { feeFloorCents: 200 }, fields)).toBe(true);
    expect(samePrices({ teamPriceCents: 450 }, { playerPriceCents: 450 }, fields)).toBe(false);
  });
});

describe('the prices of a training program', () => {
  test.each([
    ['no schedule', {}, ['seriesPrice']],
    ['no single classes', { pattern: { allowSingleRegistration: false } }, ['seriesPrice']],
    [
      'single classes',
      { pattern: { allowSingleRegistration: true } },
      ['seriesPrice', 'classPrice'],
    ],
  ])('with %s', (_, training, offered) => {
    expect(offeredTrainingPrices(training).map(({ field }) => field)).toEqual(offered);
  });
});
