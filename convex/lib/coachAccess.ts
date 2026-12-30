import { ConvexError, v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { membershipOf } from './access';
import { liveAssignmentIds } from './assignedPrograms';
import { COACH_EMAIL_MESSAGES, type CoachEmailError } from './coachInput';
import { checkInviteEmail, INVITE_LIFETIME_MS } from './inviteInput';
import { pendingInviteTo } from './inviteLookup';
import { insertPendingInvite, setInviteStatus } from './inviteWrites';
import { deleteMembership, membershipByEmail } from './memberships';
import { isOrganizationWide } from './permissions';
import {
  COACHED_PROGRAMS_LIMIT,
  coachedProgramsOf,
  coachRowOf,
  invitedCoachRowOf,
  invitedProgramsOf,
  type CoachLink,
} from './programCoaches';

/** How the address got access. A new invite's token is known to the action alone. */
export const coachGrantValidator = v.union(
  v.object({ kind: v.literal('linked') }),
  v.object({
    kind: v.union(v.literal('invited'), v.literal('addedToInvite')),
    email: v.string(),
    expiresAt: v.number(),
  }),
);
export type CoachGrant = Infer<typeof coachGrantValidator>;

function refuseEmail(code: CoachEmailError['code'], message: string): never {
  throw new ConvexError({ field: 'email', code, message });
}

/** Finds or makes what gives the address a coach's access to the program. The caller has checked access, and writes the link. */
export async function grantCoachAccess(
  ctx: Pick<MutationCtx, 'db' | 'runQuery'>,
  program: Doc<'programs'>,
  address: string,
  tokenHash: string,
): Promise<{ link: CoachLink; grant: CoachGrant }> {
  const checked = checkInviteEmail(address);
  if (!checked.ok) refuseEmail('emailInvalid', checked.error.message);
  const { email } = checked;
  const { organizationId } = program;

  const member = await membershipByEmail(ctx, organizationId, email);
  if (member) {
    if (await coachRowOf(ctx, member.userId, program)) {
      refuseEmail('alreadyCoaches', COACH_EMAIL_MESSAGES.alreadyCoaches(email));
    }
    return { link: { userId: member.userId }, grant: { kind: 'linked' } };
  }

  const now = Date.now();
  const pending = await pendingInviteTo(ctx, organizationId, email);
  if (pending) {
    const { _id: inviteId, expiresAt } = pending;
    if (expiresAt <= now) refuseEmail('inviteExpired', COACH_EMAIL_MESSAGES.inviteExpired(email));
    if (await invitedCoachRowOf(ctx, inviteId, program._id)) {
      refuseEmail('alreadyInvited', COACH_EMAIL_MESSAGES.alreadyInvited(email));
    }
    return { link: { inviteId }, grant: { kind: 'addedToInvite', email, expiresAt } };
  }

  const expiresAt = now + INVITE_LIFETIME_MS;
  const inviteId = await insertPendingInvite(ctx, {
    ...{ organizationId, email, role: 'assigned', leagueIds: [], tokenHash, expiresAt },
  });
  return { link: { inviteId }, grant: { kind: 'invited', email, expiresAt } };
}

/** What someone still has once they stop coaching a program: that program, as its manager or an owner or admin, something else, or nothing. */
export const coachKeepsValidator = v.union(
  v.literal('program'),
  v.literal('other'),
  v.literal('nothing'),
);
type CoachKeeps = Infer<typeof coachKeepsValidator>;

type CoachHolder =
  { kind: 'membership'; held: Doc<'memberships'> } | { kind: 'invite'; held: Doc<'invites'> };

/** The membership, or the pending invite, that the coach's place belongs to. */
async function holderOf(
  ctx: Pick<QueryCtx, 'db'>,
  { userId, inviteId, organizationId }: Doc<'programCoaches'>,
): Promise<CoachHolder | null> {
  if (userId !== undefined) {
    const membership = await membershipOf(ctx, userId, organizationId);
    return membership && { kind: 'membership', held: membership };
  }
  const invite = inviteId === undefined ? null : await ctx.db.get('invites', inviteId);
  return invite?.status === 'pending' ? { kind: 'invite', held: invite } : null;
}

async function keepsWithoutCoaching(
  ctx: Pick<QueryCtx, 'db'>,
  programId: Id<'programs'>,
  { kind, held }: CoachHolder,
): Promise<CoachKeeps> {
  if (isOrganizationWide(held.role) || held.programIds?.includes(programId)) return 'program';
  if ((await liveAssignmentIds(ctx, held.organizationId, held)).size > 0) return 'other';
  const coached =
    kind === 'membership'
      ? await coachedProgramsOf(ctx, held.userId, held.organizationId, COACHED_PROGRAMS_LIMIT)
      : await invitedProgramsOf(ctx, held, COACHED_PROGRAMS_LIMIT);
  return coached.some(({ _id }) => _id !== programId) ? 'other' : 'nothing';
}

export type CoachStanding = CoachHolder & { keeps: CoachKeeps };

/** For the owners and admins, who choose the coaches: what gives the coach access, and what is left without it. `null` for a name only. */
export async function coachStanding(
  ctx: Pick<QueryCtx, 'db'>,
  coach: Doc<'programCoaches'>,
): Promise<CoachStanding | null> {
  const holder = await holderOf(ctx, coach);
  return holder && { ...holder, keeps: await keepsWithoutCoaching(ctx, coach.programId, holder) };
}

/**
 * Ends the membership or the pending invite that holds nothing but this coach's place, which the caller then takes away.
 * Answers whether the coach had access, or an invite that still worked.
 */
export async function endCoachAccess(
  ctx: Pick<MutationCtx, 'db'>,
  coach: Doc<'programCoaches'>,
): Promise<boolean> {
  const standing = await coachStanding(ctx, coach);
  if (!standing) return coach.userId !== undefined;
  const now = Date.now();
  if (standing.kind === 'membership') {
    if (standing.keeps === 'nothing') await deleteMembership(ctx, standing.held);
    return true;
  }
  if (standing.keeps === 'nothing') {
    await setInviteStatus(ctx, standing.held._id, { status: 'revoked', revokedAt: now });
  }
  return standing.held.expiresAt > now;
}
