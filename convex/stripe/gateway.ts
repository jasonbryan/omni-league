import Stripe from 'stripe';
import type { ActionCtx } from '../_generated/server';
import { PAYMENT_CURRENCY, type CheckoutSessionParams } from '../lib/payments';
import { BILL_DAYS_UNTIL_DUE, type StripeInvoice } from '../lib/platformBills';
import { stripeSecretKey, usesFakeStripe } from '../lib/stripeConfig';
import { FakeStripeGateway } from './fakeGateway';
import { StripeGatewayError } from './gatewayError';
import { stripeInvoiceOf } from './invoice';

export {
  gatewayFailureReason,
  isFinalFailure,
  StripeGatewayError,
  type StripeGatewayErrorCode,
} from './gatewayError';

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

/** Runs the call on a connected account. */
export interface ConnectedRequest {
  stripeAccount: string;
}

export interface StripeCheckoutSession {
  id: string;
  url: string;
}

export interface StripeCheckoutSessionState {
  id: string;
  status: string | null;
  paymentStatus: string;
  amountTotal: number | null;
  currency: string | null;
  paymentIntent: { id: string; status: string } | null;
}

export interface CreateInvoiceParams {
  platformBillId: string;
  /** The account to bill. The platform itself is the merchant. */
  stripeAccountId: string;
}

export interface CreateInvoiceItemParams {
  billedFeeGroupId: string;
  stripeInvoiceId: string;
  stripeAccountId: string;
  description: string;
  amountCents: number;
}

export interface StripeGateway {
  accounts: {
    create(params: CreateAccountParams, request: IdempotentRequest): Promise<StripeAccount>;
    retrieve(accountId: string): Promise<StripeAccountStatus>;
  };
  accountLinks: {
    create(params: CreateAccountLinkParams, request: IdempotentRequest): Promise<StripeAccountLink>;
  };
  checkout: {
    sessions: {
      create(
        params: CheckoutSessionParams,
        request: IdempotentRequest & ConnectedRequest,
      ): Promise<StripeCheckoutSession>;
      retrieve(sessionId: string, request: ConnectedRequest): Promise<StripeCheckoutSessionState>;
      /** Closes an open session. Stripe refuses one that the payer has completed or that has expired. */
      expire(sessionId: string, request: IdempotentRequest & ConnectedRequest): Promise<void>;
    };
  };
  invoices: {
    /** A draft with no items, which Stripe never finalizes by itself. */
    create(params: CreateInvoiceParams, request: IdempotentRequest): Promise<{ id: string }>;
    /** The one answer that says whether a payment is processing. */
    retrieve(invoiceId: string): Promise<StripeInvoice>;
    finalize(invoiceId: string, request: IdempotentRequest): Promise<StripeInvoice>;
  };
  invoiceItems: {
    create(params: CreateInvoiceItemParams, request: IdempotentRequest): Promise<{ id: string }>;
  };
}

export type StripeGatewayCtx = Pick<ActionCtx, 'runQuery' | 'runMutation'>;

export function stripeGateway(ctx: StripeGatewayCtx): StripeGateway {
  return usesFakeStripe() ? new FakeStripeGateway(ctx) : new StripeApiGateway();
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

  readonly checkout = {
    sessions: {
      create: async (
        params: CheckoutSessionParams,
        { idempotencyKey, stripeAccount }: IdempotentRequest & ConnectedRequest,
      ): Promise<StripeCheckoutSession> => {
        const { id, url } = await stripeClient().checkout.sessions.create(
          {
            mode: 'payment',
            ui_mode: 'hosted_page',
            line_items: params.lineItems.map(({ name, amount }) => ({
              quantity: 1,
              price_data: {
                currency: PAYMENT_CURRENCY,
                unit_amount: amount,
                product_data: { name },
              },
            })),
            // Stripe refuses a fee of 0.
            ...(params.applicationFee > 0 && {
              payment_intent_data: { application_fee_amount: params.applicationFee },
            }),
            client_reference_id: params.paymentId,
            metadata: { paymentId: params.paymentId, organizationId: params.organizationId },
            ...(params.customerEmail !== undefined && { customer_email: params.customerEmail }),
            // The fee was worked out on this amount, in this currency.
            adaptive_pricing: { enabled: false },
            success_url: params.successUrl,
            cancel_url: params.cancelUrl,
            expires_at: Math.floor(params.expiresAt / 1000),
          },
          { idempotencyKey, stripeAccount },
        );
        if (url === null) throw new Error('Stripe returned a Checkout Session with no URL');
        return { id, url };
      },

      retrieve: async (
        sessionId: string,
        { stripeAccount }: ConnectedRequest,
      ): Promise<StripeCheckoutSessionState> => {
        const session = await stripeClient().checkout.sessions.retrieve(
          sessionId,
          { expand: ['payment_intent'] },
          { stripeAccount },
        );
        const intent = session.payment_intent;
        if (typeof intent === 'string') throw new Error('Stripe did not expand the PaymentIntent');
        return {
          id: session.id,
          status: session.status,
          paymentStatus: session.payment_status,
          amountTotal: session.amount_total,
          currency: session.currency,
          paymentIntent: intent && { id: intent.id, status: intent.status },
        };
      },

      expire: async (
        sessionId: string,
        { idempotencyKey, stripeAccount }: IdempotentRequest & ConnectedRequest,
      ): Promise<void> => {
        await stripeClient().checkout.sessions.expire(
          sessionId,
          {},
          { idempotencyKey, stripeAccount },
        );
      },
    },
  };
  readonly invoices = {
    create: async (
      { platformBillId, stripeAccountId }: CreateInvoiceParams,
      { idempotencyKey }: IdempotentRequest,
    ): Promise<{ id: string }> => {
      const { id } = await stripeClient().invoices.create(
        {
          customer_account: stripeAccountId,
          currency: PAYMENT_CURRENCY,
          collection_method: 'send_invoice',
          days_until_due: BILL_DAYS_UNTIL_DUE,
          auto_advance: false,
          pending_invoice_items_behavior: 'exclude',
          payment_settings: { payment_method_types: ['card', 'us_bank_account'] },
          metadata: { platformBillId },
        },
        { idempotencyKey },
      );
      return { id };
    },

    retrieve: async (invoiceId: string): Promise<StripeInvoice> =>
      stripeInvoiceOf(
        await stripeClient().invoices.retrieve(invoiceId, {
          expand: ['payments.data.payment.payment_intent'],
        }),
      ),

    finalize: async (
      invoiceId: string,
      { idempotencyKey }: IdempotentRequest,
    ): Promise<StripeInvoice> =>
      stripeInvoiceOf(
        await stripeClient().invoices.finalizeInvoice(
          invoiceId,
          // Stripe emails the invoice only while it advances by itself.
          { auto_advance: true },
          { idempotencyKey },
        ),
      ),
  };

  readonly invoiceItems = {
    create: async (
      item: CreateInvoiceItemParams,
      { idempotencyKey }: IdempotentRequest,
    ): Promise<{ id: string }> => {
      const { id } = await stripeClient().invoiceItems.create(
        {
          customer_account: item.stripeAccountId,
          invoice: item.stripeInvoiceId,
          amount: item.amountCents,
          currency: PAYMENT_CURRENCY,
          description: item.description,
          metadata: { billedFeeGroupId: item.billedFeeGroupId },
        },
        { idempotencyKey },
      );
      return { id };
    },
  };
}
