import type Stripe from 'stripe';
import { internal } from '../_generated/api';
import type { Doc } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import type { StripeEventOutcome } from '../lib/stripeEvents';
import { canBeBilled } from '../lib/connectedAccounts';
import { closePendingFees } from '../lib/platformBillWrites';
import { periodOf } from '../lib/platformBills';
import { billsPlatformFees } from '../lib/stripeConfig';
import { applyDisputeEvent, applyRefundEvent } from './adjustmentEvents';
import { applyCheckoutEvent } from './checkoutEvents';
import { applyInvoiceEvent } from './invoiceEvents';

export type PlatformEventHandler = (
  ctx: MutationCtx,
  event: Stripe.Event,
) => Promise<StripeEventOutcome>;

export type ConnectEventHandler = (
  ctx: MutationCtx,
  event: Stripe.Event,
  connectedAccount: Doc<'connectedAccounts'>,
) => Promise<StripeEventOutcome>;

const checkAccount: ConnectEventHandler = async (ctx, _event, { _id }) => {
  await ctx.scheduler.runAfter(0, internal.stripeConnect.syncAccount, { connectedAccountId: _id });
  return 'applied';
};

const disconnectAccount: ConnectEventHandler = async (ctx, _event, account) => {
  const { _id, organizationId, status } = account;
  if (status === 'disconnected') return 'applied';
  if (canBeBilled(account) && billsPlatformFees()) {
    const platformBillId = await closePendingFees(ctx, {
      organizationId,
      period: periodOf(Date.now()),
      stripeAccountId: account.stripeAccountId,
      closedOnDisconnect: true,
    });
    if (platformBillId !== null) {
      await ctx.scheduler.runAfter(0, internal.platformBills.sendBill, { platformBillId });
    }
  }
  await ctx.db.patch('connectedAccounts', _id, { status: 'disconnected', updatedAt: Date.now() });
  await ctx.scheduler.runAfter(0, internal.payments.expireOpenCheckouts, { organizationId });
  return 'applied';
};

const flagFeeRefund: PlatformEventHandler = () => Promise.resolve('owner_review');

export const PLATFORM_EVENT_HANDLERS: ReadonlyMap<string, PlatformEventHandler> = new Map([
  ['application_fee.refunded', flagFeeRefund],
  ['invoice.finalized', applyInvoiceEvent],
  ['invoice.paid', applyInvoiceEvent],
  ['invoice.payment_failed', applyInvoiceEvent],
  ['invoice.voided', applyInvoiceEvent],
  ['invoice.marked_uncollectible', applyInvoiceEvent],
]);

export const CONNECT_EVENT_HANDLERS: ReadonlyMap<string, ConnectEventHandler> = new Map([
  ['account.updated', checkAccount],
  ['account.application.deauthorized', disconnectAccount],
  ['checkout.session.completed', applyCheckoutEvent],
  ['checkout.session.async_payment_succeeded', applyCheckoutEvent],
  ['checkout.session.async_payment_failed', applyCheckoutEvent],
  ['checkout.session.expired', applyCheckoutEvent],
  ['charge.refunded', applyRefundEvent],
  ['charge.dispute.created', applyDisputeEvent],
  ['charge.dispute.updated', applyDisputeEvent],
  ['charge.dispute.closed', applyDisputeEvent],
]);
