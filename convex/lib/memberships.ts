import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { authUserIdByEmail } from './authUsers';
import type { Role } from './roles';
import { BACKFILL_SCAN_LIMIT } from './tenantWrites';

// Every writer of `memberships` rows goes through here, so `organizations.staffCount` stays equal to their count; a new writer does too.

const USER_MEMBERSHIPS_BATCH = 100;

export interface Assignments {
  leagueIds: Id<'leagues'>[];
  seasonIds: Id<'seasons'>[];
  programIds: Id<'programs'>[];
}

const NOTHING_ASSIGNED: Assignments = { leagueIds: [], seasonIds: [], programIds: [] };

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

/** The membership of the account with this address, which must be normalised first. */
export async function membershipByEmail(
  ctx: Pick<QueryCtx, 'db' | 'runQuery'>,
  organizationId: Id<'organizations'>,
  email: string,
): Promise<Doc<'memberships'> | null> {
  const authUserId = await authUserIdByEmail(ctx, email);
  if (authUserId === null) return null;
  const user = await ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
  return (
    user &&
    ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) =>
        q.eq('userId', user._id).eq('organizationId', organizationId),
      )
      .unique()
  );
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
  { leagueIds = [], seasonIds = [], programIds = [] }: Partial<Assignments> = {},
): Promise<Id<'memberships'>> {
  const membershipId = await ctx.db.insert('memberships', {
    userId,
    organizationId,
    role,
    leagueIds,
    ...(seasonIds.length > 0 && { seasonIds }),
    ...(programIds.length > 0 && { programIds }),
  });
  await changeStaffCount(ctx, organizationId, 1);
  return membershipId;
}

/** For whoever creates the organization. */
export async function insertOwnerMembership(
  ctx: MutationCtx,
  userId: Id<'users'>,
  organizationId: Id<'organizations'>,
): Promise<Id<'memberships'>> {
  return insertMembership(ctx, userId, organizationId, 'owner');
}

// An empty `seasonIds` or `programIds` is left out, as `insertMembership` leaves it, so a changed membership matches an invited one.
export async function updateMembershipRole(
  ctx: Pick<MutationCtx, 'db'>,
  membership: Doc<'memberships'>,
  role: Role,
  { leagueIds, seasonIds, programIds }: Assignments = NOTHING_ASSIGNED,
): Promise<void> {
  const assigned = role === 'assigned';
  await ctx.db.patch('memberships', membership._id, {
    role,
    leagueIds: assigned ? leagueIds : [],
    seasonIds: assigned && seasonIds.length > 0 ? seasonIds : undefined,
    programIds: assigned && programIds.length > 0 ? programIds : undefined,
  });
}

export async function deleteMembership(
  ctx: Pick<MutationCtx, 'db'>,
  membership: Doc<'memberships'>,
): Promise<void> {
  await ctx.db.delete('memberships', membership._id);
  await changeStaffCount(ctx, membership.organizationId, -1);
}

async function firstMembershipWithRole(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
  role: Role,
): Promise<Doc<'memberships'> | null> {
  return ctx.db
    .query('memberships')
    .withIndex('by_organizationId_and_role', (q) =>
      q.eq('organizationId', organizationId).eq('role', role),
    )
    .first();
}

/** Never throws, because a throw would roll back the account deletion that reached here. A manager is not promoted, because that would show them payments. */
async function replaceLastOwner(
  ctx: Pick<MutationCtx, 'db'>,
  organizationId: Id<'organizations'>,
): Promise<void> {
  if (await firstMembershipWithRole(ctx, organizationId, 'owner')) return;
  const oldestAdmin = await firstMembershipWithRole(ctx, organizationId, 'admin');
  if (oldestAdmin) await updateMembershipRole(ctx, oldestAdmin, 'owner');
  else console.error(`organization_without_owner organization=${organizationId}`);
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
    for (const membership of batch) {
      await deleteMembership(ctx, membership);
      if (membership.role === 'owner') await replaceLastOwner(ctx, membership.organizationId);
    }
    if (batch.length < USER_MEMBERSHIPS_BATCH) return;
  }
}
