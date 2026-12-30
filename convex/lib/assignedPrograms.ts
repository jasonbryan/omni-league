import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { ProgramOffers } from './inviteInput';

/** What a stored membership or invite gives a manager to run. */
export interface StoredAssignments {
  leagueIds: readonly Id<'leagues'>[];
  programIds?: readonly Id<'programs'>[];
}

/** A foreign id is dropped like a deleted one, so neither its name nor its existence leaks. */
export async function assignableLeagues(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
  leagueIds: readonly Id<'leagues'>[],
): Promise<{ leagueId: Id<'leagues'>; name: string }[]> {
  const leagues = [];
  for (const leagueId of new Set(leagueIds)) {
    const league = await ctx.db.get('leagues', leagueId);
    if (league?.organizationId === organizationId) leagues.push({ leagueId, name: league.name });
  }
  return leagues;
}

/** The ids of the leagues and programs that are still there to run. */
export async function liveAssignmentIds(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
  assignments: StoredAssignments,
): Promise<Set<string>> {
  const leagues = await assignableLeagues(ctx, organizationId, assignments.leagueIds);
  const programs = await assignablePrograms(ctx, organizationId, assignments.programIds);
  return new Set<string>([
    ...leagues.map(({ leagueId }) => leagueId),
    ...programs.map(({ _id }) => _id),
  ]);
}

/** A league's program is assigned through `leagueIds`, so it never qualifies here. */
export async function assignablePrograms(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
  programIds: readonly Id<'programs'>[] | undefined,
): Promise<Doc<'programs'>[]> {
  const programs: Doc<'programs'>[] = [];
  for (const id of new Set(programIds ?? [])) {
    const program = await ctx.db.get('programs', id);
    if (program?.organizationId === organizationId && program.type !== 'league') {
      programs.push(program);
    }
  }
  return programs;
}

export function programsOfType(
  programs: readonly Doc<'programs'>[],
  type: Doc<'programs'>['type'],
): Doc<'programs'>[] {
  return programs.filter((program) => program.type === type);
}

export async function programsOffered(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
): Promise<ProgramOffers> {
  const has = async (type: 'tournament' | 'camp' | 'training') =>
    (await ctx.db
      .query('programs')
      .withIndex('by_organizationId_and_type_and_status_and_sortName', (q) =>
        q.eq('organizationId', organizationId).eq('type', type),
      )
      .first()) !== null;
  return {
    tournaments: await has('tournament'),
    camps: await has('camp'),
    trainings: await has('training'),
  };
}
