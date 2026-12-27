import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { applicationFee, type CheckoutFee } from '../payments/fee';
import { copiedFees } from './seasonPriceWrites';
import type { SeasonFees } from './tenantWrites';

type Ctx = Pick<QueryCtx, 'db'>;

export interface PricedTeam {
  team: Doc<'teams'>;
  season: Doc<'seasons'>;
  priceCents: number;
  fees: SeasonFees;
}

/** `null` for a tournament team and for a season with no team price. */
export async function pricedTeam(ctx: Ctx, team: Doc<'teams'>): Promise<PricedTeam | null> {
  const season = team.seasonId === undefined ? null : await ctx.db.get('seasons', team.seasonId);
  if (!season?.teamPriceCents) return null;
  const fees = copiedFees(season);
  if (fees === null) throw new Error('A season with a team price has no copied fee settings');
  return { team, season, priceCents: season.teamPriceCents, fees };
}

export interface TeamCharge {
  entryIds: Id<'rosterEntries'>[];
  slots: number;
  count: number;
  fee: CheckoutFee;
}

/** The fee counts each place once: the entries no payment has paid for, and the places up to the minimum still empty. */
export async function teamCharge(
  ctx: Ctx,
  { team, season, priceCents, fees }: PricedTeam,
): Promise<TeamCharge> {
  const entryIds: Id<'rosterEntries'>[] = [];
  let rostered = 0;
  const entries = ctx.db
    .query('rosterEntries')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', team._id).eq('status', 'rostered'));
  for await (const { _id } of entries) {
    rostered++;
    if (!(await isAssessed(ctx, _id))) entryIds.push(_id);
  }
  const slots = Math.max(0, season.minimumRosterSize - rostered);
  const count = entryIds.length + slots;
  const fee = applicationFee({
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count,
    shownToPayer: fees.feeShownToPayer,
    checkout: true,
  });
  return { entryIds, slots, count, fee };
}

async function isAssessed(ctx: Ctx, rosterEntryId: Id<'rosterEntries'>): Promise<boolean> {
  const assessment = await ctx.db
    .query('feeAssessments')
    .withIndex('by_rosterEntryId', (q) => q.eq('rosterEntryId', rosterEntryId))
    .first();
  return assessment !== null;
}
