import { priceLine } from '../../../convex/lib/priceLine';
import type { PublicSeasonPrices } from '../../../convex/lib/publicPage';

/** Undefined for a copy saved before seasons had prices: the season may cost something, so it cannot read "Free". */
export function seasonPriceLine({
  teamPriceCents,
  playerPriceCents,
  feeShownToPayer,
}: PublicSeasonPrices): string | undefined {
  if (teamPriceCents === undefined && playerPriceCents === undefined) return undefined;
  return priceLine(
    [
      { label: 'Team', cents: teamPriceCents ?? 0 },
      { label: 'Player', cents: playerPriceCents ?? 0 },
    ],
    feeShownToPayer,
  );
}
