import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { connectedAccountOf } from '../lib/connectedAccounts';
import { paymentsUnavailable } from '../lib/paymentRefusal';
import { seasonPrice } from '../lib/priced';
import { shownCharge, type ShownCharge } from '../lib/shownCharge';
import { newTeamFee } from '../lib/teamCharge';
import { paymentsAvailability, type PaymentsAvailability } from './availability';

type Ctx = Pick<QueryCtx, 'db'>;

export interface TeamPlacePayment {
  /** What a new team is charged; `null` with no team price. */
  teamPayment: ShownCharge | null;
  /** `null` with no team price, so such a season says nothing about the organization's account. */
  payments: PaymentsAvailability | null;
}

export async function teamPlacePayment(
  ctx: Ctx,
  season: Doc<'seasons'>,
): Promise<TeamPlacePayment> {
  const price = seasonPrice(season, 'teamPriceCents');
  if (price === null) return { teamPayment: null, payments: null };
  return {
    teamPayment: shownCharge(price, newTeamFee(price)),
    payments: await availabilityOf(ctx, season),
  };
}

/** Every way a team takes a place in a season calls this before its first write. */
export async function assertTeamPlacePayable(ctx: Ctx, season: Doc<'seasons'>): Promise<void> {
  if (!season.teamPriceCents) return;
  if ((await availabilityOf(ctx, season)) !== 'unavailable') return;
  const organization = await ctx.db.get('organizations', season.organizationId);
  if (!organization) throw new Error('No organization has this id');
  throw paymentsUnavailable(organization.name);
}

async function availabilityOf(
  ctx: Ctx,
  { organizationId }: Doc<'seasons'>,
): Promise<PaymentsAvailability> {
  return paymentsAvailability(await connectedAccountOf(ctx, organizationId));
}
