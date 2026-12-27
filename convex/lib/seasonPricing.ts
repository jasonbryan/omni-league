// Imports only files that import nothing from the server, so the app can import it.
import { minimumPriceCents } from './price';
import { checkPrices, isFree, samePrices, type PriceRule } from './priceFields';
import type { SeasonInputError } from './seasonInput';
import { teamPriceFields, type TeamPriceField, type TeamPrices } from './teamPricing';

export interface SeasonPriceLimits {
  floorCents: number;
  minimumTeamPriceCents: number;
  minimumPlayerPriceCents: number;
}

export const PRICES_LOCKED_MESSAGE = "Prices can't change after a team or player has registered.";

const [TEAM_PRICE, PLAYER_PRICE] = teamPriceFields(1);
const FIELDS = [TEAM_PRICE, PLAYER_PRICE];

export function isFreeSeason(prices: TeamPrices): boolean {
  return isFree(prices, FIELDS);
}

export function sameSeasonPrices(a: TeamPrices, b: TeamPrices): boolean {
  return samePrices(a, b, FIELDS);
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
export function seasonPriceRules(
  limits: SeasonPriceLimits | undefined,
): readonly PriceRule<TeamPriceField>[] {
  return [
    { ...TEAM_PRICE, minimumCents: limits?.minimumTeamPriceCents },
    { ...PLAYER_PRICE, minimumCents: limits?.minimumPlayerPriceCents },
  ];
}

export function checkSeasonPrices(
  prices: TeamPrices,
  limits: SeasonPriceLimits | undefined,
): Partial<Record<TeamPriceField, SeasonInputError>> {
  return checkPrices(prices, seasonPriceRules(limits));
}
