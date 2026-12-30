import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { ProgramOffers } from './inviteInput';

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

export interface AssignedSeason {
  season: Doc<'seasons'>;
  league: Doc<'leagues'>;
}

export async function assignableSeasons(
  ctx: Pick<QueryCtx, 'db'>,
  organizationId: Id<'organizations'>,
  seasonIds: readonly Id<'seasons'>[] | undefined,
): Promise<AssignedSeason[]> {
  const seasons: AssignedSeason[] = [];
  for (const id of new Set(seasonIds)) {
    const season = await ctx.db.get('seasons', id);
    const league = season && (await ctx.db.get('leagues', season.leagueId));
    if (season?.organizationId === organizationId && league?.organizationId === organizationId) {
      seasons.push({ season, league });
    }
  }
  return seasons;
}

/** The seasons to store beside `leagueIds`: a league covers all of its own. */
export function seasonIdsBeside(
  leagueIds: readonly Id<'leagues'>[],
  seasons: readonly AssignedSeason[],
): Id<'seasons'>[] {
  return seasons
    .filter(({ league }) => !leagueIds.includes(league._id))
    .map(({ season }) => season._id);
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
