import { type Infer, type ObjectType, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  env,
  internalAction,
  internalMutation,
  query,
  type ActionCtx,
  type MutationCtx,
} from './_generated/server';
import { requireCaptainOrForbidden, requireUser } from './lib/access';
import { authEmailOf } from './lib/authUsers';
import { connectedAccountOf } from './lib/connectedAccounts';
import { paymentRefused } from './lib/paymentRefusal';
import {
  BANK_PAYMENT_CHECK_INTERVAL_MS,
  CHECKOUT_CHECK_INTERVAL_MS,
  CHECKOUT_CHECKS_LIFETIME_MS,
  checkoutSessionParams,
  checkoutSessionParamsValidator,
  FIRST_CHECKOUT_CHECK_MS,
  newestTeamPayment,
  SHORTEST_CHECKOUT_MS,
  SIMULATED_CHECKOUT_CHECK_MS,
} from './lib/payments';
import {
  applyCheckoutSession,
  closeUnpaid,
  reserveTeamPayment,
  storeSession,
  type CheckoutResult,
} from './lib/paymentWrites';
import { paymentsConfigured, paymentsSimulated } from './lib/stripeConfig';
import { pricedTeam, teamCharge, type PricedTeam } from './lib/teamCharge';
import { paymentsAvailability, paymentsAvailabilityValidator } from './payments/availability';
import {
  gatewayFailureReason,
  stripeGateway,
  type StripeCheckoutSession,
  type StripeCheckoutSessionState,
} from './stripe/gateway';

export const configured = query({
  args: {},
  returns: v.object({ configured: v.boolean(), simulated: v.boolean() }),
  handler: async (ctx) => {
    await requireUser(ctx);
    return { configured: paymentsConfigured(), simulated: paymentsSimulated() };
  },
});

const teamPaymentValidator = v.object({
  state: v.union(
    v.literal('due'),
    v.literal('pending'),
    v.literal('processing'),
    v.literal('paid'),
    v.literal('failed'),
  ),
  paymentId: v.union(v.null(), v.id('payments')),
  priceCents: v.number(),
  amountCents: v.number(),
  platformFeeCents: v.optional(v.number()),
  availability: paymentsAvailabilityValidator,
});

type TeamPayment = Infer<typeof teamPaymentValidator>;

export const teamPayment = query({
  args: { teamId: v.id('teams') },
  returns: v.union(v.null(), teamPaymentValidator),
  handler: async (ctx, { teamId }): Promise<TeamPayment | null> => {
    const { team } = await requireCaptainOrForbidden(ctx, teamId);
    const priced = await pricedTeam(ctx, team);
    if (priced === null) return null;
    const [paid, pending, failed, expired] = await Promise.all([
      newestTeamPayment(ctx, teamId, 'paid'),
      newestTeamPayment(ctx, teamId, 'pending'),
      newestTeamPayment(ctx, teamId, 'failed'),
      newestTeamPayment(ctx, teamId, 'expired'),
    ]);
    const availability = paymentsAvailability(await connectedAccountOf(ctx, team.organizationId));
    if (paid !== null) return { state: 'paid', ...storedCharge(paid), availability };
    if (pending !== null && isFixed(pending)) {
      const state = pending.checkoutCompletedAt === undefined ? 'pending' : 'processing';
      return { state, ...storedCharge(pending), availability };
    }
    const failedLast =
      failed !== null && (expired === null || failed._creationTime > expired._creationTime);
    return {
      state: failedLast && pending === null ? 'failed' : 'due',
      paymentId: null,
      ...(await currentCharge(ctx, priced)),
      availability,
    };
  },
});

/** Its Checkout can no longer change, so the payer pays what was stored, whoever joins since. */
function isFixed(pending: Doc<'payments'>): boolean {
  return pending.checkoutSessionId !== undefined;
}

type ShownCharge = Pick<TeamPayment, 'priceCents' | 'amountCents' | 'platformFeeCents'>;

function storedCharge(payment: Doc<'payments'>): ShownCharge & Pick<TeamPayment, 'paymentId'> {
  return {
    paymentId: payment._id,
    priceCents: payment.base,
    amountCents: payment.amount,
    ...(payment.shownToPayer && payment.owed > 0 && { platformFeeCents: payment.owed }),
  };
}

async function currentCharge(
  ctx: Parameters<typeof teamCharge>[0],
  priced: PricedTeam,
): Promise<ShownCharge> {
  const { fee } = await teamCharge(ctx, priced);
  return {
    priceCents: priced.priceCents,
    amountCents: fee.amount,
    ...(priced.fees.feeShownToPayer && fee.owed > 0 && { platformFeeCents: fee.owed }),
  };
}

const checkoutArgs = { kind: v.literal('team'), teamId: v.id('teams') };

const reservedCheckoutValidator = v.union(
  v.object({ kind: v.literal('open'), url: v.string() }),
  v.object({
    kind: v.literal('create'),
    stripeAccountId: v.string(),
    params: checkoutSessionParamsValidator,
  }),
);

type ReservedCheckout = Infer<typeof reservedCheckoutValidator>;

/** `reserve` refuses anyone but the team's captain, in the transaction that reserves. */
function requireReservedCheckout(
  ctx: ActionCtx,
  target: ObjectType<typeof checkoutArgs>,
): Promise<ReservedCheckout> {
  return ctx.runMutation(internal.payments.reserve, target);
}

export const start = action({
  args: checkoutArgs,
  returns: v.object({ url: v.string() }),
  handler: async (ctx, target): Promise<{ url: string }> => {
    const checkout = await requireReservedCheckout(ctx, target);
    if (checkout.kind === 'open') return { url: checkout.url };

    const { stripeAccountId, params } = checkout;
    let session: StripeCheckoutSession;
    try {
      session = await stripeGateway(ctx).checkout.sessions.create(params, {
        idempotencyKey: `checkout:${params.paymentId}`,
        stripeAccount: stripeAccountId,
      });
    } catch (error) {
      console.error(
        `Checkout Session not created for payment ${params.paymentId}: ${gatewayFailureReason(error)}`,
      );
      throw paymentRefused('checkout_failed');
    }
    const stored: boolean = await ctx.runMutation(internal.payments.storeCheckoutSession, {
      paymentId: params.paymentId,
      sessionId: session.id,
      url: session.url,
    });
    if (!stored) throw paymentRefused('checkout_replaced');
    return { url: session.url };
  },
});

export const reserve = internalMutation({
  args: checkoutArgs,
  returns: reservedCheckoutValidator,
  handler: async (ctx, { teamId }): Promise<ReservedCheckout> => {
    await requireUser(ctx);
    const { user, team } = await requireCaptainOrForbidden(ctx, teamId);
    const priced = await pricedTeam(ctx, team);
    if (priced === null) throw paymentRefused('not_priced');
    if ((await newestTeamPayment(ctx, teamId, 'paid')) !== null) {
      throw paymentRefused('already_paid');
    }
    const pending = await newestTeamPayment(ctx, teamId, 'pending');
    if (pending?.checkoutCompletedAt !== undefined) throw paymentRefused('payment_processing');
    const { stripeAccountId, siteUrl } = await requireOpenPayments(ctx, team);

    if (pending !== null) {
      const timeLeft = pending.checkoutExpiresAt - Date.now();
      // Its Checkout names the payer's email, and the captaincy can pass to someone else.
      const isPayer = pending.payerUserId === user._id;
      if (pending.checkoutUrl !== undefined) {
        if (!isPayer || timeLeft <= 0) throw paymentRefused('checkout_expiring');
        return { kind: 'open', url: pending.checkoutUrl };
      }
      if (isPayer && timeLeft >= SHORTEST_CHECKOUT_MS) return createCheckout(pending);
      await closeUnpaid(ctx, pending, 'expired');
    }

    const payer = { userId: user._id, email: await authEmailOf(ctx, user.authUserId) };
    const payment = await reserveTeamPayment(ctx, priced, payer, { stripeAccountId, siteUrl });
    await ctx.scheduler.runAt(
      payment.checkoutExpiresAt + FIRST_CHECKOUT_CHECK_MS,
      internal.payments.checkCheckout,
      { paymentId: payment._id },
    );
    return createCheckout(payment);
  },
});

async function requireOpenPayments(
  ctx: MutationCtx,
  { organizationId }: Doc<'teams'>,
): Promise<{ stripeAccountId: string; siteUrl: string }> {
  const account = await connectedAccountOf(ctx, organizationId);
  const availability = paymentsAvailability(account);
  if (availability === 'not_configured') throw paymentRefused('payments_not_configured');
  if (availability === 'unavailable' || account?.stripeAccountId === undefined) {
    throw paymentRefused('payments_unavailable');
  }
  if (!env.SITE_URL) throw paymentRefused('site_url_unset');
  return { stripeAccountId: account.stripeAccountId, siteUrl: env.SITE_URL };
}

function createCheckout(payment: Doc<'payments'>): ReservedCheckout {
  return {
    kind: 'create',
    stripeAccountId: payment.stripeAccountId,
    params: checkoutSessionParams(payment),
  };
}

export const storeCheckoutSession = internalMutation({
  args: { paymentId: v.id('payments'), sessionId: v.string(), url: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { paymentId, ...session }): Promise<boolean> => {
    const stored = await storeSession(ctx, paymentId, session);
    if (stored && paymentsSimulated()) {
      await ctx.scheduler.runAfter(SIMULATED_CHECKOUT_CHECK_MS, internal.payments.checkCheckout, {
        paymentId,
      });
    }
    return stored;
  },
});

const dueCheckValidator = v.object({
  sessionId: v.string(),
  stripeAccountId: v.string(),
  nextCheckId: v.id('_scheduled_functions'),
});

type DueCheck = Infer<typeof dueCheckValidator>;

/** The next check is scheduled first: an action that stops early is never run again. */
export const beginCheck = internalMutation({
  args: { paymentId: v.id('payments') },
  returns: v.union(v.null(), dueCheckValidator),
  handler: async (ctx, { paymentId }): Promise<DueCheck | null> => {
    const payment = await ctx.db.get('payments', paymentId);
    if (payment?.status !== 'pending') return null;
    const { checkoutSessionId, checkoutExpiresAt, stripeAccountId } = payment;
    if (checkoutSessionId === undefined) {
      await closeUnpaid(ctx, payment, 'expired');
      return null;
    }
    if (Date.now() >= checkoutExpiresAt + CHECKOUT_CHECKS_LIFETIME_MS) {
      console.warn(`Checkout check stopped with payment ${paymentId} still pending`);
      return null;
    }
    const nextCheckId: Id<'_scheduled_functions'> = await ctx.scheduler.runAfter(
      CHECKOUT_CHECK_INTERVAL_MS,
      internal.payments.checkCheckout,
      { paymentId },
    );
    return { sessionId: checkoutSessionId, stripeAccountId, nextCheckId };
  },
});

const checkoutResultValidator = v.union(
  v.literal('open'),
  v.literal('processing'),
  v.literal('paid'),
  v.literal('failed'),
  v.literal('expired'),
);

export const finishCheck = internalMutation({
  args: {
    paymentId: v.id('payments'),
    nextCheckId: v.id('_scheduled_functions'),
    sessionId: v.string(),
    amountTotal: v.union(v.null(), v.number()),
    currency: v.union(v.null(), v.string()),
    paymentIntentId: v.union(v.null(), v.string()),
    result: checkoutResultValidator,
  },
  returns: v.null(),
  handler: async (ctx, { paymentId, nextCheckId, ...session }) => {
    const payment = await ctx.db.get('payments', paymentId);
    if (payment === null) throw new Error('No payment has this id');
    const outcome = await applyCheckoutSession(ctx, payment, {
      organizationId: payment.organizationId,
      stripeAccountId: payment.stripeAccountId,
      ...session,
    });
    if (outcome !== 'applied') {
      console.warn(`Checkout check of payment ${paymentId}: ${outcome}`);
    } else if (session.result === 'open') {
      return null;
    }
    await ctx.scheduler.cancel(nextCheckId);
    if (outcome === 'applied' && session.result === 'processing') {
      await ctx.scheduler.runAfter(
        BANK_PAYMENT_CHECK_INTERVAL_MS,
        internal.payments.checkCheckout,
        { paymentId },
      );
    }
    return null;
  },
});

/** Asks Stripe about a payment whose events may have been lost. */
export const checkCheckout = internalAction({
  args: { paymentId: v.id('payments') },
  returns: v.null(),
  handler: async (ctx, { paymentId }): Promise<null> => {
    const check: DueCheck | null = await ctx.runMutation(internal.payments.beginCheck, {
      paymentId,
    });
    if (check === null) return null;
    const { sessionId, stripeAccountId, nextCheckId } = check;
    let session: StripeCheckoutSessionState;
    try {
      session = await stripeGateway(ctx).checkout.sessions.retrieve(sessionId, {
        stripeAccount: stripeAccountId,
      });
    } catch (error) {
      console.error(
        `Checkout check failed for payment ${paymentId}: ${gatewayFailureReason(error)}`,
      );
      return null;
    }
    await ctx.runMutation(internal.payments.finishCheck, {
      paymentId,
      nextCheckId,
      sessionId: session.id,
      amountTotal: session.amountTotal,
      currency: session.currency,
      paymentIntentId: session.paymentIntent?.id ?? null,
      result: checkoutResultOf(session),
    });
    return null;
  },
});

const FAILED_INTENT_STATUSES: readonly string[] = ['requires_payment_method', 'canceled'];

function checkoutResultOf({
  status,
  paymentStatus,
  paymentIntent,
}: StripeCheckoutSessionState): CheckoutResult {
  if (status === 'expired') return 'expired';
  if (status !== 'complete') return 'open';
  if (paymentStatus === 'paid') return 'paid';
  return paymentIntent !== null && FAILED_INTENT_STATUSES.includes(paymentIntent.status)
    ? 'failed'
    : 'processing';
}
