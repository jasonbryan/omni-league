import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';

export const parentIdFields = {
  seasonId: v.optional(v.id('seasons')),
  tournamentId: v.optional(v.id('tournaments')),
};

export type ParentFields = { seasonId: Id<'seasons'> } | { tournamentId: Id<'tournaments'> };

interface StoredParent {
  seasonId?: Id<'seasons'> | undefined;
  tournamentId?: Id<'tournaments'> | undefined;
}

export type ParentDoc = Doc<'seasons'> | Doc<'tournaments'>;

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

export function parentOf(ctx: Pick<QueryCtx, 'db'>, row: StoredParent): Promise<ParentDoc | null> {
  const fields = parentFieldsOf(row);
  return 'tournamentId' in fields
    ? ctx.db.get('tournaments', fields.tournamentId)
    : ctx.db.get('seasons', fields.seasonId);
}
