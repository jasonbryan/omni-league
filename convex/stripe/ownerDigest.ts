import { v } from 'convex/values';
import { env, internalMutation, type QueryCtx } from '../_generated/server';
import { emailOwner } from '../authEmail';
import { previousUtcDay } from '../lib/authEmail';
import {
  OUTCOME_READ_CAP,
  stripeOwnerDigestContent,
  type DigestEvent,
  type OwnerOutcome,
} from '../lib/stripeOwnerDigest';

function eventsOf(
  ctx: Pick<QueryCtx, 'db'>,
  outcome: OwnerOutcome,
  { start, end }: { start: number; end: number },
): Promise<DigestEvent[]> {
  return ctx.db
    .query('stripeEvents')
    .withIndex('by_outcome_and_receivedAt', (q) =>
      q.eq('outcome', outcome).gte('receivedAt', start).lt('receivedAt', end),
    )
    .take(OUTCOME_READ_CAP);
}

/** Tells the owner about the Stripe events of the day before that only they can settle. */
export const send = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const to = env.OWNER_ALERT_EMAIL;
    if (env.IS_TEST === 'true' || !to) return null;
    const day = previousUtcDay(Date.now());
    const events = {
      owner_review: await eventsOf(ctx, 'owner_review', day),
      rejected_mismatch: await eventsOf(ctx, 'rejected_mismatch', day),
    };
    if (events.owner_review.length + events.rejected_mismatch.length === 0) return null;
    await emailOwner(ctx, {
      to,
      ...stripeOwnerDigestContent(day.utcDate, events),
      logName: 'stripe_owner_digest',
      configMissing: 'stripe_owner_digest_config_missing',
    });
    return null;
  },
});
