// Imports only files that import nothing from the server, so the app can import it.
import {
  centsOf,
  isFree,
  priceRules,
  type PriceField,
  type PriceRule,
  type Prices,
} from './priceFields';

export type TeamPriceField = 'teamPrice' | 'playerPrice';

/** Absent and 0 are both no price. */
export type TeamPrices = Partial<Record<'teamPriceCents' | 'playerPriceCents', number | undefined>>;

export const TOURNAMENT_PRICES_LOCKED_MESSAGE = "Prices can't change after a team has registered.";

/** What a season and a tournament charge: a team price covers the per-player floor of the smallest team. */
export function teamPriceFields(minimumRosterSize: number): readonly PriceField<TeamPriceField>[] {
  return [
    { field: 'teamPrice', label: 'Team price', name: 'team price', players: minimumRosterSize },
    { field: 'playerPrice', label: 'Player price', name: 'player price', players: 1 },
  ];
}

/** Whether a season or a tournament charges neither price. */
export function chargesNothing(prices: TeamPrices): boolean {
  return isFree(prices, teamPriceFields(1));
}

/** `players` is null while no format is chosen, which leaves the lowest team price unknown. */
export function teamPriceRules(
  players: number | null,
  floorCents: number | undefined,
): readonly PriceRule<TeamPriceField>[] {
  const [team, player] = priceRules(teamPriceFields(players ?? 1), floorCents);
  return [players === null ? { ...team, minimumCents: undefined } : team, player];
}

export function everyTeamPrice(prices: Prices): Required<TeamPrices> {
  return {
    teamPriceCents: centsOf(prices, 'teamPrice'),
    playerPriceCents: centsOf(prices, 'playerPrice'),
  };
}
