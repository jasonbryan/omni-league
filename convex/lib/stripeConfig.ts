import { env } from '../_generated/server';

export function stripeSecretKey(): string | undefined {
  const key = env.STRIPE_SECRET_KEY;
  return key === undefined || key === '' ? undefined : key;
}

export function isFakeStripeDeployment(): boolean {
  return env.IS_TEST === 'true';
}

export function paymentsConfigured(): boolean {
  return isFakeStripeDeployment() || stripeSecretKey() !== undefined;
}
