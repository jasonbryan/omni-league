import Stripe from 'stripe';
import type { ActionCtx } from '../_generated/server';
import { isFakeStripeDeployment, stripeSecretKey } from '../lib/stripeConfig';
import { FakeStripeGateway } from './fakeGateway';
import { StripeGatewayError } from './gatewayError';

export { StripeGatewayError, type StripeGatewayErrorCode } from './gatewayError';

// Each stripe minor pins a newer version; the webhook endpoints must use this one too.
const STRIPE_API_VERSION = '2026-09-30.endive';

export interface IdempotentRequest {
  idempotencyKey: string;
}

export interface CreateAccountParams {
  displayName: string;
  contactEmail?: string;
}

export interface StripeAccount {
  id: string;
}

export interface StripeAccountStatus {
  id: string;
  cardPaymentsActive: boolean;
  requirementsDue: string[];
}

export interface CreateAccountLinkParams {
  account: string;
  returnUrl: string;
  refreshUrl: string;
}

export interface StripeAccountLink {
  url: string;
  expiresAt: number;
}

export interface StripeGateway {
  accounts: {
    create(params: CreateAccountParams, request: IdempotentRequest): Promise<StripeAccount>;
    retrieve(accountId: string): Promise<StripeAccountStatus>;
  };
  accountLinks: {
    create(params: CreateAccountLinkParams, request: IdempotentRequest): Promise<StripeAccountLink>;
  };
}

export type StripeGatewayCtx = Pick<ActionCtx, 'runQuery' | 'runMutation'>;

export function stripeGateway(ctx: StripeGatewayCtx): StripeGateway {
  return isFakeStripeDeployment() ? new FakeStripeGateway(ctx) : new StripeApiGateway();
}

function stripeClient(): Stripe {
  const key = stripeSecretKey();
  if (key === undefined) throw new StripeGatewayError('stripe_not_configured');
  return new Stripe(key, {
    httpClient: Stripe.createFetchHttpClient(),
    apiVersion: STRIPE_API_VERSION,
  });
}

type StripeV2Account = Stripe.V2.Core.Account;

function requirementsDue(account: StripeV2Account): string[] {
  return (account.requirements?.entries ?? [])
    .filter(
      (entry) =>
        entry.awaiting_action_from === 'user' && entry.minimum_deadline.status !== 'eventually_due',
    )
    .map((entry) => entry.description);
}

class StripeApiGateway implements StripeGateway {
  readonly accounts = {
    create: async (
      { displayName, contactEmail }: CreateAccountParams,
      { idempotencyKey }: IdempotentRequest,
    ): Promise<StripeAccount> => {
      const account = await stripeClient().v2.core.accounts.create(
        {
          display_name: displayName,
          contact_email: contactEmail,
          dashboard: 'full',
          identity: { country: 'us' },
          defaults: {
            currency: 'usd',
            responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
          },
          configuration: {
            customer: {},
            merchant: { capabilities: { card_payments: { requested: true } } },
          },
        },
        { idempotencyKey },
      );
      return { id: account.id };
    },

    retrieve: async (accountId: string): Promise<StripeAccountStatus> => {
      const client = stripeClient();
      let account: StripeV2Account;
      try {
        account = await client.v2.core.accounts.retrieve(accountId, {
          include: ['configuration.merchant', 'requirements'],
        });
      } catch (error) {
        if (error instanceof Stripe.errors.StripeError && error.statusCode === 404) {
          throw new StripeGatewayError('resource_missing');
        }
        throw error;
      }
      return {
        id: account.id,
        cardPaymentsActive:
          account.configuration?.merchant?.capabilities?.card_payments?.status === 'active',
        requirementsDue: requirementsDue(account),
      };
    },
  };

  readonly accountLinks = {
    create: async (
      { account, returnUrl, refreshUrl }: CreateAccountLinkParams,
      { idempotencyKey }: IdempotentRequest,
    ): Promise<StripeAccountLink> => {
      const link = await stripeClient().v2.core.accountLinks.create(
        {
          account,
          use_case: {
            type: 'account_onboarding',
            account_onboarding: {
              collection_options: { fields: 'eventually_due' },
              refresh_url: refreshUrl,
              return_url: returnUrl,
            },
          },
        },
        { idempotencyKey },
      );
      return { url: link.url, expiresAt: Date.parse(link.expires_at) };
    },
  };
}
