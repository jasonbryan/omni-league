import type { Doc } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import {
  requireNewPrices,
  requirePriceChange,
  requirePublishableFees,
  type CopiedFees,
} from './priceWrites';
import { teamPriceFields, TOURNAMENT_PRICES_LOCKED_MESSAGE, type TeamPrices } from './teamPricing';

export function requireNewTournamentPrices(prices: TeamPrices, minimumRosterSize: number): void {
  requireNewPrices(prices, teamPriceFields(minimumRosterSize));
}

export function requirePublishableTournament(tournament: Doc<'tournaments'>): CopiedFees {
  return requirePublishableFees(tournament, teamPriceFields(tournament.minimumRosterSize));
}

export function tournamentPricesLocked({ teamCount, waitlistCount }: Doc<'tournaments'>): boolean {
  return (teamCount ?? 0) > 0 || (waitlistCount ?? 0) > 0;
}

export async function setTournamentPrices(
  ctx: MutationCtx,
  tournament: Doc<'tournaments'>,
  prices: Required<TeamPrices>,
  expected: Required<TeamPrices>,
): Promise<void> {
  const fees = requirePriceChange(tournament, {
    fields: teamPriceFields(tournament.minimumRosterSize),
    prices,
    expected,
    locked: tournamentPricesLocked(tournament),
    lockedMessage: TOURNAMENT_PRICES_LOCKED_MESSAGE,
  });
  await ctx.db.patch('tournaments', tournament._id, {
    teamPriceCents: prices.teamPriceCents || undefined,
    playerPriceCents: prices.playerPriceCents || undefined,
    ...(tournament.status === 'published' && fees),
  });
}
