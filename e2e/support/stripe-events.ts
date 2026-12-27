import { createHmac, randomUUID } from 'node:crypto';
import { LOCAL_CONVEX_SITE_URL } from './env';

/** Set by `e2e/global-setup.ts` on local runs; `scripts/e2e-convex.mjs setup` reads the same names. */
export const STRIPE_WEBHOOK_SECRET_VARIABLES = [
  'E2E_STRIPE_WEBHOOK_SECRET',
  'E2E_STRIPE_CONNECT_WEBHOOK_SECRET',
] as const;

type SecretVariable = (typeof STRIPE_WEBHOOK_SECRET_VARIABLES)[number];

interface StripeWebhookRoute {
  name: 'platform' | 'connect';
  path: string;
  secretVariable: SecretVariable;
}

export const STRIPE_WEBHOOK_ROUTES: readonly StripeWebhookRoute[] = [
  { name: 'platform', path: '/stripe/webhook', secretVariable: 'E2E_STRIPE_WEBHOOK_SECRET' },
  {
    name: 'connect',
    path: '/stripe/webhook/connect',
    secretVariable: 'E2E_STRIPE_CONNECT_WEBHOOK_SECRET',
  },
];

export const PLATFORM_ROUTE = STRIPE_WEBHOOK_ROUTES.find(({ name }) => name === 'platform')!;
export const CONNECT_ROUTE = STRIPE_WEBHOOK_ROUTES.find(({ name }) => name === 'connect')!;

export function routeSecret(route: StripeWebhookRoute): string {
  const secret = process.env[route.secretVariable];
  if (secret === undefined || secret === '') {
    throw new Error(`${route.secretVariable} is unset: e2e/global-setup.ts sets it on local runs`);
  }
  return secret;
}

export function stripeTestEvent(
  route: StripeWebhookRoute,
  type: string,
  {
    account = 'acct_e2e_owned_by_nobody',
    object = { id: 'obj_e2e', object: 'test_object' },
  }: { account?: string; object?: object } = {},
): object {
  return {
    id: `evt_e2e_${randomUUID().replaceAll('-', '')}`,
    object: 'event',
    api_version: '2026-09-30.endive',
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    type,
    ...(route.name === 'connect' ? { account } : {}),
    data: { object },
  };
}

export function stripeSignature(body: string, secret: string): string {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${signature}`;
}

export async function postStripeEvent(
  route: StripeWebhookRoute,
  event: object,
  signature: (body: string) => string,
): Promise<{ status: number; text: string }> {
  // Stripe sends the body pretty-printed with two spaces.
  const body = JSON.stringify(event, null, 2);
  const response = await fetch(`${LOCAL_CONVEX_SITE_URL}${route.path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Stripe-Signature': signature(body),
    },
    body,
  });
  return { status: response.status, text: await response.text() };
}

/** Posts the event as Stripe does, signed with the route's secret. */
export function deliverStripeEvent(
  route: StripeWebhookRoute,
  event: object,
): Promise<{ status: number; text: string }> {
  return postStripeEvent(route, event, (body) => stripeSignature(body, routeSecret(route)));
}
