import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { requireUser } from './lib/access';
import { removeSavedMinor, renameSavedMinor, saveMinor, savedMinorsOf } from './lib/minors';
import { getCurrentUser } from './lib/users';

const savedMinorValidator = v.object({ minorId: v.id('minors'), name: v.string() });

// eslint-disable-next-line @convex-dev/require-access-control -- the caller's own minors only, found from ctx.auth (getCurrentUser); no argument names a user, and an anonymous caller gets [].
export const listMine = query({
  args: {},
  returns: v.array(savedMinorValidator),
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) return [];
    const minors = await savedMinorsOf(ctx, user._id);
    return minors.map(({ _id, name }) => ({ minorId: _id, name }));
  },
});

export const add = mutation({
  args: { name: v.string() },
  returns: savedMinorValidator,
  handler: async (ctx, { name }) => {
    const user = await requireUser(ctx);
    return saveMinor(ctx, user._id, name);
  },
});

export const rename = mutation({
  args: { minorId: v.id('minors'), name: v.string() },
  returns: savedMinorValidator,
  handler: async (ctx, { minorId, name }) => {
    const user = await requireUser(ctx);
    return renameSavedMinor(ctx, user._id, minorId, name);
  },
});

export const remove = mutation({
  args: { minorId: v.id('minors') },
  returns: v.null(),
  handler: async (ctx, { minorId }) => {
    const user = await requireUser(ctx);
    await removeSavedMinor(ctx, user._id, minorId);
    return null;
  },
});
