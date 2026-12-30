import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { MAX_PROGRAM_COACHES } from './coachInput';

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

const positionAfter = (coaches: readonly Doc<'programCoaches'>[]): number =>
  (coaches.at(-1)?.position ?? -1) + 1;

// The caller has checked access and the name.
export async function insertCoach(
  ctx: MutationCtx,
  program: CoachedProgram,
  name: string,
): Promise<Id<'programCoaches'>> {
  const position = positionAfter(await coachesOf(ctx, program._id));
  return ctx.db.insert('programCoaches', {
    organizationId: program.organizationId,
    programId: program._id,
    name,
    position,
  });
}

/** Puts a removed coach back where they were, ahead of one who has taken the position since. The caller has checked access and the name. */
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
