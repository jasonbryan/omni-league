import { describe, expect, test } from 'vitest';
import { applicationFee, type ApplicationFeeInput } from './fee';

function absorbedCheckout(
  input: Pick<ApplicationFeeInput, 'base' | 'bps' | 'floorCents' | 'count'>,
): ApplicationFeeInput {
  return { ...input, shownToPayer: false, checkout: true };
}

describe('applicationFee with a Checkout and the fee absorbed', () => {
  test('takes the percentage when it is larger than the floor', () => {
    expect(
      applicationFee(absorbedCheckout({ base: 5000, bps: 500, floorCents: 200, count: 1 })),
    ).toEqual({
      amount: 5000,
      percentPart: 250,
      floorPart: 200,
      owed: 250,
      carried: 250,
      shortfall: 0,
    });
  });

  test('takes the floor for every entry when it is larger than the percentage', () => {
    const fee = applicationFee(
      absorbedCheckout({ base: 20000, bps: 500, floorCents: 200, count: 6 }),
    );
    expect(fee.percentPart).toBe(1000);
    expect(fee.floorPart).toBe(1200);
    expect(fee.owed).toBe(1200);
    expect(fee.carried).toBe(1200);
    expect(fee.shortfall).toBe(0);
  });

  test('owes the shared value when the percentage and the floor are equal', () => {
    const fee = applicationFee(
      absorbedCheckout({ base: 4000, bps: 500, floorCents: 200, count: 1 }),
    );
    expect(fee.percentPart).toBe(200);
    expect(fee.floorPart).toBe(200);
    expect(fee.owed).toBe(200);
  });

  test('rounds exactly half a cent up, and anything below half down', () => {
    expect(
      applicationFee(absorbedCheckout({ base: 100, bps: 50, floorCents: 0, count: 0 })).percentPart,
    ).toBe(1);
    expect(
      applicationFee(absorbedCheckout({ base: 99, bps: 50, floorCents: 0, count: 0 })).percentPart,
    ).toBe(0);
  });

  test('owes the percentage alone when the payment pays no floor', () => {
    const fee = applicationFee(
      absorbedCheckout({ base: 5000, bps: 500, floorCents: 200, count: 0 }),
    );
    expect(fee.floorPart).toBe(0);
    expect(fee.owed).toBe(250);
    expect(fee.carried).toBe(250);
  });

  test('carries at most the amount less 50 cents and leaves the rest as the shortfall', () => {
    expect(
      applicationFee(absorbedCheckout({ base: 850, bps: 500, floorCents: 200, count: 6 })),
    ).toEqual({
      amount: 850,
      percentPart: 43,
      floorPart: 1200,
      owed: 1200,
      carried: 800,
      shortfall: 400,
    });
  });

  test('carries nothing on a 50 cent charge, so the whole fee is the shortfall', () => {
    expect(
      applicationFee(absorbedCheckout({ base: 50, bps: 500, floorCents: 200, count: 1 })),
    ).toEqual({
      amount: 50,
      percentPart: 3,
      floorPart: 200,
      owed: 200,
      carried: 0,
      shortfall: 200,
    });
  });

  test('refuses a Checkout below 50 cents, the smallest charge Stripe takes', () => {
    expect(() =>
      applicationFee(absorbedCheckout({ base: 49, bps: 500, floorCents: 200, count: 1 })),
    ).toThrow(/amount/);
    expect(() =>
      applicationFee(absorbedCheckout({ base: 0, bps: 500, floorCents: 200, count: 1 })),
    ).toThrow(/amount/);
  });

  test('accepts 9999 basis points, the highest percentage', () => {
    expect(
      applicationFee(absorbedCheckout({ base: 10000, bps: 9999, floorCents: 0, count: 0 })),
    ).toEqual({
      amount: 10000,
      percentPart: 9999,
      floorPart: 0,
      owed: 9999,
      carried: 9950,
      shortfall: 49,
    });
  });
});

describe('applicationFee with the fee shown to the payer', () => {
  test('charges the base plus the fee, and still takes the percentage of the base', () => {
    expect(
      applicationFee({
        base: 5000,
        bps: 500,
        floorCents: 200,
        count: 1,
        shownToPayer: true,
        checkout: true,
      }),
    ).toEqual({
      amount: 5250,
      percentPart: 250,
      floorPart: 200,
      owed: 250,
      carried: 250,
      shortfall: 0,
    });
  });

  test('lets a free price with the fee shown carry the fee once the charge reaches 50 cents', () => {
    const fee = applicationFee({
      base: 0,
      bps: 500,
      floorCents: 200,
      count: 1,
      shownToPayer: true,
      checkout: true,
    });
    expect(fee.amount).toBe(200);
    expect(fee.carried).toBe(150);
    expect(fee.shortfall).toBe(50);
  });
});

describe('applicationFee with no Checkout', () => {
  test('bills the floor of a free-season entry, with no amount', () => {
    expect(
      applicationFee({
        base: 0,
        bps: 500,
        floorCents: 200,
        count: 1,
        shownToPayer: false,
        checkout: false,
      }),
    ).toEqual({
      amount: null,
      percentPart: 0,
      floorPart: 200,
      owed: 200,
      carried: 0,
      shortfall: 200,
    });
  });

  test('bills the whole fee of an offline payment, with no amount', () => {
    expect(
      applicationFee({
        base: 5000,
        bps: 500,
        floorCents: 200,
        count: 1,
        shownToPayer: false,
        checkout: false,
      }),
    ).toEqual({
      amount: null,
      percentPart: 250,
      floorPart: 200,
      owed: 250,
      carried: 0,
      shortfall: 250,
    });
  });

  test('ignores whether the fee is shown, since there is no charge to add it to', () => {
    const fee = applicationFee({
      base: 5000,
      bps: 500,
      floorCents: 200,
      count: 1,
      shownToPayer: true,
      checkout: false,
    });
    expect(fee.amount).toBeNull();
    expect(fee.shortfall).toBe(250);
  });
});

describe('applicationFee input checks', () => {
  const valid = { base: 5000, bps: 500, floorCents: 200, count: 1 };

  test('refuses 10000 basis points, a fee that could never be carried', () => {
    expect(() => applicationFee(absorbedCheckout({ ...valid, bps: 10000 }))).toThrow(/bps/);
  });

  test.each(['base', 'bps', 'floorCents', 'count'] as const)(
    'refuses a negative %s, naming it',
    (name) => {
      expect(() => applicationFee(absorbedCheckout({ ...valid, [name]: -1 }))).toThrow(name);
    },
  );

  test.each([
    ['base', 12.5],
    ['base', Number.NaN],
    ['base', Number.POSITIVE_INFINITY],
    ['bps', 2.5],
    ['bps', Number.NaN],
    ['floorCents', 0.5],
    ['floorCents', Number.POSITIVE_INFINITY],
    ['count', 1.5],
    ['count', Number.NaN],
    ['base', Number.MAX_SAFE_INTEGER + 1],
  ] as const)('refuses %s of %s, which is not a safe integer', (name, value) => {
    expect(() => applicationFee(absorbedCheckout({ ...valid, [name]: value }))).toThrow(name);
  });

  test('refuses a base so large that base × bps + 5000 is not a safe integer', () => {
    expect(() =>
      applicationFee(absorbedCheckout({ base: 10 ** 12, bps: 9999, floorCents: 0, count: 0 })),
    ).toThrow(/base/);
  });

  test('refuses a floor so large that floorCents × count is not a safe integer', () => {
    expect(() =>
      applicationFee(
        absorbedCheckout({ base: 5000, bps: 500, floorCents: Number.MAX_SAFE_INTEGER, count: 2 }),
      ),
    ).toThrow(/floorCents/);
  });

  test('refuses a shown fee whose base + owed is not a safe integer', () => {
    expect(() =>
      applicationFee({
        base: Number.MAX_SAFE_INTEGER - 10,
        bps: 0,
        floorCents: 200,
        count: 1,
        shownToPayer: true,
        checkout: true,
      }),
    ).toThrow(/amount/);
  });
});
