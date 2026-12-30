import { ConvexError, v } from 'convex/values';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import {
  membershipOf,
  requireCoachEditor,
  requireCoachesEditor,
  requireProgramReader,
} from './lib/access';
import { authEmailsOf, authUserIdByEmail } from './lib/authUsers';
import {
  checkCoachName,
  checkNewCoach,
  COACH_EMAIL_MESSAGES,
  COACH_HAS_ACCESS,
  LAST_COACH_MESSAGE,
  minimumCoaches,
  type CoachEmailError,
  type CoachInputError,
} from './lib/coachInput';
import { checkInviteEmail } from './lib/inviteInput';
import { mayInOrganization } from './lib/permissions';
import {
  coachesOf,
  coachNamesOf,
  coachRowOf,
  insertCoach,
  restoreCoach,
} from './lib/programCoaches';

function refuse(error: CoachInputError | CoachEmailError): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...error });
}

/** The account that the address gives a coach's access to the program. */
async function staffUserToLink(
  ctx: Pick<MutationCtx, 'db' | 'runQuery'>,
  program: Doc<'programs'>,
  address: string,
): Promise<Id<'users'>> {
  const checked = checkInviteEmail(address);
  if (!checked.ok) {
    refuse({ field: 'email', code: 'emailInvalid', message: checked.error.message });
  }
  const { email } = checked;
  const authUserId = await authUserIdByEmail(ctx, email);
  const user =
    authUserId === null
      ? null
      : await ctx.db
          .query('users')
          .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
          .unique();
  if (!user || !(await membershipOf(ctx, user._id, program.organizationId))) {
    refuse({ field: 'email', code: 'notOnStaff', message: COACH_EMAIL_MESSAGES.notOnStaff });
  }
  if (await coachRowOf(ctx, user._id, program)) {
    refuse({
      field: 'email',
      code: 'alreadyCoaches',
      message: COACH_EMAIL_MESSAGES.alreadyCoaches(email),
    });
  }
  return user._id;
}

async function coachEmails(
  ctx: Pick<QueryCtx, 'db' | 'runQuery'>,
  coaches: readonly Doc<'programCoaches'>[],
): Promise<Map<Id<'programCoaches'>, string>> {
  const linked = [];
  for (const { _id, userId } of coaches) {
    const user = userId && (await ctx.db.get('users', userId));
    if (user) linked.push({ _id, authUserId: user.authUserId });
  }
  const emails = await authEmailsOf(
    ctx,
    linked.map(({ authUserId }) => authUserId),
  );
  return new Map(linked.map(({ _id, authUserId }) => [_id, emails.get(authUserId) ?? '']));
}

export const listForManagement = query({
  args: { programId: v.id('programs') },
  returns: v.array(
    v.object({
      programCoachId: v.id('programCoaches'),
      name: v.string(),
      /** Set for a coach who can sign in and see the program, and only for a caller who chooses the coaches. */
      access: v.optional(v.object({ email: v.string() })),
    }),
  ),
  handler: async (ctx, { programId }) => {
    const { membership, program } = await requireProgramReader(ctx, programId);
    const coaches = await coachesOf(ctx, program._id);
    const emails = mayInOrganization(membership.role, 'manageStaff')
      ? await coachEmails(ctx, coaches)
      : new Map<Id<'programCoaches'>, string>();
    return coaches.map(({ _id, name }) => {
      const email = emails.get(_id);
      return { programCoachId: _id, name, ...(email !== undefined && { access: { email } }) };
    });
  },
});

export const add = mutation({
  args: {
    programId: v.id('programs'),
    name: v.string(),
    /** Of someone on the staff, who gets a coach's access at once. */
    email: v.optional(v.string()),
  },
  returns: v.object({ programCoachId: v.id('programCoaches') }),
  handler: async (ctx, { programId, name, email }) => {
    const { program } = await requireCoachesEditor(ctx, programId);
    const refusal = checkNewCoach(name, await coachNamesOf(ctx, program._id));
    if (refusal) refuse(refusal);
    const userId = email === undefined ? undefined : await staffUserToLink(ctx, program, email);
    return { programCoachId: await insertCoach(ctx, program, name.trim(), userId) };
  },
});

// Every change of one coach also takes the program, so access is checked before the caller learns whether the coach is still there.
const oneCoach = { programId: v.id('programs'), programCoachId: v.id('programCoaches') };

export const giveAccess = mutation({
  args: { ...oneCoach, email: v.string() },
  returns: v.null(),
  handler: async (ctx, { programId, programCoachId, email }) => {
    const { program, coach } = await requireCoachEditor(ctx, { programId, programCoachId });
    if (coach.userId !== undefined) throw new ConvexError(COACH_HAS_ACCESS);
    const userId = await staffUserToLink(ctx, program, email);
    await ctx.db.patch('programCoaches', programCoachId, { userId });
    return null;
  },
});

export const rename = mutation({
  args: { ...oneCoach, name: v.string() },
  returns: v.null(),
  handler: async (ctx, { programId, programCoachId, name }) => {
    const { program } = await requireCoachEditor(ctx, { programId, programCoachId });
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

/** Ends the coach's access with the row. A removal that ended access is not offered for undo, because `undoRemove` brings back a name alone. */
export const remove = mutation({
  args: oneCoach,
  returns: v.object({ ...removedCoach, endedAccess: v.boolean() }),
  handler: async (ctx, { programId, programCoachId }) => {
    const { program, coach } = await requireCoachEditor(ctx, { programId, programCoachId });
    const { length } = await coachesOf(ctx, program._id);
    if (length <= minimumCoaches(program.type)) {
      throw new ConvexError({ code: 'lastCoach', message: LAST_COACH_MESSAGE });
    }
    await ctx.db.delete('programCoaches', programCoachId);
    return {
      name: coach.name,
      position: coach.position,
      endedAccess: coach.userId !== undefined,
    };
  },
});

/** Takes the name and position that `remove` returned. */
export const undoRemove = mutation({
  args: { programId: v.id('programs'), ...removedCoach },
  returns: v.null(),
  handler: async (ctx, { programId, name, position }) => {
    const { program } = await requireCoachesEditor(ctx, programId);
    if (!Number.isInteger(position) || position < 0) throw new Error('Not allowed');
    const refusal = checkNewCoach(name, await coachNamesOf(ctx, program._id));
    if (refusal) refuse(refusal);
    await restoreCoach(ctx, program, { name: name.trim(), position });
    return null;
  },
});
