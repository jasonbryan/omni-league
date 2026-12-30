import { ConvexError, v, type Infer } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import { requireOrgAdmin, requireUser } from './lib/access';
import {
  assignablePrograms,
  assignableSeasons,
  liveAssignmentIds,
  programsOfType,
  programsOffered,
  seasonIdsBeside,
  type AssignedSeason,
} from './lib/assignedPrograms';
import { authEmailOf } from './lib/authUsers';
import {
  checkInviteEmail,
  checkInviteAssignments,
  INVITE_LIFETIME_MS,
  INVITE_MESSAGES,
  INVITE_RESTORE_WINDOW_MS,
  NOTHING_OFFERED,
  type InviteInputError,
  type InviteRestoreError,
  type InviteRevokeError,
} from './lib/inviteInput';
import { findUsableInvite, pendingInviteTo } from './lib/inviteLookup';
import { insertPendingInvite, setInviteStatus } from './lib/inviteWrites';
import { generateInviteToken, hashInviteToken, timingSafeEqual } from './lib/inviteToken';
import { insertMembership, membershipByEmail, type Assignments } from './lib/memberships';
import { isOrganizationWide, staffActionFor } from './lib/permissions';
import {
  campsAndTrainings,
  COACHED_PROGRAMS_LIMIT,
  coachedProgramValidator,
  invitedProgramsOf,
  linkInvitedCoaches,
} from './lib/programCoaches';
import { roleValidator, type Role } from './lib/roles';

export const PENDING_INVITES_LIMIT = 200;

function refuse(error: InviteInputError): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...error });
}

// An action: Convex seeds the randomness of queries and mutations, which does not suit a bearer
// secret.
// eslint-disable-next-line @convex-dev/require-access-control -- an action has no database: it turns away a caller with no identity, then insertPending authorizes the caller as an admin of the organization inside the transaction that writes the invite.
export const create = action({
  args: {
    organizationId: v.id('organizations'),
    email: v.string(),
    role: roleValidator,
    leagueIds: v.array(v.id('leagues')),
    seasonIds: v.optional(v.array(v.id('seasons'))),
    programIds: v.optional(v.array(v.id('programs'))),
  },
  returns: v.object({
    inviteId: v.id('invites'),
    token: v.string(),
    expiresAt: v.number(),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{ inviteId: Id<'invites'>; token: string; expiresAt: number }> => {
    // Before any token is made; `insertPending` does the real check, as an admin.
    if (!(await ctx.auth.getUserIdentity())) throw new Error('Sign in required');
    const token = generateInviteToken();
    const tokenHash = await hashInviteToken(token);
    const { inviteId, expiresAt } = await ctx.runMutation(internal.invites.insertPending, {
      ...args,
      tokenHash,
    });
    return { inviteId, token, expiresAt };
  },
});

async function checkInviteAllowed(
  ctx: Pick<MutationCtx, 'db' | 'runQuery'>,
  args: {
    organizationId: Id<'organizations'>;
    email: string;
    role: Role;
    leagueIds: Id<'leagues'>[];
    seasonIds?: Id<'seasons'>[] | undefined;
    programIds?: Id<'programs'>[] | undefined;
  },
  invalidAssignment: () => never,
  /** For an invite that also names a coach, which may assign nothing to manage. */
  mayBeEmpty = false,
): Promise<{ email: string } & Assignments> {
  const checked = checkInviteEmail(args.email);
  if (!checked.ok) refuse(checked.error);
  const { email } = checked;

  const leagueIds = [...new Set(args.leagueIds)];
  const requestedSeasonIds = [...new Set(args.seasonIds)];
  const programIds = [...new Set(args.programIds)];
  const chosenCount = leagueIds.length + requestedSeasonIds.length + programIds.length;
  let seasonIds: Id<'seasons'>[] = [];
  if (isOrganizationWide(args.role)) {
    if (chosenCount > 0) {
      throw new Error('An owner or admin invite carries no leagues, seasons, or programs');
    }
  } else {
    // A caller that sends `programIds` offers the organization's programs, so its message names them.
    const offers =
      args.programIds !== undefined && chosenCount === 0
        ? await programsOffered(ctx, args.organizationId)
        : NOTHING_OFFERED;
    const assignmentsError = checkInviteAssignments(chosenCount, offers);
    if (assignmentsError && !mayBeEmpty) refuse(assignmentsError);
    for (const id of leagueIds) {
      const league = await ctx.db.get('leagues', id);
      if (league?.organizationId !== args.organizationId) invalidAssignment();
    }
    const seasons = await assignableSeasons(ctx, args.organizationId, requestedSeasonIds);
    if (seasons.length !== requestedSeasonIds.length) invalidAssignment();
    seasonIds = seasonIdsBeside(leagueIds, seasons);
    const programs = await assignablePrograms(ctx, args.organizationId, programIds);
    if (programs.length !== programIds.length) invalidAssignment();
  }

  if (await membershipByEmail(ctx, args.organizationId, email)) {
    refuse({
      field: 'email',
      code: 'alreadyMember',
      message: INVITE_MESSAGES.alreadyMember(email),
    });
  }
  if (await pendingInviteTo(ctx, args.organizationId, email)) {
    refuse({
      field: 'email',
      code: 'alreadyInvited',
      message: INVITE_MESSAGES.alreadyInvited(email),
    });
  }
  return { email, leagueIds, seasonIds, programIds };
}

export const insertPending = internalMutation({
  args: {
    organizationId: v.id('organizations'),
    email: v.string(),
    role: roleValidator,
    leagueIds: v.array(v.id('leagues')),
    seasonIds: v.optional(v.array(v.id('seasons'))),
    programIds: v.optional(v.array(v.id('programs'))),
    tokenHash: v.string(),
  },
  returns: v.object({ inviteId: v.id('invites'), expiresAt: v.number() }),
  handler: async (ctx, args) => {
    await requireOrgAdmin(ctx, args.organizationId, staffActionFor(args.role));
    const { email, leagueIds, seasonIds, programIds } = await checkInviteAllowed(ctx, args, () => {
      throw new Error('Not allowed');
    });

    const expiresAt = Date.now() + INVITE_LIFETIME_MS;
    const inviteId = await insertPendingInvite(ctx, {
      organizationId: args.organizationId,
      email,
      role: args.role,
      leagueIds,
      ...(seasonIds.length > 0 && { seasonIds }),
      ...(programIds.length > 0 && { programIds }),
      tokenHash: args.tokenHash,
      expiresAt,
    });
    return { inviteId, expiresAt };
  },
});

export const revoke = mutation({
  args: { inviteId: v.id('invites') },
  returns: v.null(),
  handler: async (ctx, { inviteId }) => {
    // Signed-in first, so an unknown id and another organization's invite look alike.
    await requireUser(ctx);
    const invite = await ctx.db.get('invites', inviteId);
    if (!invite) throw new Error('Not allowed');
    await requireOrgAdmin(ctx, invite.organizationId, staffActionFor(invite.role));
    if (invite.status !== 'pending') {
      throw new ConvexError({
        code: 'notPending',
        message: INVITE_MESSAGES.revokeNotPending,
      } satisfies InviteRevokeError);
    }
    await setInviteStatus(ctx, inviteId, { status: 'revoked', revokedAt: Date.now() });
    return null;
  },
});

export const restore = mutation({
  args: { inviteId: v.id('invites') },
  returns: v.null(),
  handler: async (ctx, { inviteId }) => {
    await requireUser(ctx);
    const invite = await ctx.db.get('invites', inviteId);
    if (!invite) throw new Error('Not allowed');
    await requireOrgAdmin(ctx, invite.organizationId, staffActionFor(invite.role));
    if (invite.status !== 'revoked') {
      throw new ConvexError({
        code: 'notRevoked',
        message: INVITE_MESSAGES.restoreNotRevoked,
      } satisfies InviteRestoreError);
    }
    if (invite.revokedAt === undefined) throw new Error('A revoked invite has no revokedAt');
    const now = Date.now();
    if (now - invite.revokedAt > INVITE_RESTORE_WINDOW_MS) {
      throw new ConvexError({
        code: 'windowPassed',
        message: INVITE_MESSAGES.restoreWindowPassed,
      } satisfies InviteRestoreError);
    }
    if (invite.expiresAt <= now) {
      throw new ConvexError({
        code: 'expired',
        message: INVITE_MESSAGES.restoreExpired,
      } satisfies InviteRestoreError);
    }
    const refuseAsGone = (): never => {
      throw new ConvexError({
        code: 'leaguesGone',
        message: INVITE_MESSAGES.restoreLeaguesGone,
      } satisfies InviteRestoreError);
    };
    const isCoach = (await invitedProgramsOf(ctx, invite, COACHED_PROGRAMS_LIMIT)).length > 0;
    if (!isOrganizationWide(invite.role) && !isCoach) {
      const live = await liveAssignmentIds(ctx, invite.organizationId, invite);
      if (live.size === 0) refuseAsGone();
    }
    await checkInviteAllowed(ctx, invite, refuseAsGone, isCoach);
    await setInviteStatus(ctx, inviteId, { status: 'pending', revokedAt: undefined });
    return null;
  },
});

export const pendingCount = query({
  args: { organizationId: v.id('organizations') },
  returns: v.number(),
  handler: async (ctx, { organizationId }) => {
    await requireOrgAdmin(ctx, organizationId, 'manageStaff');
    const organization = await ctx.db.get('organizations', organizationId);
    return organization?.pendingInviteCount ?? 0;
  },
});

async function coachedBy(ctx: Pick<QueryCtx, 'db'>, invite: Doc<'invites'>) {
  return campsAndTrainings(await invitedProgramsOf(ctx, invite, COACHED_PROGRAMS_LIMIT));
}

const namedSeasonValidator = v.object({ name: v.string(), leagueName: v.string() });

const seasonNames = ({ season, league }: AssignedSeason) => ({
  name: season.name,
  leagueName: league.name,
});

export const listPending = query({
  args: { organizationId: v.id('organizations') },
  returns: v.array(
    v.object({
      inviteId: v.id('invites'),
      email: v.string(),
      role: roleValidator,
      leagueNames: v.array(v.string()),
      seasons: v.optional(v.array(namedSeasonValidator)),
      tournamentNames: v.optional(v.array(v.string())),
      campNames: v.optional(v.array(v.string())),
      trainingNames: v.optional(v.array(v.string())),
      /** The camps and training programs the person is invited to coach. */
      coaches: v.optional(v.array(coachedProgramValidator)),
      expiresAt: v.number(),
    }),
  ),
  handler: async (ctx, { organizationId }) => {
    await requireOrgAdmin(ctx, organizationId, 'manageStaff');
    const invites: Doc<'invites'>[] = await ctx.db
      .query('invites')
      .withIndex('by_organizationId_and_status', (q) =>
        q.eq('organizationId', organizationId).eq('status', 'pending'),
      )
      .take(PENDING_INVITES_LIMIT);
    const names = new Map<Id<'leagues'>, string | null>();
    const nameOf = async (id: Id<'leagues'>): Promise<string | null> => {
      if (!names.has(id)) {
        const league = await ctx.db.get('leagues', id);
        names.set(id, league?.organizationId === organizationId ? league.name : null);
      }
      return names.get(id) ?? null;
    };
    const rows = [];
    for (const invite of invites) {
      const leagueNames: string[] = [];
      for (const id of invite.leagueIds) {
        const name = await nameOf(id);
        if (name !== null) leagueNames.push(name);
      }
      const seasons = await assignableSeasons(ctx, organizationId, invite.seasonIds);
      const programs = await assignablePrograms(ctx, organizationId, invite.programIds);
      const tournamentNames = programsOfType(programs, 'tournament').map(({ name }) => name);
      const campNames = programsOfType(programs, 'camp').map(({ name }) => name);
      const trainingNames = programsOfType(programs, 'training').map(({ name }) => name);
      const coaches = await coachedBy(ctx, invite);
      rows.push({
        inviteId: invite._id,
        email: invite.email,
        role: invite.role,
        leagueNames,
        ...(seasons.length > 0 && { seasons: seasons.map(seasonNames) }),
        ...(tournamentNames.length > 0 && { tournamentNames }),
        ...(campNames.length > 0 && { campNames }),
        ...(trainingNames.length > 0 && { trainingNames }),
        ...(coaches.length > 0 && { coaches }),
        expiresAt: invite.expiresAt,
      });
    }
    return rows;
  },
});

// Never the address, an id, or the hash.
const inviteSummaryFields = {
  organizationName: v.string(),
  role: roleValidator,
  leagueNames: v.array(v.string()),
  seasons: v.optional(v.array(namedSeasonValidator)),
  tournamentNames: v.optional(v.array(v.string())),
  campNames: v.optional(v.array(v.string())),
  trainingNames: v.optional(v.array(v.string())),
};

// `invalid` does not tell an unknown, revoked, expired, or accepted token apart.
export type AcceptRefusal = 'invalid' | 'emailMismatch' | 'alreadyMember';

function refuseAccept(code: AcceptRefusal): never {
  throw new ConvexError({ code });
}

async function summarise(
  ctx: Pick<QueryCtx, 'db'>,
  invite: Doc<'invites'>,
): Promise<{
  organizationName: string;
  organizationSlug: string;
  leagueIds: Id<'leagues'>[];
  leagueNames: string[];
  leagues: { name: string; slug: string }[];
  seasons: AssignedSeason[];
  programIds: Id<'programs'>[];
  tournaments: { name: string; slug: string }[];
  camps: { name: string; slug: string }[];
  trainings: { name: string; slug: string }[];
  coaches: Infer<typeof coachedProgramValidator>[];
}> {
  const organization = await ctx.db.get('organizations', invite.organizationId);
  const leagueIds: Id<'leagues'>[] = [];
  const leagueNames: string[] = [];
  const leagues: { name: string; slug: string }[] = [];
  for (const id of invite.leagueIds) {
    const league = await ctx.db.get('leagues', id);
    if (league?.organizationId === invite.organizationId) {
      leagueIds.push(id);
      leagueNames.push(league.name);
      leagues.push({ name: league.name, slug: league.slug });
    }
  }
  const seasons = await assignableSeasons(ctx, invite.organizationId, invite.seasonIds);
  const programs = await assignablePrograms(ctx, invite.organizationId, invite.programIds);
  return {
    organizationName: organization?.name ?? '',
    organizationSlug: organization?.slug ?? '',
    leagueIds,
    leagueNames,
    leagues,
    seasons,
    programIds: programs.map((program) => program._id),
    tournaments: programsOfType(programs, 'tournament').map(({ name, slug }) => ({ name, slug })),
    camps: programsOfType(programs, 'camp').map(({ name, slug }) => ({ name, slug })),
    trainings: programsOfType(programs, 'training').map(({ name, slug }) => ({ name, slug })),
    coaches: await coachedBy(ctx, invite),
  };
}

/** Everything that a manager or coach was invited for has gone since. */
const nothingLeft = (
  { role }: Doc<'invites'>,
  { leagueIds, seasons, programIds, coaches }: Awaited<ReturnType<typeof summarise>>,
): boolean =>
  !isOrganizationWide(role) &&
  leagueIds.length + seasons.length + programIds.length + coaches.length === 0;

// All unusable tokens answer alike, so the answer says nothing about which.
// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public (convex.md, Functions): the visitor has no account yet, the argument is a 256-bit bearer token that is hashed and looked up, and the answer holds no address, id, or hash.
export const getByToken = query({
  args: { token: v.string() },
  returns: v.union(
    v.object({
      status: v.literal('valid'),
      ...inviteSummaryFields,
      coaches: v.optional(v.array(coachedProgramValidator.omit('slug'))),
      expiresAt: v.number(),
    }),
    v.object({ status: v.literal('invalid') }),
  ),
  handler: async (ctx, { token }) => {
    const invite = await findUsableInvite(ctx, token, Date.now());
    if (!invite) return { status: 'invalid' as const };
    const summary = await summarise(ctx, invite);
    if (nothingLeft(invite, summary)) return { status: 'invalid' as const };
    const { organizationName, leagueNames, seasons, tournaments, camps, trainings, coaches } =
      summary;
    return {
      status: 'valid' as const,
      organizationName,
      role: invite.role,
      leagueNames,
      ...(seasons.length > 0 && { seasons: seasons.map(seasonNames) }),
      ...(tournaments.length > 0 && { tournamentNames: tournaments.map(({ name }) => name) }),
      ...(camps.length > 0 && { campNames: camps.map(({ name }) => name) }),
      ...(trainings.length > 0 && { trainingNames: trainings.map(({ name }) => name) }),
      ...(coaches.length > 0 && { coaches: coaches.map(({ type, name }) => ({ type, name })) }),
      expiresAt: invite.expiresAt,
    };
  },
});

export const accept = mutation({
  args: { token: v.string() },
  returns: v.object({
    ...inviteSummaryFields,
    organizationSlug: v.string(),
    leagues: v.array(v.object({ name: v.string(), slug: v.string() })),
    seasons: v.optional(
      v.array(
        v.object({ ...namedSeasonValidator.fields, slug: v.string(), leagueSlug: v.string() }),
      ),
    ),
    tournaments: v.optional(v.array(v.object({ name: v.string(), slug: v.string() }))),
    camps: v.optional(v.array(v.object({ name: v.string(), slug: v.string() }))),
    trainings: v.optional(v.array(v.object({ name: v.string(), slug: v.string() }))),
    coaches: v.optional(v.array(coachedProgramValidator)),
  }),
  handler: async (ctx, { token }) => {
    const user = await requireUser(ctx);
    const invite = await findUsableInvite(ctx, token, Date.now());
    if (!invite) refuseAccept('invalid');

    const accountEmail = (await authEmailOf(ctx, user.authUserId)) ?? '';
    if (accountEmail === '' || !timingSafeEqual(accountEmail, invite.email)) {
      refuseAccept('emailMismatch');
    }

    const existing = await ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) =>
        q.eq('userId', user._id).eq('organizationId', invite.organizationId),
      )
      .unique();
    if (existing) refuseAccept('alreadyMember');

    const summary = await summarise(ctx, invite);
    if (nothingLeft(invite, summary)) refuseAccept('invalid');
    const {
      organizationName,
      organizationSlug,
      leagueIds,
      leagueNames,
      leagues,
      seasons,
      programIds,
      tournaments,
      camps,
      trainings,
      coaches,
    } = summary;
    await insertMembership(
      ctx,
      user._id,
      invite.organizationId,
      invite.role,
      isOrganizationWide(invite.role)
        ? {}
        : { leagueIds, seasonIds: seasons.map(({ season }) => season._id), programIds },
    );
    await linkInvitedCoaches(ctx, invite._id, user._id);
    await setInviteStatus(ctx, invite._id, { status: 'accepted' });
    return {
      organizationName,
      organizationSlug,
      role: invite.role,
      leagueNames,
      leagues,
      ...(seasons.length > 0 && {
        seasons: seasons.map(({ season, league }) => ({
          ...seasonNames({ season, league }),
          slug: season.slug,
          leagueSlug: league.slug,
        })),
      }),
      ...(tournaments.length > 0 && {
        tournamentNames: tournaments.map(({ name }) => name),
        tournaments,
      }),
      ...(camps.length > 0 && { campNames: camps.map(({ name }) => name), camps }),
      ...(trainings.length > 0 && {
        trainingNames: trainings.map(({ name }) => name),
        trainings,
      }),
      ...(coaches.length > 0 && { coaches }),
    };
  },
});
