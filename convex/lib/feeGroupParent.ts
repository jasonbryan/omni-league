import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { parentFieldsOf } from './parent';

/** The season or tournament of a billed fee group. A row that is gone is `null`. */
export type FeeGroupParent =
  | { kind: 'season'; league: Doc<'leagues'> | null; season: Doc<'seasons'> | null }
  | { kind: 'tournament'; program: Doc<'programs'> | null; tournament: Doc<'tournaments'> | null };

export async function feeGroupParent(
  ctx: Pick<QueryCtx, 'db'>,
  group: Doc<'billedFeeGroups'>,
): Promise<FeeGroupParent> {
  const fields = parentFieldsOf(group);
  if ('tournamentId' in fields) {
    const tournament = await ctx.db.get('tournaments', fields.tournamentId);
    const program = tournament && (await ctx.db.get('programs', tournament.programId));
    return { kind: 'tournament', program, tournament };
  }
  const season = await ctx.db.get('seasons', fields.seasonId);
  const league = season && (await ctx.db.get('leagues', season.leagueId));
  return { kind: 'season', league, season };
}
