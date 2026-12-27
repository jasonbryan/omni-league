import type Stripe from 'stripe';
import type { MutationCtx } from '../_generated/server';

/**
 * Runs in the transaction that records the event. Stripe does not order its events and can send
 * two for one change, so a handler reads the current state before it writes, and never moves a
 * record back to an earlier state. A follow-up it schedules gets ids only, never event data: a
 * Convex argument rejects some keys Stripe metadata allows.
 */
export type StripeEventHandler = (ctx: MutationCtx, event: Stripe.Event) => Promise<void>;

export const STRIPE_EVENT_HANDLERS: ReadonlyMap<string, StripeEventHandler> = new Map();
