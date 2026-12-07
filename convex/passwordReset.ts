import { v } from 'convex/values';
import { internalMutation, internalQuery, type QueryCtx } from './_generated/server';
import { createAuth } from './auth';
import { clearFailures } from './signInThrottle';

function userRecord(ctx: Pick<QueryCtx, 'db'>, authUserId: string) {
  return ctx.db
    .query('users')
    .withIndex('by_authUserId', (q) => q.eq('authUserId', authUserId))
    .unique();
}

/** The `/reset-password` request guard refuses any reset link created at or before this time. */
export const changedAt = internalQuery({
  args: { authUserId: v.string() },
  returns: v.union(v.number(), v.null()),
  handler: async (ctx, { authUserId }) =>
    (await userRecord(ctx, authUserId))?.passwordChangedAt ?? null,
});

/**
 * The link reached the account's own mailbox, as a verification link does, so the account is
 * verified. Through Better Auth's adapter, so its user hooks and the component's triggers run.
 */
export const completed = internalMutation({
  args: { authUserId: v.string(), throttleKey: v.string() },
  returns: v.null(),
  handler: async (ctx, { authUserId, throttleKey }) => {
    await clearFailures(ctx, throttleKey);
    const record = await userRecord(ctx, authUserId);
    if (record !== null) {
      await ctx.db.patch('users', record._id, { passwordChangedAt: Date.now() });
    }
    const auth = await createAuth(ctx).$context;
    const user = await auth.internalAdapter.findUserById(authUserId);
    if (user !== null && !user.emailVerified) {
      await auth.internalAdapter.updateUser(authUserId, { emailVerified: true });
    }
    return null;
  },
});
