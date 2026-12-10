import { ConvexError, v } from 'convex/values';
import type { Id } from './_generated/dataModel';
import { mutation, query } from './_generated/server';
import { requireOrgAdmin, requireUser } from './lib/access';
import { assignablePrograms, programsOfType, programsOffered } from './lib/assignedPrograms';
import { authEmailsOf } from './lib/authUsers';
import { checkInviteAssignments } from './lib/inviteInput';
import { updateMembershipRole } from './lib/memberships';
import type { RoleChangeError, RoleChangeRefusal } from './lib/roleChange';
import { roleValidator } from './lib/roles';

export const MEMBERS_LIMIT = 200;

export const staffCount = query({
  args: { organizationId: v.id('organizations') },
  returns: v.number(),
  handler: async (ctx, { organizationId }) => {
    await requireOrgAdmin(ctx, organizationId);
    const organization = await ctx.db.get('organizations', organizationId);
    return organization?.staffCount ?? 0;
  },
});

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
      isYou: v.boolean(),
    }),
  ),
  handler: async (ctx, { organizationId }) => {
    const { user: caller } = await requireOrgAdmin(ctx, organizationId);
    const memberships = await ctx.db
      .query('memberships')
      .withIndex('by_organizationId', (q) => q.eq('organizationId', organizationId))
      .take(MEMBERS_LIMIT);
    const names = new Map<Id<'leagues'>, string | null>();
    const nameOf = async (id: Id<'leagues'>): Promise<string | null> => {
      if (!names.has(id)) {
        const league = await ctx.db.get('leagues', id);
        names.set(id, league?.organizationId === organizationId ? league.name : null);
      }
      return names.get(id) ?? null;
    };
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
      const leagueNames: string[] = [];
      const leagueIds: Id<'leagues'>[] = [];
      for (const id of membership.leagueIds) {
        const name = await nameOf(id);
        if (name === null) continue;
        leagueNames.push(name);
        leagueIds.push(id);
      }
      const programs = await assignablePrograms(ctx, organizationId, membership.programIds);
      const programIds = programs.map(({ _id }) => _id);
      const tournamentNames = programsOfType(programs, 'tournament').map(({ name }) => name);
      const campNames = programsOfType(programs, 'camp').map(({ name }) => name);
      const trainingNames = programsOfType(programs, 'training').map(({ name }) => name);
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
        isYou: user._id === caller._id,
      });
    }
    return rows.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  },
});

function refuseRoleChange(code: RoleChangeRefusal): never {
  throw new ConvexError({ code } satisfies RoleChangeError);
}

export const setRole = mutation({
  args: {
    membershipId: v.id('memberships'),
    fromRole: roleValidator,
    role: roleValidator,
    leagueIds: v.array(v.id('leagues')),
    programIds: v.array(v.id('programs')),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    // Signed-in first, so an unknown id and another organization's membership look alike.
    await requireUser(ctx);
    const membership = await ctx.db.get('memberships', args.membershipId);
    if (!membership) throw new Error('Not allowed');
    const { organizationId } = membership;
    const { membership: callerMembership } = await requireOrgAdmin(ctx, organizationId);
    // The caller stays an org admin, so no role change leaves an organization without one.
    if (membership._id === callerMembership._id) refuseRoleChange('ownRole');
    if (membership.role !== args.fromRole) refuseRoleChange('roleChanged');

    const leagueIds = [...new Set(args.leagueIds)];
    const programIds = [...new Set(args.programIds)];
    if (args.role === 'orgAdmin') {
      if (leagueIds.length > 0 || programIds.length > 0) {
        throw new Error('An org admin carries no leagues or programs');
      }
    } else {
      if (leagueIds.length + programIds.length === 0) {
        const offers = await programsOffered(ctx, organizationId);
        const empty = checkInviteAssignments(0, 0, offers);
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

    await updateMembershipRole(ctx, membership, args.role, leagueIds, programIds);
    return null;
  },
});
