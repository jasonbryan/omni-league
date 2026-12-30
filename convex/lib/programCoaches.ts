import { v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { MAX_PROGRAM_COACHES } from './coachInput';

/** The most programs that a list of what one person coaches names. */
export const COACHED_PROGRAMS_LIMIT = 100;
const COACH_ROWS_BATCH = 100;

/** What gives a coach access: an account on the staff, or a staff invite. A coach with a name only has neither. */
export type CoachLink =
  Pick<Doc<'programCoaches'>, 'userId'> | Pick<Doc<'programCoaches'>, 'inviteId'>;

export const coachedProgramValidator = v.object({
  type: v.union(v.literal('camp'), v.literal('training')),
  name: v.string(),
  slug: v.string(),
});

type CoachedProgram = Pick<Doc<'programs'>, '_id' | 'organizationId'>;

export async function coachesOf(
  ctx: Pick<QueryCtx, 'db'>,
  programId: Id<'programs'>,
): Promise<Doc<'programCoaches'>[]> {
  return ctx.db
    .query('programCoaches')
    .withIndex('by_programId_and_position', (q) => q.eq('programId', programId))
    .take(MAX_PROGRAM_COACHES);
}

export async function coachNamesOf(
  ctx: Pick<QueryCtx, 'db'>,
  programId: Id<'programs'>,
): Promise<string[]> {
  return (await coachesOf(ctx, programId)).map(({ name }) => name);
}

/** The row that makes the account a coach of the program. It gives nothing without a membership in the organization, which the caller checks. */
export async function coachRowOf(
  ctx: Pick<QueryCtx, 'db'>,
  userId: Id<'users'>,
  { _id: programId, organizationId }: CoachedProgram,
): Promise<Doc<'programCoaches'> | null> {
  return ctx.db
    .query('programCoaches')
    .withIndex('by_userId_and_organizationId_and_programId', (q) =>
      q.eq('userId', userId).eq('organizationId', organizationId).eq('programId', programId),
    )
    .first();
}

/** The row that a staff invite makes the person a coach of the program with. */
export async function invitedCoachRowOf(
  ctx: Pick<QueryCtx, 'db'>,
  inviteId: Id<'invites'>,
  programId: Id<'programs'>,
): Promise<Doc<'programCoaches'> | null> {
  return ctx.db
    .query('programCoaches')
    .withIndex('by_inviteId_and_programId', (q) =>
      q.eq('inviteId', inviteId).eq('programId', programId),
    )
    .first();
}

async function programsOfCoaches(
  ctx: Pick<QueryCtx, 'db'>,
  coaches: readonly Doc<'programCoaches'>[],
  organizationId: Id<'organizations'>,
): Promise<Doc<'programs'>[]> {
  const programs: Doc<'programs'>[] = [];
  for (const { programId } of coaches) {
    const program = await ctx.db.get('programs', programId);
    if (program?.organizationId === organizationId) programs.push(program);
  }
  return programs;
}

/** The programs that the invite makes the person a coach of, in no order worth showing. */
export async function invitedProgramsOf(
  ctx: Pick<QueryCtx, 'db'>,
  { _id: inviteId, organizationId }: Doc<'invites'>,
  limit: number,
): Promise<Doc<'programs'>[]> {
  const coaches = await ctx.db
    .query('programCoaches')
    .withIndex('by_inviteId_and_programId', (q) => q.eq('inviteId', inviteId))
    .take(limit);
  return programsOfCoaches(ctx, coaches, organizationId);
}

/** By name, for a list of what someone coaches. */
export function campsAndTrainings(
  programs: readonly Doc<'programs'>[],
): Infer<typeof coachedProgramValidator>[] {
  return [...programs]
    .sort((x, y) => (x.sortName < y.sortName ? -1 : x.sortName > y.sortName ? 1 : 0))
    .flatMap(({ type, name, slug }) =>
      type === 'camp' || type === 'training' ? [{ type, name, slug }] : [],
    );
}

/** The programs of one organization that the account coaches, in no order worth showing. */
export async function coachedProgramsOf(
  ctx: Pick<QueryCtx, 'db'>,
  userId: Id<'users'>,
  organizationId: Id<'organizations'>,
  limit: number,
): Promise<Doc<'programs'>[]> {
  const coached = await ctx.db
    .query('programCoaches')
    .withIndex('by_userId_and_organizationId_and_programId', (q) =>
      q.eq('userId', userId).eq('organizationId', organizationId),
    )
    .take(limit);
  return programsOfCoaches(ctx, coached, organizationId);
}

/** Makes the account a coach of every program of the invite. The caller has checked that it may accept. */
export async function linkInvitedCoaches(
  ctx: Pick<MutationCtx, 'db'>,
  inviteId: Id<'invites'>,
  userId: Id<'users'>,
): Promise<void> {
  for (;;) {
    const batch = await ctx.db
      .query('programCoaches')
      .withIndex('by_inviteId_and_programId', (q) => q.eq('inviteId', inviteId))
      .take(COACH_ROWS_BATCH);
    for (const { _id } of batch) await linkCoach(ctx, _id, { userId });
    if (batch.length < COACH_ROWS_BATCH) return;
  }
}

/** Replaces what gave the coach access before; nothing leaves a name only. */
export async function linkCoach(
  ctx: Pick<MutationCtx, 'db'>,
  programCoachId: Id<'programCoaches'>,
  link: CoachLink = {},
): Promise<void> {
  await ctx.db.patch('programCoaches', programCoachId, {
    userId: undefined,
    inviteId: undefined,
    ...link,
  });
}

/** For an account that is deleted: the name stays on the program. */
export async function unlinkUserCoaches(
  ctx: Pick<MutationCtx, 'db'>,
  userId: Id<'users'>,
): Promise<void> {
  await unlinkAll(ctx, () =>
    ctx.db
      .query('programCoaches')
      .withIndex('by_userId_and_organizationId_and_programId', (q) => q.eq('userId', userId))
      .take(COACH_ROWS_BATCH),
  );
}

/** For someone who leaves one organization's staff: the name stays on its programs. */
export async function unlinkStaffCoaches(
  ctx: Pick<MutationCtx, 'db'>,
  { userId, organizationId }: Pick<Doc<'memberships'>, 'userId' | 'organizationId'>,
): Promise<void> {
  await unlinkAll(ctx, () =>
    ctx.db
      .query('programCoaches')
      .withIndex('by_userId_and_organizationId_and_programId', (q) =>
        q.eq('userId', userId).eq('organizationId', organizationId),
      )
      .take(COACH_ROWS_BATCH),
  );
}

async function unlinkAll(
  ctx: Pick<MutationCtx, 'db'>,
  nextLinked: () => Promise<Doc<'programCoaches'>[]>,
): Promise<void> {
  for (;;) {
    const batch = await nextLinked();
    for (const { _id } of batch) await linkCoach(ctx, _id);
    if (batch.length < COACH_ROWS_BATCH) return;
  }
}

const positionAfter = (coaches: readonly Doc<'programCoaches'>[]): number =>
  (coaches.at(-1)?.position ?? -1) + 1;

// The caller has checked access and the name.
export async function insertCoach(
  ctx: MutationCtx,
  program: CoachedProgram,
  name: string,
  link: CoachLink = {},
): Promise<Id<'programCoaches'>> {
  const position = positionAfter(await coachesOf(ctx, program._id));
  return ctx.db.insert('programCoaches', {
    organizationId: program.organizationId,
    programId: program._id,
    name,
    position,
    ...link,
  });
}

/** Puts a removed coach's name back where it was, with no access, ahead of one who has taken the position since. The caller has checked access and the name. */
export async function restoreCoach(
  ctx: MutationCtx,
  program: CoachedProgram,
  { name, position: removedFrom }: { name: string; position: number },
): Promise<void> {
  const coaches = await coachesOf(ctx, program._id);
  const position = Math.min(removedFrom, positionAfter(coaches));
  if (coaches.some((coach) => coach.position === position)) {
    for (const coach of coaches.filter((later) => later.position >= position)) {
      await ctx.db.patch('programCoaches', coach._id, { position: coach.position + 1 });
    }
  }
  await ctx.db.insert('programCoaches', {
    organizationId: program.organizationId,
    programId: program._id,
    name,
    position,
  });
}
