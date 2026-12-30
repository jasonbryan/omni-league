import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, mutation, query, type MutationCtx } from './_generated/server';
import { membershipOf, requireOrgAdmin, requireUser } from './lib/access';
import {
  assignableLeagues,
  assignablePrograms,
  liveAssignmentIds,
  programsOfType,
  programsOffered,
} from './lib/assignedPrograms';
import { authEmailsOf } from './lib/authUsers';
import { checkInviteAssignments } from './lib/inviteInput';
import { deleteMembership, updateMembershipRole } from './lib/memberships';
import {
  campsAndTrainings,
  COACHED_PROGRAMS_LIMIT,
  coachedProgramsOf,
  coachedProgramValidator,
  unlinkStaffCoaches,
} from './lib/programCoaches';
import { isOrganizationWide, staffActionFor } from './lib/permissions';
import type { RoleChangeError, RoleChangeRefusal } from './lib/roleChange';
import { roleValidator, type Role } from './lib/roles';

export const MEMBERS_LIMIT = 200;

export const staffCount = query({
  args: { organizationId: v.id('organizations') },
  returns: v.number(),
  handler: async (ctx, { organizationId }) => {
    await requireOrgAdmin(ctx, organizationId, 'manageStaff');
    const organization = await ctx.db.get('organizations', organizationId);
    return organization?.staffCount ?? 0;
  },
});

function sameIds(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id));
}

export const listForOrganization = query({
  args: { organizationId: v.id('organizations') },
  returns: v.array(
    v.object({
      membershipId: v.id('memberships'),
      name: v.string(),
      email: v.string(),
      role: roleValidator,
      leagueNames: v.array(v.string()),
      leagueIds: v.optional(v.array(v.id('leagues'))),
      programIds: v.optional(v.array(v.id('programs'))),
      tournamentNames: v.optional(v.array(v.string())),
      campNames: v.optional(v.array(v.string())),
      trainingNames: v.optional(v.array(v.string())),
      /** The camps and training programs they coach. An owner or admin can be a coach too. */
      coaches: v.optional(v.array(coachedProgramValidator)),
      isYou: v.boolean(),
    }),
  ),
  handler: async (ctx, { organizationId }) => {
    const { user: caller } = await requireOrgAdmin(ctx, organizationId, 'manageStaff');
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_organizationId', (q) => q.eq('organizationId', organizationId))
      .take(MEMBERS_LIMIT);
    const users = await Promise.all(
      memberships.map((membership) => ctx.db.get('users', membership.userId)),
    );
    const emails = await authEmailsOf(
      ctx,
      users.flatMap((user) => (user ? [user.authUserId] : [])),
    );
    const rows = [];
    for (const [index, membership] of memberships.entries()) {
      const user = users[index];
      if (!user) continue;
      const leagues = await assignableLeagues(ctx, organizationId, membership.leagueIds);
      const leagueNames = leagues.map(({ name }) => name);
      const leagueIds = leagues.map(({ leagueId }) => leagueId);
      const programs = await assignablePrograms(ctx, organizationId, membership.programIds);
      const programIds = programs.map(({ _id }) => _id);
      const tournamentNames = programsOfType(programs, 'tournament').map(({ name }) => name);
      const campNames = programsOfType(programs, 'camp').map(({ name }) => name);
      const trainingNames = programsOfType(programs, 'training').map(({ name }) => name);
      const coaches = campsAndTrainings(
        await coachedProgramsOf(ctx, membership.userId, organizationId, COACHED_PROGRAMS_LIMIT),
      );
      rows.push({
        membershipId: membership._id,
        name: user.name,
        email: emails.get(user.authUserId) ?? '',
        role: membership.role,
        leagueNames,
        ...(leagueIds.length > 0 && { leagueIds }),
        ...(programIds.length > 0 && { programIds }),
        ...(tournamentNames.length > 0 && { tournamentNames }),
        ...(campNames.length > 0 && { campNames }),
        ...(trainingNames.length > 0 && { trainingNames }),
        ...(coaches.length > 0 && { coaches }),
        isYou: user._id === caller._id,
      });
    }
    return rows.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  },
});

function refuseRoleChange(code: RoleChangeRefusal): never {
  throw new ConvexError({ code } satisfies RoleChangeError);
}

/** The membership of someone else, still in the role the page read, once the caller may take that role away and give `toRoles`. */
async function requireChangeableMembership(
  ctx: MutationCtx,
  membershipId: Id<'memberships'>,
  fromRole: Role,
  ...toRoles: Role[]
): Promise<Doc<'memberships'>> {
  // Signed-in first, so an unknown id and another organization's membership look alike.
  await requireUser(ctx);
  const membership = await ctx.db.get('memberships', membershipId);
  if (!membership) throw new Error('Not allowed');
  const { membership: callerMembership } = await requireOrgAdmin(
    ctx,
    membership.organizationId,
    staffActionFor(membership.role, ...toRoles),
  );
  // An owner who changes or removes another stays one, so neither leaves an organization without an owner.
  if (membership._id === callerMembership._id) refuseRoleChange('ownRole');
  if (membership.role !== fromRole) refuseRoleChange('roleChanged');
  return membership;
}

export const setRole = mutation({
  args: {
    membershipId: v.id('memberships'),
    fromRole: roleValidator,
    role: roleValidator,
    leagueIds: v.array(v.id('leagues')),
    programIds: v.array(v.id('programs')),
    fromAssignments: v.optional(
      v.object({
        leagueIds: v.array(v.id('leagues')),
        programIds: v.array(v.id('programs')),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const membership = await requireChangeableMembership(
      ctx,
      args.membershipId,
      args.fromRole,
      args.role,
    );
    const { organizationId } = membership;
    // With the role unchanged, only the assignments show that someone else saved since the page read them.
    if (args.fromAssignments) {
      const stored = await liveAssignmentIds(ctx, organizationId, membership);
      const read = await liveAssignmentIds(ctx, organizationId, args.fromAssignments);
      if (!sameIds(stored, read)) refuseRoleChange('assignmentsChanged');
    }

    const leagueIds = [...new Set(args.leagueIds)];
    const programIds = [...new Set(args.programIds)];
    const chosenCount = leagueIds.length + programIds.length;
    if (isOrganizationWide(args.role)) {
      if (chosenCount > 0) {
        throw new Error('An owner or admin carries no leagues or programs');
      }
    } else {
      // A coach stays on the staff with nothing to manage.
      const isCoach =
        (await coachedProgramsOf(ctx, membership.userId, organizationId, 1)).length > 0;
      if (chosenCount === 0 && !isCoach) {
        const offers = await programsOffered(ctx, organizationId);
        const empty = checkInviteAssignments(0, offers);
        // Spread: `ConvexError` data must be a plain object value, which an interface is not.
        if (empty) throw new ConvexError({ ...empty });
      }
      for (const id of leagueIds) {
        const league = await ctx.db.get('leagues', id);
        if (league?.organizationId !== organizationId) refuseRoleChange('assignmentGone');
      }
      const programs = await assignablePrograms(ctx, organizationId, programIds);
      if (programs.length !== programIds.length) refuseRoleChange('assignmentGone');
    }

    await updateMembershipRole(ctx, membership, args.role, { leagueIds, programIds });
    return null;
  },
});

/** Ends someone's access to the organization. Their name stays on what they coach, and nothing else of theirs changes. */
export const remove = mutation({
  args: { membershipId: v.id('memberships'), fromRole: roleValidator },
  returns: v.null(),
  handler: async (ctx, { membershipId, fromRole }) => {
    const membership = await requireChangeableMembership(ctx, membershipId, fromRole);
    await deleteMembership(ctx, membership);
    await unlinkStaffCoaches(ctx, membership);
    return null;
  },
});

/** For the platform's owner, from the Convex dashboard: names an owner for an organization that has none (`organization_without_owner` in the logs). */
export const appointOwner = internalMutation({
  args: { organizationId: v.id('organizations'), userId: v.id('users') },
  returns: v.null(),
  handler: async (ctx, { organizationId, userId }) => {
    const membership = await membershipOf(ctx, userId, organizationId);
    if (!membership) throw new Error('Only a member of the organization can become its owner');
    await updateMembershipRole(ctx, membership, 'owner');
    return null;
  },
});
