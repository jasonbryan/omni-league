import { v } from 'convex/values';
import { internalMutation } from './_generated/server';
import { createAuth } from './auth';
import { clearFailures } from './signInThrottle';

const RESET_LINK_PREFIX = 'reset-password:';
// ';' follows ':', so the range is exactly the identifiers that start with the prefix.
const AFTER_RESET_LINK_PREFIX = 'reset-password;';
// Better Auth deletes expired verification rows as it reads them, so the range holds about an
// hour of requests. The per-IP rule caps each address, so only many addresses together pass this.
const RESET_LINKS_READ_LIMIT = 1000;

type AuthContext = Awaited<ReturnType<typeof createAuth>['$context']>;

/**
 * Better Auth consumes only the link that was used. The user's own value is compared here, not in
 * the query, because the component has no index on `value` and would read the whole table.
 */
async function endOutstandingResetLinks(
  { adapter, internalAdapter }: AuthContext,
  authUserId: string,
): Promise<void> {
  const links = await adapter.findMany<{ identifier: string; value: string }>({
    model: 'verification',
    where: [
      { field: 'identifier', operator: 'gte', value: RESET_LINK_PREFIX },
      { field: 'identifier', operator: 'lt', value: AFTER_RESET_LINK_PREFIX },
    ],
    limit: RESET_LINKS_READ_LIMIT,
  });
  if (links.length === RESET_LINKS_READ_LIMIT) console.warn('reset_links_read_limit_reached');
  for (const link of links) {
    if (link.value === authUserId) {
      await internalAdapter.deleteVerificationByIdentifier(link.identifier);
    }
  }
}

/**
 * The link reached the account's own mailbox, as a verification link does, so the account is
 * verified. Through Better Auth's adapter, so its user hooks and the component's triggers run.
 */
export const completed = internalMutation({
  args: { authUserId: v.string(), throttleKey: v.string() },
  returns: v.null(),
  handler: async (ctx, { authUserId, throttleKey }) => {
    await clearFailures(ctx, throttleKey);
    const auth = await createAuth(ctx).$context;
    await endOutstandingResetLinks(auth, authUserId);
    const user = await auth.internalAdapter.findUserById(authUserId);
    if (user !== null && !user.emailVerified) {
      await auth.internalAdapter.updateUser(authUserId, { emailVerified: true });
    }
    return null;
  },
});
