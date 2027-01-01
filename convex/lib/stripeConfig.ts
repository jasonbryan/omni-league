import { env } from '../_generated/server';
import { isStagingDeployment } from './stagingDeployment';

export function stripeSecretKey(): string | undefined {
  const key = env.STRIPE_SECRET_KEY;
  return key === undefined || key === '' ? undefined : key;
}

function isTestDeployment(): boolean {
  return env.IS_TEST === 'true';
}

export function paymentsSimulated(): boolean {
  return !isTestDeployment() && stripeSecretKey() === undefined && isStagingDeployment();
}

export function usesFakeStripe(): boolean {
  return isTestDeployment() || paymentsSimulated();
}

export function assertUsesFakeStripe(): void {
  if (!usesFakeStripe()) {
    throw new Error(
      'Fake Stripe gateway refused: IS_TEST is not "true", and this is not staging without a Stripe key',
    );
  }
}

export function paymentsConfigured(): boolean {
  return usesFakeStripe() || stripeSecretKey() !== undefined;
}

export function billsPlatformFees(): boolean {
  return paymentsConfigured() && !paymentsSimulated();
}
