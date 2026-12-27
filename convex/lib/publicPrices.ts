import type { Doc } from '../_generated/dataModel';
import type { PublicTeamPrices, PublicTrainingPrices } from './publicPage';

// Never the fee's rate or floor, which are between the platform and the organization.
export const feePayer = ({ feeShownToPayer }: { feeShownToPayer?: boolean }) =>
  feeShownToPayer === undefined ? {} : { feeShownToPayer };

export function publicTeamPrices(parent: Doc<'seasons'> | Doc<'tournaments'>): PublicTeamPrices {
  return {
    teamPriceCents: parent.teamPriceCents ?? 0,
    playerPriceCents: parent.playerPriceCents ?? 0,
    ...feePayer(parent),
  };
}

export function publicTrainingPrices(training: Doc<'trainings'>): PublicTrainingPrices {
  return {
    seriesPriceCents: training.seriesPriceCents ?? 0,
    classPriceCents: training.classPriceCents ?? 0,
    ...feePayer(training),
  };
}

/** Who pays the fee is the camp's, for every session. */
export function publicSessionPrice({ priceCents = 0 }: Doc<'campSessions'>): {
  priceCents: number;
} {
  return { priceCents };
}
