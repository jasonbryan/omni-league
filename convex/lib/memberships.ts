import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Role } from './roles';
import { BACKFILL_SCAN_LIMIT } from './tenantWrites';

// Every writer of `memberships` rows goes through here, so `organizations.staffCount` stays equal to their count; a new writer does too.

const USER_MEMBERSHIPS_BATCH = 100;

export async function recountMemberships(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
): Promise<number> {
  const rows = await ctx.db
    .query('memberships')
    .withIndex('by_organizationId', (q) => q.eq('organizationId', organizationId))
    .take(BACKFILL_SCAN_LIMIT);
  return rows.length;
}

async function changeStaffCount(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
  change: 1 | -1,
): Promise<void> {
  const organization = await ctx.db.get('organizations', organizationId);
  // A gone organization has no counter, and a throw would roll back the account deletion that reached here.
  if (!organization) return;
  await ctx.db.patch('organizations', organizationId, {
    staffCount: Math.max(0, organization.staffCount + change),
  });
}

export async function insertMembership(
  ctx: Pick<MutationCtx, 'db'>,
  userId: Id<'users'>,
  organizationId: Id<'organizations'>,
  role: Role,
  leagueIds: Id<'leagues'>[] = [],
  programIds: Id<'programs'>[] = [],
): Promise<Id<'memberships'>> {
  const membershipId = await ctx.db.insert('memberships', {
    userId,
    organizationId,
    role,
    leagueIds,
    ...(programIds.length > 0 && { programIds }),
  });
  await changeStaffCount(ctx, organizationId, 1);
  return membershipId;
}

export async function insertOrgAdminMembership(
  ctx: MutationCtx,
  userId: Id<'users'>,
  organizationId: Id<'organizations'>,
): Promise<Id<'memberships'>> {
  return insertMembership(ctx, userId, organizationId, 'orgAdmin');
}

// An empty `programIds` is left out, as `insertMembership` leaves it, so a changed membership matches an invited one.
export async function updateMembershipRole(
  ctx: Pick<MutationCtx, 'db'>,
  membership: Doc<'memberships'>,
  role: Role,
  leagueIds: Id<'leagues'>[],
  programIds: Id<'programs'>[],
): Promise<void> {
  const organizer = role === 'leagueOrganizer';
  await ctx.db.patch('memberships', membership._id, {
    role,
    leagueIds: organizer ? leagueIds : [],
    programIds: organizer && programIds.length > 0 ? programIds : undefined,
  });
}

export async function deleteMembership(
  ctx: Pick<MutationCtx, 'db'>,
  membership: Doc<'memberships'>,
): Promise<void> {
  await ctx.db.delete('memberships', membership._id);
  await changeStaffCount(ctx, membership.organizationId, -1);
}

export async function deleteUserMemberships(
  ctx: Pick<MutationCtx, 'db'>,
  userId: Id<'users'>,
): Promise<void> {
  for (;;) {
    const batch = await ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) => q.eq('userId', userId))
      .take(USER_MEMBERSHIPS_BATCH);
    for (const membership of batch) await deleteMembership(ctx, membership);
    if (batch.length < USER_MEMBERSHIPS_BATCH) return;
  }
}
