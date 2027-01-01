import type { FunctionReturnType } from 'convex/server';
import { participantKey, type Participant } from '../../../../convex/lib/individualRegistration';
import { formatUsd } from '../../../../convex/lib/price';
import type { api } from '../../core/data/convex';
import { CLASSES_COVER_SERIES, classCreditText } from '../../payments/class-credit-text';
import { ownWaitlistPriceLine, type ShownCharge } from '../../teams/register-payments';

export type ClassCredit = NonNullable<
  NonNullable<FunctionReturnType<typeof api.trainingRegistrations.getForRegistration>>['credits']
>[number];

export interface PricedOffer {
  payment?: ShownCharge | undefined;
  credits?: readonly ClassCredit[] | undefined;
}

export interface PlaceCost {
  payment: ShownCharge | null;
  creditCents: number;
}

const creditedCost = ({ payment, creditCents }: ClassCredit): PlaceCost => ({
  payment: payment ?? null,
  creditCents,
});

export function placeCost(
  { payment, credits = [] }: PricedOffer,
  participant: Participant,
): PlaceCost {
  const key = participantKey(participant);
  const credit = credits.find((other) => participantKey(other.participant) === key);
  return credit ? creditedCost(credit) : { payment: payment ?? null, creditCents: 0 };
}

export const everyPlaceCost = ({ payment, credits = [] }: PricedOffer): PlaceCost[] => [
  { payment: payment ?? null, creditCents: 0 },
  ...credits.map(creditedCost),
];

export const classesCoverSeries = ({ payment, creditCents }: PlaceCost): boolean =>
  payment === null && creditCents > 0;

export function costLines(cost: PlaceCost): string[] {
  if (classesCoverSeries(cost)) return [`Nothing more to pay. ${CLASSES_COVER_SERIES}`];
  const { payment, creditCents } = cost;
  return [
    ...(creditCents > 0 ? [`Includes a ${classCreditText(creditCents)}.`] : []),
    ...(payment?.platformFeeCents === undefined
      ? []
      : [`Includes a ${formatUsd(payment.platformFeeCents)} platform fee.`]),
  ];
}

export function waitlistCostLines(cost: PlaceCost): string[] {
  if (classesCoverSeries(cost)) {
    return [`If you get a place, there's nothing more to pay. ${CLASSES_COVER_SERIES}`];
  }
  const { payment, creditCents } = cost;
  if (payment === null) return [];
  if (creditCents === 0) return [ownWaitlistPriceLine(payment)];
  const { amountCents, platformFeeCents } = payment;
  const less = `If you get a place, ${formatUsd(amountCents)} is due: the price less a ${classCreditText(creditCents)}`;
  return [
    platformFeeCents === undefined
      ? `${less}.`
      : `${less}, and a ${formatUsd(platformFeeCents)} platform fee.`,
  ];
}
