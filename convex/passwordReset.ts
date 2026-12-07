import { v } from 'convex/values';
import { internalMutation } from './_generated/server';
import { createAuth } from './auth';
import { clearFailures } from './signInThrottle';

/**
 * The link reached the account's own mailbox, as a verification link does, so the account is
 * verified. Through Better Auth's adapter, so its user hooks and the component's triggers run.
 */
export const completed = internalMutation({
  args: { authUserId: v.string(), throttleKey: v.string() },
  returns: v.null(),
  handler: async (ctx, { authUserId, throttleKey }) => {
    await clearFailures(ctx, throttleKey);
    const { internalAdapter } = await createAuth(ctx).$context;
    const user = await internalAdapter.findUserById(authUserId);
    if (user !== null && !user.emailVerified) {
      await internalAdapter.updateUser(authUserId, { emailVerified: true });
    }
    return null;
  },
});
