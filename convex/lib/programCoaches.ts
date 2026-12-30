import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { MAX_PROGRAM_COACHES } from './coachInput';

const USER_COACHES_BATCH = 100;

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
  const programs: Doc<'programs'>[] = [];
  for (const { programId } of coached) {
    const program = await ctx.db.get('programs', programId);
    if (program?.organizationId === organizationId) programs.push(program);
  }
  return programs;
}

/** For an account that is deleted: the name stays on the program. */
export async function unlinkUserCoaches(
  ctx: Pick<MutationCtx, 'db'>,
  userId: Id<'users'>,
): Promise<void> {
  for (;;) {
    const batch = await ctx.db
      .query('programCoaches')
      .withIndex('by_userId_and_organizationId_and_programId', (q) => q.eq('userId', userId))
      .take(USER_COACHES_BATCH);
    for (const { _id } of batch) {
      await ctx.db.patch('programCoaches', _id, { userId: undefined });
    }
    if (batch.length < USER_COACHES_BATCH) return;
  }
}

const positionAfter = (coaches: readonly Doc<'programCoaches'>[]): number =>
  (coaches.at(-1)?.position ?? -1) + 1;

// The caller has checked access and the name.
export async function insertCoach(
  ctx: MutationCtx,
  program: CoachedProgram,
  name: string,
  userId?: Id<'users'>,
): Promise<Id<'programCoaches'>> {
  const position = positionAfter(await coachesOf(ctx, program._id));
  return ctx.db.insert('programCoaches', {
    organizationId: program.organizationId,
    programId: program._id,
    name,
    position,
    ...(userId !== undefined && { userId }),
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
