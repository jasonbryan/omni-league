import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { feeParentFieldsOf, type StoredFeeParent } from './parent';

/** What a billed fee group or a payment is for. A row that is gone is `null`. */
export type FeeGroupParent =
  | { kind: 'season'; league: Doc<'leagues'> | null; season: Doc<'seasons'> | null }
  | { kind: 'tournament'; program: Doc<'programs'> | null; tournament: Doc<'tournaments'> | null }
  /** A camp or a training program. */
  | { kind: 'program'; program: Doc<'programs'> | null };

export async function feeGroupParent(
  ctx: Pick<QueryCtx, 'db'>,
  row: StoredFeeParent,
): Promise<FeeGroupParent> {
  const fields = feeParentFieldsOf(row);
  if ('campId' in fields || 'trainingId' in fields) {
    const parent =
      'campId' in fields
        ? await ctx.db.get('camps', fields.campId)
        : await ctx.db.get('trainings', fields.trainingId);
    return { kind: 'program', program: parent && (await ctx.db.get('programs', parent.programId)) };
  }
  if ('tournamentId' in fields) {
    const tournament = await ctx.db.get('tournaments', fields.tournamentId);
    const program = tournament && (await ctx.db.get('programs', tournament.programId));
    return { kind: 'tournament', program, tournament };
  }
  const season = await ctx.db.get('seasons', fields.seasonId);
  const league = season && (await ctx.db.get('leagues', season.leagueId));
  return { kind: 'season', league, season };
}
