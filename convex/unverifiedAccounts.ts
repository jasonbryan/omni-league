import { v } from 'convex/values';
import { env, internalMutation } from './_generated/server';
import { createAuth } from './auth';
import { authEmailMode } from './lib/authEmail';

export const removeIfUnverified = internalMutation({
  args: { authUserId: v.string() },
  returns: v.null(),
  handler: async (ctx, { authUserId }) => {
    if (authEmailMode(env.AUTH_EMAIL_DISABLED) !== 'enabled' || env.IS_TEST === 'true') {
      return null;
    }
    const { internalAdapter } = await createAuth(ctx).$context;
    const user = await internalAdapter.findUserById(authUserId);
    if (user === null || user.emailVerified) return null;
    const accounts = await internalAdapter.findAccounts(authUserId);
    if (!accounts.every((account) => account.providerId === 'credential')) return null;
    await internalAdapter.deleteUser(authUserId);
    console.log('unverified_account_removed');
    return null;
  },
});
