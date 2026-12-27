import { v } from 'convex/values';
import { query } from './_generated/server';
import { requireUser } from './lib/access';
import { paymentsConfigured, paymentsSimulated } from './lib/stripeConfig';

export const configured = query({
  args: {},
  returns: v.object({ configured: v.boolean(), simulated: v.boolean() }),
  handler: async (ctx) => {
    await requireUser(ctx);
    return { configured: paymentsConfigured(), simulated: paymentsSimulated() };
  },
});
