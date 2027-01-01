import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';

export const createdByFields = {
  createdByUserId: v.optional(v.id('users')),
  createdAt: v.optional(v.number()),
};

export const createdNowBy = (userId: Id<'users'>) => ({
  createdByUserId: userId,
  createdAt: Date.now(),
});
