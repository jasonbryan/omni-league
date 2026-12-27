import { v } from 'convex/values';
import { internal } from '../_generated/api';
import { internalMutation, internalQuery } from '../_generated/server';
import { DEMO_CONNECTED_ACCOUNTS } from '../lib/demoConnectedAccounts';
import { assertUsesFakeStripe } from '../lib/stripeConfig';
import { stripeCallFields, type StripeCall } from '../lib/testStripeCalls';
import type {
  CreateAccountLinkParams,
  CreateAccountParams,
  IdempotentRequest,
  StripeAccount,
  StripeAccountLink,
  StripeAccountStatus,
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

const ACCOUNT_CREATE_KEY_PREFIX = 'account-create:';

function organizationIdFromKey({ idempotencyKey }: IdempotentRequest): string {
  const organizationId = idempotencyKey.startsWith(ACCOUNT_CREATE_KEY_PREFIX)
    ? idempotencyKey.slice(ACCOUNT_CREATE_KEY_PREFIX.length)
    : '';
  if (organizationId === '') {
    throw new Error(
      `The fake Stripe gateway needs the idempotency key "${ACCOUNT_CREATE_KEY_PREFIX}<organizationId>"; got "${idempotencyKey}"`,
    );
  }
  return organizationId;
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
      const id = fakeAccountId(organizationIdFromKey(request));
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

  private async record(call: StripeCall): Promise<void> {
    await this.ctx.runMutation(internal.stripe.fakeGateway.recordCall, call);
  }
}
