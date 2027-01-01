import type { FunctionReturnType } from 'convex/server';
import { minorNameKey } from '../../../../convex/lib/minorName';
import { formatUsd } from '../../../../convex/lib/price';
import type { api } from '../../core/data/convex';
import type { Person } from '../../minors/person-choice';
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

function isFor(credit: ClassCredit, person: Person): boolean {
  const { participant } = credit;
  if (participant.kind === 'self' || person.kind === 'self') {
    return participant.kind === person.kind;
  }
  return person.minorId === undefined
    ? minorNameKey(participant.minorName) === minorNameKey(person.minorName)
    : participant.minorId === person.minorId;
}

export function placeCost(
  { payment, credits = [] }: PricedOffer,
  person: Person | null,
): PlaceCost {
  const credit = person && credits.find((other) => isFor(other, person));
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
