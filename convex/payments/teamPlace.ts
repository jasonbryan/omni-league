import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { newEntryFee } from '../lib/playerCharge';
import { seasonPrice } from '../lib/priced';
import { shownCharge, type ShownCharge } from '../lib/shownCharge';
import { newTeamFee } from '../lib/teamCharge';
import type { PaymentsAvailability } from './availability';
import { assertTakesPayments, availabilityOf } from './takesPayments';

type Ctx = Pick<QueryCtx, 'db'>;

export interface TeamPlacePayment {
  /** What a new team is charged; `null` with no team price. */
  teamPayment: ShownCharge | null;
  /** What a new team's captain is charged; `null` with a team price, which is paid first and covers the captain's place. */
  playerPayment: ShownCharge | null;
  /** `null` with no price, so such a season says nothing about the organization's account. */
  payments: PaymentsAvailability | null;
}

export async function teamPlacePayment(
  ctx: Ctx,
  season: Doc<'seasons'>,
): Promise<TeamPlacePayment> {
  const teamPrice = seasonPrice(season, 'teamPriceCents');
  const playerPrice = teamPrice === null ? seasonPrice(season, 'playerPriceCents') : null;
  if (teamPrice === null && playerPrice === null) {
    return { teamPayment: null, playerPayment: null, payments: null };
  }
  return {
    teamPayment: teamPrice && shownCharge(teamPrice, newTeamFee(teamPrice)),
    playerPayment: playerPrice && shownCharge(playerPrice, newEntryFee(playerPrice, 0)),
    payments: await availabilityOf(ctx, season.organizationId),
  };
}

/** Every way a team takes a place in a season calls this before its first write. */
export async function assertTeamPlacePayable(ctx: Ctx, season: Doc<'seasons'>): Promise<void> {
  if (!season.teamPriceCents && !season.playerPriceCents) return;
  await assertTakesPayments(ctx, season.organizationId);
}
