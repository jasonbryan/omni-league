import Stripe from 'stripe';
import { internal } from '../_generated/api';
import { env, httpAction } from '../_generated/server';
import type { StripeEndpoint } from '../lib/stripeEvents';

function webhookSecret(endpoint: StripeEndpoint): string | undefined {
  const secret =
    endpoint === 'connect' ? env.STRIPE_CONNECT_WEBHOOK_SECRET : env.STRIPE_WEBHOOK_SECRET;
  return secret === undefined || secret === '' ? undefined : secret;
}

const emptyResponse = (status: number) => new Response(null, { status });

// A refused delivery logs nothing: the verification error holds the header and the body.
export function stripeWebhook(endpoint: StripeEndpoint) {
  return httpAction(async (ctx, request) => {
    const secret = webhookSecret(endpoint);
    if (secret === undefined) return emptyResponse(404);

    const body = await request.text();
    let event: Stripe.Event;
    try {
      event = await Stripe.webhooks.constructEventAsync(
        body,
        request.headers.get('Stripe-Signature') ?? '',
        secret,
        undefined,
        Stripe.createSubtleCryptoProvider(),
      );
    } catch {
      return emptyResponse(400);
    }

    try {
      const result = await ctx.runMutation(internal.stripe.events.apply, { endpoint, body });
      return new Response(result, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    } catch {
      console.error(
        `Stripe event ${String(event.id)} (${String(event.type)}) was not applied; Stripe retries it`,
      );
      return emptyResponse(500);
    }
  });
}
