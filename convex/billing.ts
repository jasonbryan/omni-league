import { v } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import { query, type QueryCtx } from './_generated/server';
import { requireOrgAdminOrForbidden } from './lib/access';
import {
  NEXT_BILL_GROUP_LIMIT,
  nextBillValidator,
  type BilledFeeReason,
  type NextBill,
} from './lib/billedFees';
import {
  PLATFORM_BILL_LIMIT,
  platformBillView,
  platformBillViewValidator,
  type PlatformBillView,
} from './lib/platformBills';

/** The fees waiting for the organization's next platform bill, by season and reason. */
export const nextBill = query({
  args: { organizationId: v.id('organizations') },
  returns: nextBillValidator,
  handler: async (ctx, { organizationId }): Promise<NextBill> => {
    await requireOrgAdminOrForbidden(ctx, organizationId);
    const pending = await ctx.db
      .query('billedFeeGroups')
      .withIndex('by_organizationId_and_status', (q) =>
        q.eq('organizationId', organizationId).eq('status', 'pending'),
      )
      .take(NEXT_BILL_GROUP_LIMIT + 1);
    const shown = await Promise.all(
      pending.slice(0, NEXT_BILL_GROUP_LIMIT).map((group) => withSeason(ctx, group)),
    );
    return {
      groups: shown.sort(byLeagueSeasonAndReason).map(({ group, season, league }) => ({
        leagueName: league.name,
        seasonName: season.name,
        reason: group.reason,
        count: group.count,
        amountCents: group.amountCents,
      })),
      totalCents: shown.reduce((sum, { group }) => sum + group.amountCents, 0),
      more: pending.length > NEXT_BILL_GROUP_LIMIT,
    };
  },
});

/** The organization's newest bills, newest first. */
export const platformBills = query({
  args: { organizationId: v.id('organizations') },
  returns: v.array(platformBillViewValidator),
  handler: async (ctx, { organizationId }): Promise<PlatformBillView[]> => {
    await requireOrgAdminOrForbidden(ctx, organizationId);
    const bills = await ctx.db
      .query('platformBills')
      .withIndex('by_organizationId_and_period', (q) => q.eq('organizationId', organizationId))
      .order('desc')
      .take(PLATFORM_BILL_LIMIT);
    return bills.map(platformBillView);
  },
});

interface SeasonGroup {
  group: Doc<'billedFeeGroups'>;
  season: Doc<'seasons'>;
  league: Doc<'leagues'>;
}

async function withSeason(
  ctx: Pick<QueryCtx, 'db'>,
  group: Doc<'billedFeeGroups'>,
): Promise<SeasonGroup> {
  const season = await ctx.db.get('seasons', group.seasonId);
  if (!season) throw new Error('No season has this id');
  const league = await ctx.db.get('leagues', season.leagueId);
  if (!league) throw new Error('No league has this id');
  return { group, season, league };
}

const REASON_ORDER: Record<BilledFeeReason, number> = {
  free_season: 0,
  team_only_late_addition: 1,
  shortfall: 2,
  offline: 3,
};

function byLeagueSeasonAndReason(a: SeasonGroup, b: SeasonGroup): number {
  return (
    compare(a.league.sortName, b.league.sortName) ||
    compare(a.season.startDate, b.season.startDate) ||
    REASON_ORDER[a.group.reason] - REASON_ORDER[b.group.reason]
  );
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
