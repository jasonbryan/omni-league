import Stripe from 'stripe';

export type StripeGatewayErrorCode =
  'stripe_not_configured' | 'resource_missing' | 'checkout_not_open';

export class StripeGatewayError extends Error {
  constructor(readonly code: StripeGatewayErrorCode) {
    super(code);
    this.name = 'StripeGatewayError';
  }
}

/** Whether the same call would fail again: Stripe refused it, or it was never sent. */
export function isFinalFailure(failure: unknown): boolean {
  return (
    failure instanceof StripeGatewayError ||
    failure instanceof Stripe.errors.StripeInvalidRequestError
  );
}

/** What a log may say about a failed call: Stripe's own message can quote part of a key or a payer's details. */
export function gatewayFailureReason(failure: unknown): string {
  if (failure instanceof StripeGatewayError) return failure.code;
  if (failure instanceof Stripe.errors.StripeError) {
    return [failure.type, failure.code].filter((part) => part !== undefined).join(' ');
  }
  return failure instanceof Error ? failure.name : 'unknown';
}
