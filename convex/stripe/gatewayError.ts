export type StripeGatewayErrorCode = 'stripe_not_configured' | 'resource_missing';

export class StripeGatewayError extends Error {
  constructor(readonly code: StripeGatewayErrorCode) {
    super(code);
    this.name = 'StripeGatewayError';
  }
}
