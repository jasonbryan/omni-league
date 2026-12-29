import { v } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import { internalMutation, query, type QueryCtx } from './_generated/server';
import { requireOrgAdminOrForbidden } from './lib/access';
import { firstBillLimitField } from './lib/billedFeeCap';
import {
  NEXT_BILL_GROUP_LIMIT,
  nextBillValidator,
  type BilledFeeReason,
  type NextBill,
} from './lib/billedFees';
import { feeGroupParent } from './lib/feeGroupParent';
import {
  PLATFORM_BILL_LIMIT,
  platformBillView,
  platformBillViewValidator,
  type PlatformBillView,
} from './lib/platformBills';
import { mayInOrganization } from './lib/permissions';
import { clearBillRestriction } from './lib/platformBillWrites';

/** The fees waiting for the organization's next platform bill, by reason and by what they are for: a season, a tournament, a camp, or a training program. */
export const nextBill = query({
  args: { organizationId: v.id('organizations') },
  returns: nextBillValidator,
  handler: async (ctx, { organizationId }): Promise<NextBill> => {
    await requireOrgAdminOrForbidden(ctx, organizationId, 'viewPayments');
    const pending = await ctx.db
      .query('billedFeeGroups')
      .withIndex('by_organizationId_and_status', (q) =>
        q.eq('organizationId', organizationId).eq('status', 'pending'),
      )
      .take(NEXT_BILL_GROUP_LIMIT + 1);
    const shown = await Promise.all(
      pending.slice(0, NEXT_BILL_GROUP_LIMIT).map((group) => namedGroup(ctx, group)),
    );
    return {
      groups: shown.sort(byNameDateAndReason).map(({ group, names }) => ({
        ...names,
        reason: group.reason,
        count: group.count,
        amountCents: group.amountCents,
      })),
      totalCents: shown.reduce((sum, { group }) => sum + group.amountCents, 0),
      more: pending.length > NEXT_BILL_GROUP_LIMIT,
      ...(await firstBillLimitField(ctx, organizationId)),
    };
  },
});

/** The organization's newest bills, newest first. */
export const platformBills = query({
  args: { organizationId: v.id('organizations') },
  returns: v.array(platformBillViewValidator),
  handler: async (ctx, { organizationId }): Promise<PlatformBillView[]> => {
    const { membership } = await requireOrgAdminOrForbidden(ctx, organizationId, 'viewPayments');
    const mayPay = mayInOrganization(membership.role, 'payPlatformBill');
    const bills = await ctx.db
      .query('platformBills')
      .withIndex('by_organizationId_and_period', (q) => q.eq('organizationId', organizationId))
      .order('desc')
      .take(PLATFORM_BILL_LIMIT);
    return bills.map((bill) => platformBillView(bill, mayPay));
  },
});

/** For the platform's owner, from the Convex dashboard: the bill stops pausing what its organization can add. */
export const clearRestriction = internalMutation({
  args: { platformBillId: v.id('platformBills') },
  returns: v.null(),
  handler: async (ctx, { platformBillId }) => {
    await clearBillRestriction(ctx, platformBillId);
    return null;
  },
});

interface NamedGroup {
  group: Doc<'billedFeeGroups'>;
  names: Omit<NextBill['groups'][number], 'reason' | 'count' | 'amountCents'>;
  sortName: string;
  /** Empty for a camp or a training program, which has no one start date. */
  startDate: string;
}

async function namedGroup(
  ctx: Pick<QueryCtx, 'db'>,
  group: Doc<'billedFeeGroups'>,
): Promise<NamedGroup> {
  const parent = await feeGroupParent(ctx, group);
  if (parent.kind === 'season') {
    const { league, season } = parent;
    if (!season) throw new Error('No season has this id');
    if (!league) throw new Error('No league has this id');
    return {
      group,
      names: { leagueName: league.name, seasonName: season.name },
      sortName: league.sortName,
      startDate: season.startDate,
    };
  }
  const { program } = parent;
  const organization = await ctx.db.get('organizations', group.organizationId);
  if (!program) throw new Error('No program has this id');
  if (!organization) throw new Error('No organization has this id');
  const { name, sortName } = program;
  const named = { group, sortName };
  const names = { leagueName: organization.name, seasonName: name };
  if (parent.kind === 'program') {
    return { ...named, names: { ...names, programName: name }, startDate: '' };
  }
  if (!parent.tournament) throw new Error('No tournament has this id');
  const { startDate } = parent.tournament;
  return { ...named, names: { ...names, tournamentName: name }, startDate };
}

const REASON_ORDER: Record<BilledFeeReason, number> = {
  free_season: 0,
  team_only_late_addition: 1,
  shortfall: 2,
  offline: 3,
};

function byNameDateAndReason(a: NamedGroup, b: NamedGroup): number {
  return (
    compare(a.sortName, b.sortName) ||
    compare(a.startDate, b.startDate) ||
    REASON_ORDER[a.group.reason] - REASON_ORDER[b.group.reason]
  );
}

function compare(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
