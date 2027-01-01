import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { authUserIdByEmail } from './authUsers';
import type { Role } from './roles';
import { BACKFILL_SCAN_LIMIT } from './tenantWrites';

const USER_MEMBERSHIPS_BATCH = 100;

export interface Assignments {
  leagueIds: Id<'leagues'>[];
  programIds: Id<'programs'>[];
}

const NOTHING_ASSIGNED: Assignments = { leagueIds: [], programIds: [] };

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
  { leagueIds = [], programIds = [] }: Partial<Assignments> = {},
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

export async function insertOwnerMembership(
  ctx: MutationCtx,
  userId: Id<'users'>,
  organizationId: Id<'organizations'>,
): Promise<Id<'memberships'>> {
  return insertMembership(ctx, userId, organizationId, 'owner');
}

export async function updateMembershipRole(
  ctx: Pick<MutationCtx, 'db'>,
  membership: Doc<'memberships'>,
  role: Role,
  { leagueIds, programIds }: Assignments = NOTHING_ASSIGNED,
): Promise<void> {
  const assigned = role === 'assigned';
  await ctx.db.patch('memberships', membership._id, {
    role,
    leagueIds: assigned ? leagueIds : [],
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
