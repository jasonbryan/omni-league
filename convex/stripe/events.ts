import { v } from 'convex/values';
import type Stripe from 'stripe';
import { internal } from '../_generated/api';
import { internalMutation } from '../_generated/server';
import { stripeSecretKey } from '../lib/stripeConfig';
import {
  stripeDeliveryResultValidator,
  stripeEndpointValidator,
  type StripeEndpoint,
  type StripeEventOutcome,
} from '../lib/stripeEvents';
import { STRIPE_EVENT_HANDLERS } from './handlers';

const DAY_MS = 24 * 60 * 60 * 1000;
// Stripe resends an event by hand for up to 30 days.
export const PROCESSED_EVENT_RETENTION_MS = 90 * DAY_MS;
export const PRUNE_PAGE_SIZE = 100;

function isLiveDeployment(): boolean {
  return stripeSecretKey()?.startsWith('sk_live_') ?? false;
}

interface ReceivedEvent {
  id: string;
  type: string;
  livemode: boolean;
  account?: string;
  event: Stripe.Event;
}

function parseEvent(body: string): ReceivedEvent {
  const event: unknown = JSON.parse(body);
  if (typeof event !== 'object' || event === null) throw new Error('Not a Stripe event');
  const { id, type, livemode, account } = event as Record<string, unknown>;
  if (typeof id !== 'string' || typeof type !== 'string' || typeof livemode !== 'boolean') {
    throw new Error('Not a Stripe event');
  }
  return {
    id,
    type,
    livemode,
    ...(typeof account === 'string' ? { account } : {}),
    event: event as Stripe.Event,
  };
}

function outcomeFor(endpoint: StripeEndpoint, received: ReceivedEvent): StripeEventOutcome {
  if (received.livemode !== isLiveDeployment()) return 'ignored_livemode';
  // No organization stores a connected account id yet, so no Connect event has an owner.
  if (endpoint === 'connect') return 'ignored_unknown_account';
  return STRIPE_EVENT_HANDLERS.has(received.type) ? 'applied' : 'ignored_type';
}

// The route passes the verified body, never the parsed event: a Convex argument rejects an object
// key that starts with `$` or holds a non-ASCII character, and Stripe metadata allows both.
export const apply = internalMutation({
  args: { endpoint: stripeEndpointValidator, body: v.string() },
  returns: stripeDeliveryResultValidator,
  handler: async (ctx, { endpoint, body }) => {
    const received = parseEvent(body);
    const stored = await ctx.db
      .query('stripeEvents')
      .withIndex('by_eventId', (q) => q.eq('eventId', received.id))
      .first();
    if (stored !== null) return 'duplicate';

    const outcome = outcomeFor(endpoint, received);
    await ctx.db.insert('stripeEvents', {
      eventId: received.id,
      endpoint,
      type: received.type,
      ...(received.account === undefined ? {} : { account: received.account }),
      livemode: received.livemode,
      outcome,
      receivedAt: Date.now(),
    });
    const handler = outcome === 'applied' ? STRIPE_EVENT_HANDLERS.get(received.type) : undefined;
    if (handler !== undefined) await handler(ctx, received.event);
    return outcome;
  },
});

export const prune = internalMutation({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    cutoff: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    // Every page reads the same index range, so the cursor stays valid across runs.
    const cutoff = args.cutoff ?? Date.now() - PROCESSED_EVENT_RETENTION_MS;
    const page = await ctx.db
      .query('stripeEvents')
      .withIndex('by_receivedAt', (q) => q.lt('receivedAt', cutoff))
      .paginate({ cursor: args.cursor ?? null, numItems: PRUNE_PAGE_SIZE });
    for (const row of page.page) await ctx.db.delete('stripeEvents', row._id);
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.stripe.events.prune, {
        cursor: page.continueCursor,
        cutoff,
      });
    }
    return null;
  },
});
