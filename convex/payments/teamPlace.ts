import type { QueryCtx } from '../_generated/server';
import { assertNewEntriesBillable } from '../lib/billingRestrictions';
import type { ParentDoc } from '../lib/parent';
import { newEntryFee } from '../lib/playerCharge';
import { parentPrice } from '../lib/priced';
import { shownCharge, type ShownCharge } from '../lib/shownCharge';
import { newTeamFee } from '../lib/teamCharge';
import { chargesNothing } from '../lib/teamPricing';
import type { PaymentsAvailability } from './availability';
import { assertTakesPayments, availabilityOf } from './takesPayments';

type Ctx = Pick<QueryCtx, 'db'>;

export interface TeamPlacePayment {
  teamPayment: ShownCharge | null;
  playerPayment: ShownCharge | null;
  payments: PaymentsAvailability | null;
}

export async function teamPlacePayment(ctx: Ctx, parent: ParentDoc): Promise<TeamPlacePayment> {
  const teamPrice = await parentPrice(ctx, parent, 'teamPriceCents');
  const playerPrice =
    teamPrice === null ? await parentPrice(ctx, parent, 'playerPriceCents') : null;
  if (teamPrice === null && playerPrice === null) {
    return { teamPayment: null, playerPayment: null, payments: null };
  }
  return {
    teamPayment: teamPrice && shownCharge(teamPrice, newTeamFee(teamPrice)),
    playerPayment: playerPrice && shownCharge(playerPrice, newEntryFee(playerPrice, 0)),
    payments: await availabilityOf(ctx, parent.organizationId),
  };
}

export async function assertTeamPlacePayable(ctx: Ctx, parent: ParentDoc): Promise<void> {
  await assertNewEntriesBillable(ctx, parent, null, 1);
  if (chargesNothing(parent)) return;
  await assertTakesPayments(ctx, parent.organizationId);
}
