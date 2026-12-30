import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { programArchived } from './archiveInput';

type ProgramAccess = { league: Doc<'leagues'> } | { program: Doc<'programs'> };

/** Hands back the access of an organizer who may change the program now. For writes alone: the guards in `access.ts` also serve the queries that read an archived program. */
export function requireNotArchived<Access extends ProgramAccess>(access: Access): Access {
  if ('league' in access) {
    if (access.league.status === 'archived') throw programArchived('league');
  } else if (access.program.status === 'archived') {
    throw programArchived(access.program.type);
  }
  return access;
}

/** The league's or tournament's program that the team plays in, when it is archived. */
export async function archivedProgramOfTeam(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
): Promise<'league' | 'tournament' | null> {
  const [type, row] =
    team.tournamentId === undefined
      ? (['league', team.leagueId ? await ctx.db.get('leagues', team.leagueId) : null] as const)
      : (['tournament', await ctx.db.get('tournaments', team.tournamentId)] as const);
  return row?.status === 'archived' ? type : null;
}

/** For the writes a captain or a player may make too, once the caller may make them. */
export async function requireTeamNotArchived(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
): Promise<void> {
  const type = await archivedProgramOfTeam(ctx, team);
  if (type) throw programArchived(type);
}
