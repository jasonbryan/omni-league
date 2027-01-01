import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { programArchived } from './archiveInput';

type ProgramAccess = { league: Doc<'leagues'> } | { program: Doc<'programs'> };

export function requireNotArchived<Access extends ProgramAccess>(access: Access): Access {
  if ('league' in access) {
    if (access.league.status === 'archived') throw programArchived('league');
  } else if (access.program.status === 'archived') {
    throw programArchived(access.program.type);
  }
  return access;
}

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

export async function requireTeamNotArchived(
  ctx: Pick<QueryCtx, 'db'>,
  team: Doc<'teams'>,
): Promise<void> {
  const type = await archivedProgramOfTeam(ctx, team);
  if (type) throw programArchived(type);
}
