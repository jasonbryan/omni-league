import type { FunctionReturnType } from 'convex/server';
import { minorNameKey } from '../../../../convex/lib/minorName';
import { formatUsd } from '../../../../convex/lib/price';
import type { api } from '../../core/data/convex';
import type { Person } from '../../minors/person-choice';
import { CLASSES_COVER_SERIES, classCreditText } from '../../payments/class-credit-text';
import { ownWaitlistPriceLine, type ShownCharge } from '../../teams/register-payments';

/** What one participant would still pay, who has paid for a class that the series would replace. */
export type ClassCredit = NonNullable<
  NonNullable<FunctionReturnType<typeof api.trainingRegistrations.getForRegistration>>['credits']
>[number];

/** The price of the place, and what paid classes take off it. */
export interface PricedOffer {
  payment?: ShownCharge | undefined;
  credits?: readonly ClassCredit[] | undefined;
}

/** What the place costs one participant. */
export interface PlaceCost {
  /** `null` when nothing is left to pay, or nothing is charged. */
  payment: ShownCharge | null;
  creditCents: number;
}

const creditedCost = ({ payment, creditCents }: ClassCredit): PlaceCost => ({
  payment: payment ?? null,
  creditCents,
});

/** A minor who is being added can be one the guardian removed, whose paid classes still count, so only the name can tell. */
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

/** What the place costs each participant it could be for: one with no credit, and each one with their own. */
export const everyPlaceCost = ({ payment, credits = [] }: PricedOffer): PlaceCost[] => [
  { payment: payment ?? null, creditCents: 0 },
  ...credits.map(creditedCost),
];

export const classesCoverSeries = ({ payment, creditCents }: PlaceCost): boolean =>
  payment === null && creditCents > 0;

/** Under the button that pays. */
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

/** For someone who joins the waitlist; none with no price. */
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
