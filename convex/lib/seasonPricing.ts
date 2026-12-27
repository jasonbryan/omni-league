// Imports only files that import nothing from the server, so the app can import it.
import { checkPrice, minimumPriceCents } from './price';
import type { SeasonInputError } from './seasonInput';

export type SeasonPriceField = 'teamPrice' | 'playerPrice';

export const SEASON_PRICE_FIELDS: readonly SeasonPriceField[] = ['teamPrice', 'playerPrice'];

export const SEASON_PRICE_LABELS: Record<SeasonPriceField, string> = {
  teamPrice: 'Team price',
  playerPrice: 'Player price',
};

/** Absent and 0 are both no price. */
export interface SeasonPrices {
  teamPriceCents?: number | undefined;
  playerPriceCents?: number | undefined;
}

export interface SeasonPriceLimits {
  floorCents: number;
  minimumTeamPriceCents: number;
  minimumPlayerPriceCents: number;
}

export const PRICES_LOCKED_CODE = 'prices_locked';
export const PRICES_LOCKED_MESSAGE = "Prices can't change after a team or player has registered.";

export function isFreeSeason({ teamPriceCents, playerPriceCents }: SeasonPrices): boolean {
  return !teamPriceCents && !playerPriceCents;
}

export function sameSeasonPrices(a: SeasonPrices, b: SeasonPrices): boolean {
  return (
    (a.teamPriceCents ?? 0) === (b.teamPriceCents ?? 0) &&
    (a.playerPriceCents ?? 0) === (b.playerPriceCents ?? 0)
  );
}

export function seasonPriceLimits(
  floorCents: number,
  minimumRosterSize: number,
): SeasonPriceLimits {
  return {
    floorCents,
    minimumTeamPriceCents: minimumPriceCents(floorCents, minimumRosterSize),
    minimumPlayerPriceCents: minimumPriceCents(floorCents, 1),
  };
}

/** `limits` is undefined while the page waits for them. */
export function checkSeasonPrices(
  { teamPriceCents = 0, playerPriceCents = 0 }: SeasonPrices,
  limits: SeasonPriceLimits | undefined,
): Partial<Record<SeasonPriceField, SeasonInputError>> {
  const errors: Partial<Record<SeasonPriceField, SeasonInputError>> = {};
  const teamPrice = checkPrice(teamPriceCents, {
    name: 'team price',
    minimumCents: limits?.minimumTeamPriceCents,
  });
  if (teamPrice) errors.teamPrice = { field: 'teamPrice', ...teamPrice };
  const playerPrice = checkPrice(playerPriceCents, {
    name: 'player price',
    minimumCents: limits?.minimumPlayerPriceCents,
  });
  if (playerPrice) errors.playerPrice = { field: 'playerPrice', ...playerPrice };
  return errors;
}
