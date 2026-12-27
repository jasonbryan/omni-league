import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { applicationFee, type CheckoutFee } from '../payments/fee';
import { pricedAt, type Priced } from './priced';

type Ctx = Pick<QueryCtx, 'db'>;

/** `null` for a tournament team and for a season with no team price. */
export function pricedTeam(ctx: Ctx, team: Doc<'teams'>): Promise<Priced | null> {
  return pricedAt(ctx, team, 'teamPriceCents');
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
  { team, season, priceCents, fees }: Priced,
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
