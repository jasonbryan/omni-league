// A team plays in a season or a tournament. A row that belongs to one names it, and never both.
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

/** Exactly one is set, as `parentFieldsOf` answers. */
export const parentIdFields = {
  seasonId: v.optional(v.id('seasons')),
  tournamentId: v.optional(v.id('tournaments')),
};

export type ParentFields = { seasonId: Id<'seasons'> } | { tournamentId: Id<'tournaments'> };

/** As a table with a field for each stores it. */
interface StoredParent {
  seasonId?: Id<'seasons'> | undefined;
  tournamentId?: Id<'tournaments'> | undefined;
}

export type ParentDoc = Doc<'seasons'> | Doc<'tournaments'>;

export function parentFieldsOf({ seasonId, tournamentId }: StoredParent): ParentFields {
  if (tournamentId !== undefined) return { tournamentId };
  if (seasonId === undefined) throw new Error('Not allowed');
  return { seasonId };
}

export function isTournament(parent: ParentDoc): parent is Doc<'tournaments'> {
  return 'programId' in parent;
}

/** `null` once the season or tournament is gone. */
export function parentOf(ctx: Pick<QueryCtx, 'db'>, row: StoredParent): Promise<ParentDoc | null> {
  const fields = parentFieldsOf(row);
  return 'tournamentId' in fields
    ? ctx.db.get('tournaments', fields.tournamentId)
    : ctx.db.get('seasons', fields.seasonId);
}
