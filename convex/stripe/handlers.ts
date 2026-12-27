import type Stripe from 'stripe';
import { internal } from '../_generated/api';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';

/**
 * Runs in the transaction that records the event. Stripe does not order its events and can send
 * two for one change, so a handler reads the current state before it writes, and never moves a
 * record back to an earlier state. A follow-up it schedules gets ids only, never event data: a
 * Convex argument rejects some keys Stripe metadata allows.
 */
export type PlatformEventHandler = (ctx: MutationCtx, event: Stripe.Event) => Promise<void>;

/** Gets the row of the organization that owns the event's account. */
export type ConnectEventHandler = (
  ctx: MutationCtx,
  event: Stripe.Event,
  connectedAccount: Doc<'connectedAccounts'>,
) => Promise<void>;

const checkAccount: ConnectEventHandler = async (ctx, _event, { _id }) => {
  await ctx.scheduler.runAfter(0, internal.stripeConnect.syncAccount, { connectedAccountId: _id });
};

export const PLATFORM_EVENT_HANDLERS: ReadonlyMap<string, PlatformEventHandler> = new Map();

export const CONNECT_EVENT_HANDLERS: ReadonlyMap<string, ConnectEventHandler> = new Map([
  ['account.updated', checkAccount],
]);
