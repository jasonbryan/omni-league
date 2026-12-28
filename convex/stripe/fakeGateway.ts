import { v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Doc } from '../_generated/dataModel';
import { internalMutation, internalQuery, type QueryCtx } from '../_generated/server';
import { DEMO_CONNECTED_ACCOUNTS } from '../lib/demoConnectedAccounts';
import { assertUsesFakeStripe, paymentsSimulated } from '../lib/stripeConfig';
import { PAYMENT_CURRENCY, type CheckoutSessionParams } from '../lib/payments';
import {
  BILL_DAYS_UNTIL_DUE,
  MAX_BILL_GROUPS,
  stripeInvoiceValidator,
  type StripeInvoice,
} from '../lib/platformBills';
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
  CreateInvoiceItemParams,
  CreateInvoiceParams,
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

export const expireCheckoutSession = internalMutation({
  args: { sessionId: v.string() },
  returns: v.null(),
  handler: async (ctx, { sessionId }) => {
    assertUsesFakeStripe();
    const set = await ctx.db
      .query('testCheckoutSessions')
      .withIndex('by_sessionId', (q) => q.eq('sessionId', sessionId))
      .unique();
    const expired = { sessionId, status: 'expired', paymentStatus: 'unpaid' } as const;
    if (set) await ctx.db.replace('testCheckoutSessions', set._id, expired);
    else await ctx.db.insert('testCheckoutSessions', expired);
    return null;
  },
});

const DAY_MS = 24 * 60 * 60 * 1000;

/** Stripe forgets a key after a day, and refuses one that comes back with other parameters. */
function replayed<Row extends { params: string; createdAt: number }>(
  rows: readonly Row[],
  params: string,
): Row | undefined {
  const row = rows.find(({ createdAt }) => createdAt > Date.now() - DAY_MS);
  if (row !== undefined && row.params !== params) {
    throw new Error('A repeated idempotency key came with other parameters');
  }
  return row;
}

/** The id names the record, and a second object for one record gets a number. */
const numbered = (id: string, earlier: number) => (earlier === 0 ? id : `${id}_${earlier + 1}`);

function fakeInvoice(ctx: Pick<QueryCtx, 'db'>, invoiceId: string) {
  return ctx.db
    .query('testInvoices')
    .withIndex('by_invoiceId', (q) => q.eq('invoiceId', invoiceId))
    .unique();
}

function invoiceAnswer({ invoiceId, account, status, items, createdAt }: Doc<'testInvoices'>) {
  return {
    id: invoiceId,
    status,
    stripeAccountId: account,
    currency: PAYMENT_CURRENCY,
    total: items.reduce((total, { amountCents }) => total + amountCents, 0),
    hostedInvoiceUrl: status === 'draft' ? null : `https://invoice.example.test/${invoiceId}`,
    // Stripe's times are whole seconds.
    dueAt: Math.floor(createdAt / 1000) * 1000 + BILL_DAYS_UNTIL_DUE * DAY_MS,
  };
}

export const createInvoice = internalMutation({
  args: { platformBillId: v.string(), account: v.string(), idempotencyKey: v.string() },
  returns: v.string(),
  handler: async (ctx, { platformBillId, account, idempotencyKey }) => {
    assertUsesFakeStripe();
    const params = JSON.stringify({ platformBillId, account });
    const earlier = await ctx.db
      .query('testInvoices')
      .withIndex('by_idempotencyKey', (q) => q.eq('idempotencyKey', idempotencyKey))
      .collect();
    const known = replayed(earlier, params);
    if (known !== undefined) return known.invoiceId;
    const invoiceId = numbered(`${INVOICE_PREFIX}${platformBillId}`, earlier.length);
    await ctx.db.insert('testInvoices', {
      invoiceId,
      account,
      status: 'draft',
      items: [],
      idempotencyKey,
      params,
      createdAt: Date.now(),
    });
    return invoiceId;
  },
});

export const createInvoiceItem = internalMutation({
  args: {
    billedFeeGroupId: v.string(),
    stripeInvoiceId: v.string(),
    stripeAccountId: v.string(),
    description: v.string(),
    amountCents: v.number(),
    idempotencyKey: v.string(),
  },
  returns: v.string(),
  handler: async (ctx, { idempotencyKey, ...item }) => {
    assertUsesFakeStripe();
    const invoice = await fakeInvoice(ctx, item.stripeInvoiceId);
    if (invoice?.account !== item.stripeAccountId) throw new StripeGatewayError('resource_missing');
    const params = JSON.stringify(item);
    const earlier = invoice.items.filter((each) => each.idempotencyKey === idempotencyKey);
    const known = replayed(earlier, params);
    if (known !== undefined) return known.itemId;
    if (invoice.status !== 'draft') throw new Error('Only a draft invoice takes an item');
    if (invoice.items.length >= MAX_BILL_GROUPS) throw new Error('The invoice is full');
    const itemId = numbered(`ii_fake_${item.billedFeeGroupId}`, earlier.length);
    const { description, amountCents } = item;
    await ctx.db.patch('testInvoices', invoice._id, {
      items: [
        ...invoice.items,
        { itemId, description, amountCents, idempotencyKey, params, createdAt: Date.now() },
      ],
    });
    return itemId;
  },
});

export const retrieveInvoice = internalQuery({
  args: { invoiceId: v.string() },
  returns: v.union(v.null(), stripeInvoiceValidator),
  handler: async (ctx, { invoiceId }) => {
    assertUsesFakeStripe();
    const invoice = await fakeInvoice(ctx, invoiceId);
    if (invoice === null) return null;
    const { paymentProcessing = false } = invoice;
    return { ...invoiceAnswer(invoice), ...(paymentProcessing !== null && { paymentProcessing }) };
  },
});

export const finalizeInvoice = internalMutation({
  args: { invoiceId: v.string(), idempotencyKey: v.string() },
  returns: v.union(v.null(), stripeInvoiceValidator),
  handler: async (ctx, { invoiceId, idempotencyKey }) => {
    assertUsesFakeStripe();
    const invoice = await fakeInvoice(ctx, invoiceId);
    if (invoice === null) return null;
    if (invoice.finalizeKey === idempotencyKey) return invoiceAnswer(invoice);
    if (invoice.status !== 'draft') throw new Error('Only a draft invoice is finalized');
    const finalized = { status: 'open' as const, finalizeKey: idempotencyKey };
    await ctx.db.patch('testInvoices', invoice._id, finalized);
    return invoiceAnswer({ ...invoice, ...finalized });
  },
});

const INVOICE_PREFIX = 'in_fake_';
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

      expire: async (
        sessionId: string,
        { idempotencyKey, stripeAccount }: IdempotentRequest & ConnectedRequest,
      ): Promise<void> => {
        await this.record({
          operation: 'checkout.sessions.expire',
          account: stripeAccount,
          idempotencyKey,
        });
        const session = await this.ctx.runQuery(internal.stripe.fakeGateway.checkoutSession, {
          sessionId,
          account: stripeAccount,
        });
        if (session === null) throw new StripeGatewayError('resource_missing');
        if (session.status !== 'open') throw new StripeGatewayError('checkout_not_open');
        await this.ctx.runMutation(internal.stripe.fakeGateway.expireCheckoutSession, {
          sessionId,
        });
      },
    },
  };

  readonly invoices = {
    create: async (
      { platformBillId, stripeAccountId }: CreateInvoiceParams,
      { idempotencyKey }: IdempotentRequest,
    ): Promise<{ id: string }> => {
      await this.record({ operation: 'invoices.create', account: stripeAccountId, idempotencyKey });
      const id: string = await this.ctx.runMutation(internal.stripe.fakeGateway.createInvoice, {
        platformBillId,
        account: stripeAccountId,
        idempotencyKey,
      });
      return { id };
    },

    retrieve: async (invoiceId: string): Promise<StripeInvoice> => {
      const invoice: StripeInvoice | null = await this.ctx.runQuery(
        internal.stripe.fakeGateway.retrieveInvoice,
        { invoiceId },
      );
      await this.recordInvoiceCall('invoices.retrieve', invoice);
      if (invoice === null) throw new StripeGatewayError('resource_missing');
      return invoice;
    },

    finalize: async (
      invoiceId: string,
      { idempotencyKey }: IdempotentRequest,
    ): Promise<StripeInvoice> => {
      const invoice: StripeInvoice | null = await this.ctx.runMutation(
        internal.stripe.fakeGateway.finalizeInvoice,
        { invoiceId, idempotencyKey },
      );
      await this.recordInvoiceCall('invoices.finalize', invoice, idempotencyKey);
      if (invoice === null) throw new StripeGatewayError('resource_missing');
      return invoice;
    },
  };

  readonly invoiceItems = {
    create: async (
      item: CreateInvoiceItemParams,
      { idempotencyKey }: IdempotentRequest,
    ): Promise<{ id: string }> => {
      await this.record({
        operation: 'invoiceItems.create',
        account: item.stripeAccountId,
        idempotencyKey,
        amount: item.amountCents,
      });
      const id: string = await this.ctx.runMutation(internal.stripe.fakeGateway.createInvoiceItem, {
        ...item,
        idempotencyKey,
      });
      return { id };
    },
  };

  private async recordInvoiceCall(
    operation: 'invoices.retrieve' | 'invoices.finalize',
    invoice: StripeInvoice | null,
    idempotencyKey?: string,
  ): Promise<void> {
    await this.record({
      operation,
      ...(invoice !== null && {
        account: invoice.stripeAccountId ?? undefined,
        amount: invoice.total,
      }),
      ...(idempotencyKey !== undefined && { idempotencyKey }),
    });
  }

  private async record(call: StripeCall): Promise<void> {
    await this.ctx.runMutation(internal.stripe.fakeGateway.recordCall, call);
  }
}
