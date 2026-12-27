import { type Infer, type ObjectType, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  env,
  internalAction,
  internalMutation,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import {
  hasOrgAdminRole,
  organizesTeam,
  requireCaptainOrForbidden,
  requireEntryOrganizerOrForbidden,
  requireOwnEntryOrForbidden,
  requireTeamOrganizerOrForbidden,
  requireUser,
} from './lib/access';
import { authEmailOf } from './lib/authUsers';
import { connectedAccountOf } from './lib/connectedAccounts';
import { refreshTeamConfirmation } from './lib/feeAssessmentWrites';
import { forbidden } from './lib/forbidden';
import { adjustmentText, playerAdjustments } from './lib/paymentAdjustments';
import { offlinePlayerPaymentsOfTeam } from './lib/offlinePayments';
import { paymentRefused } from './lib/paymentRefusal';
import {
  BANK_PAYMENT_CHECK_INTERVAL_MS,
  CHECKOUT_CHECK_INTERVAL_MS,
  CHECKOUT_CHECKS_LIFETIME_MS,
  checkoutSessionParams,
  checkoutSessionParamsValidator,
  FIRST_CHECKOUT_CHECK_MS,
  newestPlayerPayment,
  newestTeamPayment,
  playerPaymentsOfTeam,
  SHORTEST_CHECKOUT_MS,
  SIMULATED_CHECKOUT_CHECK_MS,
  type PaymentStatus,
} from './lib/payments';
import {
  applyCheckoutSession,
  closeUnpaid,
  reservePlayerPayment,
  reserveTeamPayment,
  storeSession,
  type CheckoutOrigin,
  type CheckoutResult,
  type PaymentPayer,
} from './lib/paymentWrites';
import { playerCharge, pricedPlayers } from './lib/playerCharge';
import type { Priced } from './lib/priced';
import { rosteredEntriesInTeamParent } from './lib/rosterWrites';
import { shownCharge, shownChargeFields, type ShownCharge } from './lib/shownCharge';
import { paymentsConfigured, paymentsSimulated } from './lib/stripeConfig';
import { pricedTeam, teamCharge } from './lib/teamCharge';
import { playerPricePaid, teamPricePaid, type PricePaid } from './lib/teamConfirmation';
import { paymentsAvailability, paymentsAvailabilityValidator } from './payments/availability';
import {
  offlineQuoteValidator,
  quoteOffline,
  recordOfflinePayment,
  type OfflineQuote,
  type OfflineTarget,
} from './payments/offline';
import { newEntryQuoteValidator, quoteNewEntry } from './payments/playerEntry';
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

/** Beside `paid`, for a price an organizer marked paid offline, so a page from before the mark still shows it paid. */
const paidOfflineField = { paidOffline: v.optional(v.literal(true)) };

const paymentFields = {
  ...paidOfflineField,
  paymentId: v.union(v.null(), v.id('payments')),
  ...shownChargeFields,
  /** Refunds and disputes in words, each a line of its own, so a page from before a new word still shows it. */
  adjustments: v.optional(v.array(v.string())),
};

const paymentStateValidator = v.union(
  v.literal('due'),
  v.literal('pending'),
  v.literal('processing'),
  v.literal('paid'),
  v.literal('failed'),
);

const teamPaymentValidator = v.object({
  state: paymentStateValidator,
  ...paymentFields,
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
    const shown = await shownPayment(
      await teamPricePaid(ctx, teamId),
      priced,
      (status) => newestTeamPayment(ctx, teamId, status),
      async () => shownCharge(priced, (await teamCharge(ctx, priced)).fee),
    );
    const paid = await newestTeamPayment(ctx, teamId, 'paid');
    const text = paid && adjustmentText(paid);
    const account = await connectedAccountOf(ctx, team.organizationId);
    return {
      ...shown,
      ...(text !== null && { adjustments: [text] }),
      availability: paymentsAvailability(account),
    };
  },
});

const ownPlayerPaymentValidator = v.object({
  rosterEntryId: v.id('rosterEntries'),
  /** Whether the entry's place is paid for, which the team's payment can do before its player price is paid. */
  active: v.boolean(),
  /** Set on a minor's entry, which only its guardian reads here. */
  minorName: v.optional(v.string()),
  state: v.union(paymentStateValidator, v.literal('team_payment_in_progress')),
  ...paymentFields,
});

const playerPriceStateValidator = v.union(
  v.literal('due'),
  v.literal('processing'),
  v.literal('paid'),
);

const playerPaymentsValidator = v.object({
  /** The caller's own entry, then their minors'. */
  own: v.array(ownPlayerPaymentValidator),
  /** Every rostered entry, for the captain and the league's organizers only. It holds no price. */
  rows: v.optional(
    v.array(
      v.object({
        rosterEntryId: v.id('rosterEntries'),
        state: playerPriceStateValidator,
        ...paidOfflineField,
        /** For the league's organizers: a player's refund or dispute is not the captain's to see. */
        adjustments: paymentFields.adjustments,
      }),
    ),
  ),
  /** Set for the league's organizers, who may mark a player's price paid offline; a captain may not. */
  viewerCanMarkOffline: v.optional(v.literal(true)),
  availability: paymentsAvailabilityValidator,
  /** For another entry the caller adds; `null` for someone with no entry, who may not add one. */
  newEntry: v.union(v.null(), newEntryQuoteValidator),
});

type OwnPlayerPayment = Infer<typeof ownPlayerPaymentValidator>;
type PlayerPayments = Infer<typeof playerPaymentsValidator>;

export const playerPayments = query({
  args: { teamId: v.id('teams') },
  returns: v.union(v.null(), playerPaymentsValidator),
  handler: async (ctx, { teamId }): Promise<PlayerPayments | null> => {
    const user = await requireUser(ctx);
    const team = await ctx.db.get('teams', teamId);
    if (!team) throw forbidden();
    const ownEntries = (await rosteredEntriesInTeamParent(ctx, team, user._id)).filter(
      (entry) => entry.teamId === teamId,
    );
    const organizes = await organizesTeam(ctx, user._id, team);
    const seesEveryRow = organizes || team.captainUserId === user._id;
    if (ownEntries.length === 0 && !seesEveryRow) throw forbidden();
    const priced = await pricedPlayers(ctx, team);
    if (priced === null) return null;
    const account = await connectedAccountOf(ctx, team.organizationId);
    const ownAdjustments = await playerAdjustments(ctx, teamId, ownEntries);
    return {
      own: await Promise.all(
        ownEntries.map(async (entry) => ({
          ...(await ownPlayerPayment(ctx, priced, entry)),
          ...adjustmentsOf(ownAdjustments, entry),
        })),
      ),
      ...(seesEveryRow && { rows: await playerPriceStates(ctx, teamId, organizes) }),
      ...(organizes && { viewerCanMarkOffline: true as const }),
      availability: paymentsAvailability(account),
      newEntry: ownEntries.length > 0 ? await quoteNewEntry(ctx, priced) : null,
    };
  },
});

function adjustmentsOf(
  adjustments: ReadonlyMap<Id<'rosterEntries'>, string[]>,
  { _id }: Doc<'rosterEntries'>,
): { adjustments?: string[] } {
  const texts = adjustments.get(_id) ?? [];
  return texts.length === 0 ? {} : { adjustments: texts };
}

async function ownPlayerPayment(
  ctx: QueryCtx,
  priced: Priced,
  entry: Doc<'rosterEntries'>,
): Promise<OwnPlayerPayment> {
  const charge = await playerCharge(ctx, priced, entry);
  const shown = await shownPayment(
    await playerPricePaid(ctx, entry._id),
    priced,
    (status) => newestPlayerPayment(ctx, entry._id, status),
    () => shownCharge(priced, charge.fee),
  );
  const isDue = shown.state === 'due' || shown.state === 'failed';
  return {
    rosterEntryId: entry._id,
    active: charge.active,
    ...(entry.minorName !== undefined && { minorName: entry.minorName }),
    ...shown,
    ...(isDue && charge.heldByTeamPayment && { state: 'team_payment_in_progress' as const }),
  };
}

async function playerPriceStates(
  ctx: QueryCtx,
  teamId: Id<'teams'>,
  withAdjustments: boolean,
): Promise<NonNullable<PlayerPayments['rows']>> {
  const [entries, paid, pending, offline] = await Promise.all([
    ctx.db
      .query('rosterEntries')
      .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'rostered'))
      .collect(),
    playerPaymentsOfTeam(ctx, teamId, 'paid'),
    playerPaymentsOfTeam(ctx, teamId, 'pending'),
    offlinePlayerPaymentsOfTeam(ctx, teamId),
  ]);
  const paidIds = new Set(paid.map(({ rosterEntryId }) => rosterEntryId));
  const processingIds = new Set(
    pending
      .filter(({ checkoutCompletedAt }) => checkoutCompletedAt !== undefined)
      .map(({ rosterEntryId }) => rosterEntryId),
  );
  const offlineIds = new Set(offline.map(({ rosterEntryId }) => rosterEntryId));
  const stateOf = ({ _id }: Doc<'rosterEntries'>) => {
    if (offlineIds.has(_id)) return { state: 'paid' as const, paidOffline: true as const };
    if (paidIds.has(_id)) return { state: 'paid' as const };
    return { state: processingIds.has(_id) ? ('processing' as const) : ('due' as const) };
  };
  const adjustments = await playerAdjustments(ctx, teamId, withAdjustments ? entries : []);
  return entries.map((entry) => ({
    rosterEntryId: entry._id,
    ...stateOf(entry),
    ...adjustmentsOf(adjustments, entry),
  }));
}

type NewestPayment = (status: PaymentStatus) => Promise<Doc<'payments'> | null>;

async function shownPayment(
  pricePaid: PricePaid | null,
  { priceCents }: Priced,
  newest: NewestPayment,
  chargeNow: () => ShownCharge | Promise<ShownCharge>,
): Promise<Omit<TeamPayment, 'availability'>> {
  if (pricePaid === 'offline') {
    // The organizer took the price itself, so no fee is shown even where a Checkout shows one.
    const charge = { paymentId: null, priceCents, amountCents: priceCents };
    return { state: 'paid', paidOffline: true, ...charge };
  }
  const [paid, pending, failed, expired] = await Promise.all([
    newest('paid'),
    newest('pending'),
    newest('failed'),
    newest('expired'),
  ]);
  if (paid !== null) return { state: 'paid', ...storedCharge(paid) };
  if (pending !== null && isFixed(pending)) {
    const state = pending.checkoutCompletedAt === undefined ? 'pending' : 'processing';
    return { state, ...storedCharge(pending) };
  }
  const failedLast =
    failed !== null && (expired === null || failed._creationTime > expired._creationTime);
  return {
    state: failedLast && pending === null ? 'failed' : 'due',
    paymentId: null,
    ...(await chargeNow()),
  };
}

/** Its Checkout can no longer change, so the payer pays what was stored, whoever joins since. */
function isFixed(pending: Doc<'payments'>): boolean {
  return pending.checkoutSessionId !== undefined;
}

function storedCharge(payment: Doc<'payments'>): ShownCharge & Pick<TeamPayment, 'paymentId'> {
  return {
    paymentId: payment._id,
    priceCents: payment.base,
    amountCents: payment.amount,
    ...(payment.shownToPayer && payment.owed > 0 && { platformFeeCents: payment.owed }),
  };
}

const checkoutTargetValidator = v.union(
  v.object({ kind: v.literal('team'), teamId: v.id('teams') }),
  v.object({ kind: v.literal('player'), rosterEntryId: v.id('rosterEntries') }),
);

type CheckoutTarget = Infer<typeof checkoutTargetValidator>;

/** Convex takes no union as the whole argument, so `checkoutTarget` refuses what the union would. */
const startArgs = {
  kind: v.union(v.literal('team'), v.literal('player')),
  teamId: v.optional(v.id('teams')),
  rosterEntryId: v.optional(v.id('rosterEntries')),
};

function checkoutTarget({
  kind,
  teamId,
  rosterEntryId,
}: ObjectType<typeof startArgs>): CheckoutTarget {
  if (kind === 'team' && teamId !== undefined && rosterEntryId === undefined) {
    return { kind, teamId };
  }
  if (kind === 'player' && rosterEntryId !== undefined && teamId === undefined) {
    return { kind, rosterEntryId };
  }
  throw new Error('A payment is for one team or for one roster entry');
}

const reservedCheckoutValidator = v.union(
  v.object({ kind: v.literal('open'), url: v.string() }),
  v.object({
    kind: v.literal('create'),
    stripeAccountId: v.string(),
    params: checkoutSessionParamsValidator,
  }),
);

type ReservedCheckout = Infer<typeof reservedCheckoutValidator>;

/** `reserve` refuses anyone who may not pay for the target, in the transaction that reserves. */
function requireReservedCheckout(
  ctx: ActionCtx,
  target: CheckoutTarget,
): Promise<ReservedCheckout> {
  return ctx.runMutation(internal.payments.reserve, { target });
}

export const start = action({
  args: startArgs,
  returns: v.object({ url: v.string() }),
  handler: async (ctx, args): Promise<{ url: string }> => {
    const checkout = await requireReservedCheckout(ctx, checkoutTarget(args));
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
  args: { target: checkoutTargetValidator },
  returns: reservedCheckoutValidator,
  handler: async (ctx, { target }): Promise<ReservedCheckout> => {
    await requireUser(ctx);
    return target.kind === 'team'
      ? reserveForTeam(ctx, target.teamId)
      : reserveForPlayer(ctx, target.rosterEntryId);
  },
});

async function reserveForTeam(ctx: MutationCtx, teamId: Id<'teams'>): Promise<ReservedCheckout> {
  const { user, team } = await requireCaptainOrForbidden(ctx, teamId);
  const priced = await pricedTeam(ctx, team);
  if (priced === null) throw paymentRefused('not_priced');
  return reserveCheckout(ctx, user, team, {
    pricePaid: () => teamPricePaid(ctx, teamId),
    newest: (status) => newestTeamPayment(ctx, teamId, status),
    reserve: (payer, origin) => reserveTeamPayment(ctx, priced, payer, origin),
  });
}

async function reserveForPlayer(
  ctx: MutationCtx,
  rosterEntryId: Id<'rosterEntries'>,
): Promise<ReservedCheckout> {
  const { user, entry, team } = await requireOwnEntryOrForbidden(ctx, rosterEntryId);
  if (entry.status !== 'rostered') throw paymentRefused('not_rostered');
  const priced = await pricedPlayers(ctx, team);
  if (priced === null) throw paymentRefused('not_priced');
  return reserveCheckout(ctx, user, team, {
    pricePaid: () => playerPricePaid(ctx, rosterEntryId),
    newest: (status) => newestPlayerPayment(ctx, rosterEntryId, status),
    requirePlace: async () => {
      // A place the team has paid for is taken first, so the entry's fee is not charged again.
      await refreshTeamConfirmation(ctx, team._id);
      const { heldByTeamPayment } = await playerCharge(ctx, priced, entry);
      if (heldByTeamPayment) throw paymentRefused('payment_in_progress');
    },
    reserve: (payer, origin) => reservePlayerPayment(ctx, priced, entry, payer, origin),
  });
}

interface CheckoutSubject {
  pricePaid: () => Promise<PricePaid | null>;
  newest: NewestPayment;
  requirePlace?: () => Promise<void>;
  reserve: (payer: PaymentPayer, origin: CheckoutOrigin) => Promise<Doc<'payments'>>;
}

/** Every refusal comes before anything is reserved. */
async function reserveCheckout(
  ctx: MutationCtx,
  user: Doc<'users'>,
  team: Doc<'teams'>,
  { pricePaid, newest, requirePlace, reserve: reservePayment }: CheckoutSubject,
): Promise<ReservedCheckout> {
  if ((await pricePaid()) !== null) throw paymentRefused('already_paid');
  const pending = await newest('pending');
  if (pending?.checkoutCompletedAt !== undefined) throw paymentRefused('payment_processing');
  await requirePlace?.();
  const origin = await requireOpenPayments(ctx, team);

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
  const payment = await reservePayment(payer, origin);
  await ctx.scheduler.runAt(
    payment.checkoutExpiresAt + FIRST_CHECKOUT_CHECK_MS,
    internal.payments.checkCheckout,
    { paymentId: payment._id },
  );
  return createCheckout(payment);
}

async function requireOpenPayments(
  ctx: MutationCtx,
  { organizationId }: Doc<'teams'>,
): Promise<CheckoutOrigin> {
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

/** Convex takes no union as the whole argument, so `requireOfflineTarget` refuses what the union would. */
const offlineTargetArgs = {
  teamId: v.optional(v.id('teams')),
  rosterEntryId: v.optional(v.id('rosterEntries')),
};

async function requireOfflineTarget(
  ctx: QueryCtx,
  { teamId, rosterEntryId }: ObjectType<typeof offlineTargetArgs>,
): Promise<{ user: Doc<'users'>; target: OfflineTarget }> {
  if (teamId !== undefined && rosterEntryId === undefined) {
    const { user, team } = await requireTeamOrganizerOrForbidden(ctx, teamId);
    return { user, target: { kind: 'team', team } };
  }
  if (rosterEntryId !== undefined && teamId === undefined) {
    const { user, team, entry } = await requireEntryOrganizerOrForbidden(ctx, rosterEntryId);
    return { user, target: { kind: 'player', team, entry } };
  }
  throw new Error('An offline payment is for one team or for one roster entry');
}

/** What marking the price paid offline would bill the organization, or why it can't be marked. */
export const offlineQuote = query({
  args: offlineTargetArgs,
  returns: offlineQuoteValidator,
  handler: async (ctx, args): Promise<OfflineQuote> => {
    const { target } = await requireOfflineTarget(ctx, args);
    return {
      ...(await quoteOffline(ctx, target)),
      viewerIsOrgAdmin: await hasOrgAdminRole(ctx, target.team.organizationId),
    };
  },
});

/** Records that the team price or the player price was paid outside the platform, and bills the fee. It can't be undone. */
export const markOffline = mutation({
  args: offlineTargetArgs,
  returns: v.object({ feeCents: v.number() }),
  handler: async (ctx, args): Promise<{ feeCents: number }> => {
    const { user, target } = await requireOfflineTarget(ctx, args);
    return { feeCents: await recordOfflinePayment(ctx, target, user._id) };
  },
});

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
