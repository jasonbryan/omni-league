import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';

/** Absent on a row from before they were stored, and on one that no user created. */
export const createdByFields = {
  createdByUserId: v.optional(v.id('users')),
  /** When, because a test cannot set `_creationTime`. */
  createdAt: v.optional(v.number()),
};

export const createdNowBy = (userId: Id<'users'>) => ({
  createdByUserId: userId,
  createdAt: Date.now(),
});
