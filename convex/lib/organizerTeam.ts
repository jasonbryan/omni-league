import { v } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { ParentDoc } from './parent';
import { adjustmentText } from './paymentAdjustments';
import { newestTeamPayment } from './payments';
import {
  teamConfirmationReasons,
  teamPriceState,
  type PriceState,
  type TeamConfirmation,
} from './teamConfirmation';

/** Words for a refund or a dispute of the team's payment. */
export const teamPriceAdjustmentValidator = v.optional(v.string());

export interface OrganizerTeamFees extends TeamConfirmation {
  /** Absent with no team price. */
  teamPrice?: PriceState;
  teamPriceAdjustment?: string;
}

/** What a list of teams shows the people who run the season or tournament. */
export async function organizerTeamFees(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
  parent: ParentDoc,
): Promise<OrganizerTeamFees> {
  const paid = parent.teamPriceCents ? await newestTeamPayment(ctx, team._id, 'paid') : null;
  const adjustment = paid && adjustmentText(paid);
  const teamPrice = await teamPriceState(ctx, team._id, parent);
  return {
    confirmed: team.confirmedAt !== undefined,
    reasons: teamConfirmationReasons(team, parent, teamPrice),
    ...(teamPrice !== 'none' && { teamPrice }),
    ...(adjustment !== null && { teamPriceAdjustment: `Team price: ${adjustment}` }),
  };
}
