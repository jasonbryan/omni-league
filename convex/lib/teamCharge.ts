import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { CheckoutFee } from '../payments/fee';
import { checkoutFee, pricedAt, type Priced, type SeasonPrice } from './priced';
import { freePrepaidSlots } from './teamConfirmation';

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

/** The fee counts each place once: the entries nobody has paid for, and the places up to the minimum still empty that nobody has paid for. */
export async function teamCharge(ctx: Ctx, { team, ...price }: Priced): Promise<TeamCharge> {
  const entryIds: Id<'rosterEntries'>[] = [];
  let rostered = 0;
  const entries = ctx.db
    .query('rosterEntries')
    .withIndex('by_teamId_and_status', (q) => q.eq('teamId', team._id).eq('status', 'rostered'));
  for await (const { _id } of entries) {
    rostered++;
    if (!(await isAssessed(ctx, _id))) entryIds.push(_id);
  }
  const slots = emptySlots(price, rostered + (await freePrepaidSlots(ctx, team._id)));
  const count = entryIds.length + slots;
  return { entryIds, slots, count, fee: checkoutFee(price, count) };
}

/** The fee `teamCharge` gives a team that has only its captain. */
export function newTeamFee(price: SeasonPrice): CheckoutFee {
  return checkoutFee(price, 1 + emptySlots(price, 1));
}

function emptySlots({ season }: SeasonPrice, taken: number): number {
  return Math.max(0, season.minimumRosterSize - taken);
}

async function isAssessed(ctx: Ctx, rosterEntryId: Id<'rosterEntries'>): Promise<boolean> {
  const assessment = await ctx.db
    .query('feeAssessments')
    .withIndex('by_rosterEntryId', (q) => q.eq('rosterEntryId', rosterEntryId))
    .first();
  return assessment !== null;
}
