// A team plays in a season or a tournament. A row that belongs to one names it, and never both.
// A fee on the organization's bill can also be of a camp or a training program, where people register one by one.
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

/** Exactly one is set, as `feeParentFieldsOf` answers. */
export const feeParentIdFields = {
  ...parentIdFields,
  campId: v.optional(v.id('camps')),
  trainingId: v.optional(v.id('trainings')),
};

export type FeeParentFields =
  ParentFields | { campId: Id<'camps'> } | { trainingId: Id<'trainings'> };

export interface StoredFeeParent extends StoredParent {
  campId?: Id<'camps'> | undefined;
  trainingId?: Id<'trainings'> | undefined;
}

export function feeParentFieldsOf({
  campId,
  trainingId,
  ...parent
}: StoredFeeParent): FeeParentFields {
  if (campId !== undefined) return { campId };
  if (trainingId !== undefined) return { trainingId };
  return parentFieldsOf(parent);
}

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
