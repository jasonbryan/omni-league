import { v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';

export const rosterEntryStatusValidator = v.union(v.literal('rostered'), v.literal('removed'));

export type RosterEntryStatus = Infer<typeof rosterEntryStatusValidator>;

export const rosterEntrySourceValidator = v.union(
  v.literal('captain'),
  v.literal('invite'),
  v.literal('placement'),
  v.literal('guardian'),
);

export type RosterEntrySource = Infer<typeof rosterEntrySourceValidator>;

export function rosterPersonId({
  userId,
  minorId,
}: Pick<Doc<'rosterEntries'>, 'userId' | 'minorId'>): Id<'users'> | Id<'minors'> {
  return minorId ?? userId;
}
