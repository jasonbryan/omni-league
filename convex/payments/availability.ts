import { type Infer, v } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import { env } from '../_generated/server';
import { PREVIEW_ORIGIN_PATTERN } from '../lib/previewOrigin';
import { paymentsConfigured, paymentsSimulated } from '../lib/stripeConfig';

export const paymentsAvailabilityValidator = v.union(
  v.literal('available'),
  v.literal('not_configured'),
  v.literal('unavailable'),
);

export type PaymentsAvailability = Infer<typeof paymentsAvailabilityValidator>;

/** Without a key, only a demo deployment says "not configured", so production never reads as one. */
export function paymentsAvailability(
  account: Pick<Doc<'connectedAccounts'>, 'status'> | null,
): PaymentsAvailability {
  if (takesCheckouts()) return account?.status === 'active' ? 'available' : 'unavailable';
  return env.PREVIEW_ORIGIN_PATTERN === PREVIEW_ORIGIN_PATTERN ? 'not_configured' : 'unavailable';
}

// No webhook reaches simulated payments, so a Checkout started there would never finish.
function takesCheckouts(): boolean {
  return paymentsConfigured() && !paymentsSimulated();
}
