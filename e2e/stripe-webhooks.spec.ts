import { randomBytes } from 'node:crypto';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { RAW_HTTP } from './support/raw-http';
import {
  postStripeEvent,
  routeSecret,
  STRIPE_WEBHOOK_ROUTES,
  stripeSignature,
  stripeTestEvent,
} from './support/stripe-events';

const OUTCOME = { platform: 'ignored_type', connect: 'ignored_unknown_account' } as const;

test.describe('Stripe webhook routes on the local backend', () => {
  test.skip(
    remoteBaseUrl !== undefined,
    'E2E_BASE_URL is set: a remote deployment has no webhook secret, so both routes answer 404',
  );

  for (const route of STRIPE_WEBHOOK_ROUTES) {
    test(`${route.path} answers 200 to an event signed with its own secret`, RAW_HTTP, async () => {
      const response = await postStripeEvent(route, stripeTestEvent(route, 'test.e2e'), (body) =>
        stripeSignature(body, routeSecret(route)),
      );
      expect(response).toEqual({ status: 200, text: OUTCOME[route.name] });
    });

    test(`${route.path} answers 400 to a bad signature`, RAW_HTTP, async () => {
      const wrongSecret = randomBytes(32).toString('hex');
      const response = await postStripeEvent(route, stripeTestEvent(route, 'test.e2e'), (body) =>
        stripeSignature(body, wrongSecret),
      );
      expect(response.status).toBe(400);
    });
  }
});
