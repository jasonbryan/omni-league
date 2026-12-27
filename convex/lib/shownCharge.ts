import { v, type Infer } from 'convex/values';
import type { CheckoutFee } from '../payments/fee';
import type { SeasonPrice } from './priced';

/** What a payer is told before they pay. */
export const shownChargeFields = {
  priceCents: v.number(),
  amountCents: v.number(),
  platformFeeCents: v.optional(v.number()),
};

export const shownChargeValidator = v.object(shownChargeFields);

export type ShownCharge = Infer<typeof shownChargeValidator>;

export function shownCharge(
  { priceCents, fees }: Pick<SeasonPrice, 'priceCents' | 'fees'>,
  { amount, owed }: Pick<CheckoutFee, 'amount' | 'owed'>,
): ShownCharge {
  return {
    priceCents,
    amountCents: amount,
    ...(fees.feeShownToPayer && owed > 0 && { platformFeeCents: owed }),
  };
}
