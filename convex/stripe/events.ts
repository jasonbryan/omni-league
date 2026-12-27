import { v } from 'convex/values';
import type Stripe from 'stripe';
import { internal } from '../_generated/api';
import { internalMutation, type MutationCtx } from '../_generated/server';
import { connectedAccountByStripeId } from '../lib/connectedAccounts';
import { stripeSecretKey } from '../lib/stripeConfig';
import {
  stripeDeliveryResultValidator,
  stripeEndpointValidator,
  type StripeEndpoint,
  type StripeEventOutcome,
} from '../lib/stripeEvents';
import { CONNECT_EVENT_HANDLERS, PLATFORM_EVENT_HANDLERS } from './handlers';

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

/** Someone looks into these. An organization's own sessions and refunds give the first one too, and an invoice the owner made by hand the second. */
const UNEXPECTED_OUTCOMES: ReadonlySet<StripeEventOutcome> = new Set([
  'ignored_unknown_payment',
  'ignored_unknown_bill',
  'rejected_mismatch',
  'owner_review',
]);

async function handle(
  ctx: MutationCtx,
  endpoint: StripeEndpoint,
  received: ReceivedEvent,
): Promise<StripeEventOutcome> {
  if (received.livemode !== isLiveDeployment()) return 'ignored_livemode';
  return endpoint === 'connect' ? handleConnect(ctx, received) : handlePlatform(ctx, received);
}

/** The platform's own events carry no account, so one that does has no checked owner here. */
async function handlePlatform(
  ctx: MutationCtx,
  { type, account, event }: ReceivedEvent,
): Promise<StripeEventOutcome> {
  if (account !== undefined) return 'ignored_unknown_account';
  const handler = PLATFORM_EVENT_HANDLERS.get(type);
  return handler === undefined ? 'ignored_type' : handler(ctx, event);
}

async function handleConnect(
  ctx: MutationCtx,
  { type, account, event }: ReceivedEvent,
): Promise<StripeEventOutcome> {
  const owner = account === undefined ? null : await connectedAccountByStripeId(ctx, account);
  if (owner === null) return 'ignored_unknown_account';
  const handler = CONNECT_EVENT_HANDLERS.get(type);
  return handler === undefined ? 'ignored_type' : handler(ctx, event, owner);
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

    const outcome = await handle(ctx, endpoint, received);
    await ctx.db.insert('stripeEvents', {
      eventId: received.id,
      endpoint,
      type: received.type,
      ...(received.account === undefined ? {} : { account: received.account }),
      livemode: received.livemode,
      outcome,
      receivedAt: Date.now(),
    });
    if (UNEXPECTED_OUTCOMES.has(outcome)) {
      console.warn(`Stripe event ${received.id} (${received.type}): ${outcome}`);
    }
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
