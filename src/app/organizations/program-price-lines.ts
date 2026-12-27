import { priceLine } from '../../../convex/lib/priceLine';
import type { PublicTeamPrices, PublicTrainingPrices } from '../../../convex/lib/publicPage';

/** Undefined for a copy saved before programs had prices: the program may cost something, so it cannot read "Free". */
function knownPriceLine(
  prices: readonly { label?: string; cents: number | undefined }[],
  feeShownToPayer: boolean | undefined,
): string | undefined {
  if (prices.every(({ cents }) => cents === undefined)) return undefined;
  return priceLine(
    prices.map(({ cents = 0, ...price }) => ({ ...price, cents })),
    feeShownToPayer,
  );
}

/** For a season and a tournament. */
export function teamPriceLine(prices: PublicTeamPrices): string | undefined {
  return knownPriceLine(
    [
      { label: 'Team', cents: prices.teamPriceCents },
      { label: 'Player', cents: prices.playerPriceCents },
    ],
    prices.feeShownToPayer,
  );
}

export function trainingPriceLine(prices: PublicTrainingPrices): string | undefined {
  return knownPriceLine(
    [
      { label: 'Series', cents: prices.seriesPriceCents },
      { label: 'One class', cents: prices.classPriceCents },
    ],
    prices.feeShownToPayer,
  );
}

/** A camp session has one price, so its line needs no label. */
export function campSessionPriceLine(
  { priceCents }: { priceCents?: number },
  { feeShownToPayer }: { feeShownToPayer?: boolean },
): string | undefined {
  return knownPriceLine([{ cents: priceCents }], feeShownToPayer);
}
