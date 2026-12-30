import { ConvexError, v, type Infer } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  internalMutation,
  mutation,
  query,
  type ActionCtx,
  type QueryCtx,
} from './_generated/server';
import { requireCoachEditor, requireCoachesEditor, requireProgramReader } from './lib/access';
import { requireNotArchived } from './lib/archived';
import { authEmailsOf } from './lib/authUsers';
import {
  coachGrantValidator,
  coachKeepsValidator,
  coachStanding,
  endCoachAccess,
  grantCoachAccess,
  type CoachGrant,
} from './lib/coachAccess';
import {
  checkCoachName,
  checkNewCoach,
  COACH_HAS_ACCESS,
  COACH_INVITED,
  LAST_COACH_MESSAGE,
  minimumCoaches,
  type CoachInputError,
} from './lib/coachInput';
import { generateInviteToken, hashInviteToken } from './lib/inviteToken';
import { mayInOrganization } from './lib/permissions';
import {
  coachesOf,
  coachNamesOf,
  insertCoach,
  linkCoach,
  restoreCoach,
} from './lib/programCoaches';

function refuse(error: CoachInputError): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...error });
}

type CoachRow = Infer<typeof coachRowValidator>;

const coachRowValidator = v.object({
  programCoachId: v.id('programCoaches'),
  name: v.string(),
  /** Set for a coach who can sign in and see the program, and only for a caller who chooses the coaches. `keeps` is what is left when they stop coaching it. */
  access: v.optional(v.object({ email: v.string(), keeps: coachKeepsValidator })),
  /** Set, for the same callers, for a coach whose invite is pending, an expired one included. */
  invite: v.optional(
    v.object({ email: v.string(), expiresAt: v.number(), keeps: coachKeepsValidator }),
  ),
});

/** The coaches with what gives each access, for the owners and admins. */
async function withStandings(
  ctx: Pick<QueryCtx, 'db' | 'runQuery'>,
  coaches: readonly Doc<'programCoaches'>[],
): Promise<CoachRow[]> {
  const standings = await Promise.all(coaches.map((coach) => coachStanding(ctx, coach)));
  const users = await Promise.all(
    coaches.map(async ({ userId }) => (userId ? ctx.db.get('users', userId) : null)),
  );
  const emails = await authEmailsOf(
    ctx,
    users.flatMap((user) => (user ? [user.authUserId] : [])),
  );
  return coaches.map(({ _id: programCoachId, name }, index) => {
    const standing = standings[index];
    if (!standing) return { programCoachId, name };
    const { keeps } = standing;
    if (standing.kind === 'invite') {
      const { email, expiresAt } = standing.held;
      return { programCoachId, name, invite: { email, expiresAt, keeps } };
    }
    const email = emails.get(users[index]?.authUserId ?? '') ?? '';
    return { programCoachId, name, access: { email, keeps } };
  });
}

export const listForManagement = query({
  args: { programId: v.id('programs') },
  returns: v.array(coachRowValidator),
  handler: async (ctx, { programId }): Promise<CoachRow[]> => {
    const { membership, program } = await requireProgramReader(ctx, programId);
    const coaches = await coachesOf(ctx, program._id);
    return mayInOrganization(membership.role, 'manageStaff')
      ? withStandings(ctx, coaches)
      : coaches.map(({ _id, name }) => ({ programCoachId: _id, name }));
  },
});

const grantWithTokenValidator = v.union(
  v.object({ kind: v.literal('linked') }),
  v.object({ kind: v.literal('addedToInvite'), email: v.string(), expiresAt: v.number() }),
  v.object({
    kind: v.literal('invited'),
    email: v.string(),
    expiresAt: v.number(),
    /** Answered once, and never stored. */
    token: v.string(),
  }),
);
type GrantWithToken = Infer<typeof grantWithTokenValidator>;

/** In an action, because Convex seeds the randomness of queries and mutations, which does not suit a bearer secret. */
async function newInviteToken(ctx: ActionCtx): Promise<{ token: string; tokenHash: string }> {
  // Before any token is made; the mutation does the real check, as an owner or admin.
  if (!(await ctx.auth.getUserIdentity())) throw new Error('Sign in required');
  const token = generateInviteToken();
  return { token, tokenHash: await hashInviteToken(token) };
}

/** Only a new invite carries the token. */
function withToken(grant: CoachGrant, token: string): GrantWithToken {
  if (grant.kind === 'linked') return grant;
  const { kind, email, expiresAt } = grant;
  return kind === 'invited' ? { kind, email, expiresAt, token } : { kind, email, expiresAt };
}

const newCoach = {
  programId: v.id('programs'),
  name: v.string(),
  /** Of someone on the staff, who gets a coach's access at once, or of anyone else, who is invited. */
  email: v.optional(v.string()),
};

// eslint-disable-next-line @convex-dev/require-access-control -- an action has no database: it turns away a caller with no identity, then insertOne authorizes the caller as an owner or admin inside the transaction that writes.
export const add = action({
  args: newCoach,
  returns: v.object({
    programCoachId: v.id('programCoaches'),
    /** Only for a coach added with an address. */
    grant: v.optional(grantWithTokenValidator),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{ programCoachId: Id<'programCoaches'>; grant?: GrantWithToken }> => {
    const { token, tokenHash } = await newInviteToken(ctx);
    const { programCoachId, grant } = await ctx.runMutation(internal.programCoaches.insertOne, {
      ...args,
      tokenHash,
    });
    return { programCoachId, ...(grant && { grant: withToken(grant, token) }) };
  },
});

export const insertOne = internalMutation({
  args: { ...newCoach, tokenHash: v.string() },
  returns: v.object({
    programCoachId: v.id('programCoaches'),
    grant: v.optional(coachGrantValidator),
  }),
  handler: async (ctx, { programId, name, email, tokenHash }) => {
    const { program } = requireNotArchived(await requireCoachesEditor(ctx, programId));
    const refusal = checkNewCoach(name, await coachNamesOf(ctx, program._id));
    if (refusal) refuse(refusal);
    if (email === undefined) {
      return { programCoachId: await insertCoach(ctx, program, name.trim()) };
    }
    const { link, grant } = await grantCoachAccess(ctx, program, email, tokenHash);
    return { programCoachId: await insertCoach(ctx, program, name.trim(), link), grant };
  },
});

// Every change of one coach also takes the program, so access is checked before the caller learns whether the coach is still there.
const oneCoach = { programId: v.id('programs'), programCoachId: v.id('programCoaches') };

const coachWithEmail = { ...oneCoach, email: v.string() };

// eslint-disable-next-line @convex-dev/require-access-control -- an action has no database: it turns away a caller with no identity, then linkOne authorizes the caller as an owner or admin inside the transaction that writes.
export const giveAccess = action({
  args: coachWithEmail,
  returns: grantWithTokenValidator,
  handler: async (ctx, args): Promise<GrantWithToken> => {
    const { token, tokenHash } = await newInviteToken(ctx);
    return withToken(
      await ctx.runMutation(internal.programCoaches.linkOne, { ...args, tokenHash }),
      token,
    );
  },
});

export const linkOne = internalMutation({
  args: { ...coachWithEmail, tokenHash: v.string() },
  returns: coachGrantValidator,
  handler: async (ctx, { programId, programCoachId, email, tokenHash }) => {
    const { program, coach } = requireNotArchived(
      await requireCoachEditor(ctx, { programId, programCoachId }),
    );
    if (coach.userId !== undefined) throw new ConvexError(COACH_HAS_ACCESS);
    const standing = await coachStanding(ctx, coach);
    if (standing?.kind === 'invite' && standing.held.expiresAt > Date.now()) {
      throw new ConvexError(COACH_INVITED);
    }
    const { link, grant } = await grantCoachAccess(ctx, program, email, tokenHash);
    // An expired invite that this coach's place leaves with nothing.
    await endCoachAccess(ctx, coach);
    await linkCoach(ctx, programCoachId, link);
    return grant;
  },
});

/** Ends a coach's access and keeps the name, where `remove` refuses: for the last coach of a training program, and in an archived program. */
export const endAccess = mutation({
  args: oneCoach,
  returns: v.null(),
  handler: async (ctx, { programId, programCoachId }) => {
    const { coach } = await requireCoachEditor(ctx, { programId, programCoachId });
    await endCoachAccess(ctx, coach);
    await linkCoach(ctx, programCoachId);
    return null;
  },
});

export const rename = mutation({
  args: { ...oneCoach, name: v.string() },
  returns: v.null(),
  handler: async (ctx, { programId, programCoachId, name }) => {
    const { program } = requireNotArchived(
      await requireCoachEditor(ctx, { programId, programCoachId }),
    );
    const others = (await coachesOf(ctx, program._id)).filter(({ _id }) => _id !== programCoachId);
    const refusal = checkCoachName(
      name,
      others.map((other) => other.name),
    );
    if (refusal) refuse(refusal);
    await ctx.db.patch('programCoaches', programCoachId, { name: name.trim() });
    return null;
  },
});

const removedCoach = { name: v.string(), position: v.number() };

/** Ends the coach's access, or the invite, with the row. Such a removal is not offered for undo, because `undoRemove` brings back a name alone. */
export const remove = mutation({
  args: oneCoach,
  returns: v.object({ ...removedCoach, endedAccess: v.boolean() }),
  handler: async (ctx, { programId, programCoachId }) => {
    const { program, coach } = requireNotArchived(
      await requireCoachEditor(ctx, { programId, programCoachId }),
    );
    const { length } = await coachesOf(ctx, program._id);
    if (length <= minimumCoaches(program.type)) {
      throw new ConvexError({ code: 'lastCoach', message: LAST_COACH_MESSAGE });
    }
    const endedAccess = await endCoachAccess(ctx, coach);
    await ctx.db.delete('programCoaches', programCoachId);
    return { name: coach.name, position: coach.position, endedAccess };
  },
});

/** Takes the name and position that `remove` returned. */
export const undoRemove = mutation({
  args: { programId: v.id('programs'), ...removedCoach },
  returns: v.null(),
  handler: async (ctx, { programId, name, position }) => {
    const { program } = requireNotArchived(await requireCoachesEditor(ctx, programId));
    if (!Number.isInteger(position) || position < 0) throw new Error('Not allowed');
    const refusal = checkNewCoach(name, await coachNamesOf(ctx, program._id));
    if (refusal) refuse(refusal);
    await restoreCoach(ctx, program, { name: name.trim(), position });
    return null;
  },
});
