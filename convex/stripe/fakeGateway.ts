import { v } from 'convex/values';
import { internal } from '../_generated/api';
import { internalMutation, internalQuery } from '../_generated/server';
import { DEMO_CONNECTED_ACCOUNTS } from '../lib/demoConnectedAccounts';
import { assertUsesFakeStripe, paymentsSimulated } from '../lib/stripeConfig';
import { PAYMENT_CURRENCY, type CheckoutSessionParams } from '../lib/payments';
import {
  checkoutPaymentStatusValidator,
  checkoutSessionStatusValidator,
  stripeCallFields,
  type StripeCall,
} from '../lib/testStripeCalls';
import type {
  ConnectedRequest,
  CreateAccountLinkParams,
  CreateAccountParams,
  IdempotentRequest,
  StripeAccount,
  StripeAccountLink,
  StripeAccountStatus,
  StripeCheckoutSession,
  StripeCheckoutSessionState,
  StripeGateway,
  StripeGatewayCtx,
} from './gateway';
import { StripeGatewayError } from './gatewayError';

const ACCOUNT_LINK_LIFETIME_MS = 5 * 60 * 1000;

export const recordCall = internalMutation({
  args: stripeCallFields,
  returns: v.null(),
  handler: async (ctx, call) => {
    assertUsesFakeStripe();
    await ctx.db.insert('testStripeCalls', call);
    return null;
  },
});

export const accountCreated = internalQuery({
  args: { account: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { account }) => {
    assertUsesFakeStripe();
    const created = await ctx.db
      .query('testStripeCalls')
      .withIndex('by_operation_and_account', (q) =>
        q.eq('operation', 'accounts.create').eq('account', account),
      )
      .first();
    return created !== null;
  },
});

const checkoutSessionValidator = v.object({
  status: checkoutSessionStatusValidator,
  paymentStatus: checkoutPaymentStatusValidator,
  amountTotal: v.number(),
  paymentIntentStatus: v.union(v.null(), v.string()),
});

/** The session a create on this account returned: paid in the simulation, else open until a test sets it. */
export const checkoutSession = internalQuery({
  args: { sessionId: v.string(), account: v.string() },
  returns: v.union(v.null(), checkoutSessionValidator),
  handler: async (ctx, { sessionId, account }) => {
    assertUsesFakeStripe();
    const paymentId = afterPrefix(sessionId, CHECKOUT_SESSION_PREFIX);
    if (paymentId === null) return null;
    const created = await ctx.db
      .query('testStripeCalls')
      .withIndex('by_idempotencyKey', (q) =>
        q.eq('idempotencyKey', `${CHECKOUT_KEY_PREFIX}${paymentId}`),
      )
      .first();
    if (created?.account !== account || created.amount === undefined) return null;
    if (paymentsSimulated()) {
      return {
        status: 'complete' as const,
        paymentStatus: 'paid' as const,
        amountTotal: created.amount,
        paymentIntentStatus: 'succeeded',
      };
    }
    const set = await ctx.db
      .query('testCheckoutSessions')
      .withIndex('by_sessionId', (q) => q.eq('sessionId', sessionId))
      .unique();
    return {
      status: set?.status ?? 'open',
      paymentStatus: set?.paymentStatus ?? 'unpaid',
      amountTotal: created.amount,
      paymentIntentStatus: set?.paymentIntentStatus ?? null,
    };
  },
});

const ACCOUNT_CREATE_KEY_PREFIX = 'account-create:';
const CHECKOUT_KEY_PREFIX = 'checkout:';
const CHECKOUT_SESSION_PREFIX = 'cs_fake_';

function afterPrefix(value: string, prefix: string): string | null {
  return value.startsWith(prefix) && value.length > prefix.length
    ? value.slice(prefix.length)
    : null;
}

function recordIdFromKey(idempotencyKey: string, prefix: string, record: string): string {
  const id = afterPrefix(idempotencyKey, prefix);
  if (id === null) {
    throw new Error(
      `The fake Stripe gateway needs the idempotency key "${prefix}<${record}>"; got "${idempotencyKey}"`,
    );
  }
  return id;
}

export function fakeAccountId(organizationId: string): string {
  return `acct_fake_${organizationId}`;
}

export class FakeStripeGateway implements StripeGateway {
  constructor(private readonly ctx: StripeGatewayCtx) {}

  readonly accounts = {
    create: async (
      _params: CreateAccountParams,
      request: IdempotentRequest,
    ): Promise<StripeAccount> => {
      const id = fakeAccountId(
        recordIdFromKey(request.idempotencyKey, ACCOUNT_CREATE_KEY_PREFIX, 'organizationId'),
      );
      await this.record({
        operation: 'accounts.create',
        account: id,
        idempotencyKey: request.idempotencyKey,
      });
      return { id };
    },

    retrieve: async (accountId: string): Promise<StripeAccountStatus> => {
      await this.record({ operation: 'accounts.retrieve', account: accountId });
      const demo = DEMO_CONNECTED_ACCOUNTS.find(({ account }) => account.id === accountId);
      if (demo !== undefined) return demo.account;
      const created = await this.ctx.runQuery(internal.stripe.fakeGateway.accountCreated, {
        account: accountId,
      });
      if (!created) throw new StripeGatewayError('resource_missing');
      return { id: accountId, cardPaymentsActive: true, requirementsDue: [] };
    },
  };

  readonly accountLinks = {
    create: async (
      params: CreateAccountLinkParams,
      request: IdempotentRequest,
    ): Promise<StripeAccountLink> => {
      await this.record({
        operation: 'accountLinks.create',
        account: params.account,
        idempotencyKey: request.idempotencyKey,
      });
      // Stripe's hosted onboarding is skipped: the browser comes straight back to the app.
      return { url: params.returnUrl, expiresAt: Date.now() + ACCOUNT_LINK_LIFETIME_MS };
    },
  };

  readonly checkout = {
    sessions: {
      create: async (
        params: CheckoutSessionParams,
        { idempotencyKey, stripeAccount }: IdempotentRequest & ConnectedRequest,
      ): Promise<StripeCheckoutSession> => {
        const paymentId = recordIdFromKey(idempotencyKey, CHECKOUT_KEY_PREFIX, 'paymentId');
        await this.record({
          operation: 'checkout.sessions.create',
          account: stripeAccount,
          idempotencyKey,
          amount: params.lineItems.reduce((total, { amount }) => total + amount, 0),
          ...(params.applicationFee > 0 && { fee: params.applicationFee }),
        });
        // Stripe's Checkout page is skipped: the browser goes straight to where a payer comes back.
        return { id: `${CHECKOUT_SESSION_PREFIX}${paymentId}`, url: params.successUrl };
      },

      retrieve: async (
        sessionId: string,
        { stripeAccount }: ConnectedRequest,
      ): Promise<StripeCheckoutSessionState> => {
        await this.record({ operation: 'checkout.sessions.retrieve', account: stripeAccount });
        const session = await this.ctx.runQuery(internal.stripe.fakeGateway.checkoutSession, {
          sessionId,
          account: stripeAccount,
        });
        if (session === null) throw new StripeGatewayError('resource_missing');
        const { status, paymentStatus, amountTotal, paymentIntentStatus } = session;
        return {
          id: sessionId,
          status,
          paymentStatus,
          amountTotal,
          currency: PAYMENT_CURRENCY,
          paymentIntent:
            paymentIntentStatus === null
              ? null
              : {
                  id: `pi_fake_${sessionId.slice(CHECKOUT_SESSION_PREFIX.length)}`,
                  status: paymentIntentStatus,
                },
        };
      },
    },
  };

  private async record(call: StripeCall): Promise<void> {
    await this.ctx.runMutation(internal.stripe.fakeGateway.recordCall, call);
  }
}
