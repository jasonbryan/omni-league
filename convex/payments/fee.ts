// Stripe's smallest USD charge. Stripe also requires the application fee to stay below the charge,
// so a Checkout leaves at least this much to the organization.
export const STRIPE_MINIMUM_CHARGE_CENTS = 50;
export const MAX_FEE_BPS = 9999;
const BPS_PER_WHOLE = 10_000;
const HALF_CENT_IN_BPS = 5_000;

type Cents = number;

export interface ApplicationFeeInput {
  base: Cents;
  bps: number;
  floorCents: Cents;
  count: number;
  shownToPayer: boolean;
  checkout: boolean;
}

export interface ApplicationFee {
  amount: Cents | null;
  percentPart: Cents;
  floorPart: Cents;
  owed: Cents;
  carried: Cents;
  shortfall: Cents;
}

/** A Checkout always has an amount. */
export type CheckoutFee = ApplicationFee & { amount: Cents };

export function applicationFee(input: ApplicationFeeInput & { checkout: true }): CheckoutFee;
export function applicationFee(input: ApplicationFeeInput): ApplicationFee;
export function applicationFee(input: ApplicationFeeInput): ApplicationFee {
  const { base, bps, floorCents, count, shownToPayer, checkout } = input;
  requireNonNegativeInteger('base', base);
  requireNonNegativeInteger('bps', bps);
  requireNonNegativeInteger('floorCents', floorCents);
  requireNonNegativeInteger('count', count);
  if (bps > MAX_FEE_BPS) throw new RangeError(`application fee: bps is above ${MAX_FEE_BPS}`);
  const percentPart = Math.floor(
    requireSafeInteger('base', base * bps + HALF_CENT_IN_BPS) / BPS_PER_WHOLE,
  );
  const floorPart = requireSafeInteger('floorCents', floorCents * count);
  const owed = Math.max(percentPart, floorPart);
  if (!checkout) {
    return { amount: null, percentPart, floorPart, owed, carried: 0, shortfall: owed };
  }
  const amount = requireSafeInteger('amount', shownToPayer ? base + owed : base);
  if (amount < STRIPE_MINIMUM_CHARGE_CENTS) {
    throw new RangeError(
      `application fee: a Checkout amount is below ${STRIPE_MINIMUM_CHARGE_CENTS} cents`,
    );
  }
  const carried = Math.min(owed, amount - STRIPE_MINIMUM_CHARGE_CENTS);
  return { amount, percentPart, floorPart, owed, carried, shortfall: owed - carried };
}

function requireNonNegativeInteger(name: string, value: number): void {
  requireSafeInteger(name, value);
  if (value < 0) throw new RangeError(`application fee: ${name} is negative`);
}

function requireSafeInteger(name: string, value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`application fee: ${name} is not a safe integer`);
  }
  return value;
}
