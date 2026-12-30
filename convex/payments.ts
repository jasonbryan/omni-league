import { type Infer, type ObjectType, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  env,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from './_generated/server';
import {
  membershipOf,
  organizesTeam,
  requireCaptainOrForbidden,
  requireEntryOrganizerOrForbidden,
  requireFreeAgentOrganizerOrForbidden,
  requireOrgAdminOrForbidden,
  requireOwnEntryOrForbidden,
  requireOwnFreeAgentOrForbidden,
  requireOwnRegistrationOrForbidden,
  requireRegistrationOrganizerOrForbidden,
  requireTeamOrganizerOrForbidden,
  requireUser,
} from './lib/access';
import { authEmailOf } from './lib/authUsers';
import { feeLimitOf } from './lib/billedFeeCap';
import { withFeeLimit } from './lib/billingRestrictions';
import { connectedAccountOf, hasActiveAccount, isUnconfirmed } from './lib/connectedAccounts';
import { refreshTeamConfirmation } from './lib/feeAssessmentWrites';
import { forbidden } from './lib/forbidden';
import { listOpenDisputes, openDisputesValidator, type OpenDisputes } from './lib/openDisputes';
import { adjustmentText, playerAdjustments } from './lib/paymentAdjustments';
import { paymentRefused } from './lib/paymentRefusal';
import {
  BANK_PAYMENT_CHECK_INTERVAL_MS,
  CHECKOUT_CHECK_INTERVAL_MS,
  CHECKOUT_CHECKS_LIFETIME_MS,
  checkoutSessionParams,
  checkoutSessionParamsValidator,
  FIRST_CHECKOUT_CHECK_MS,
  FIRST_EXPIRE_RETRY_MS,
  hasOpenCheckout,
  newestFreeAgentPayment,
  newestPlayerPayment,
  newestRegistrationPayment,
  newestTeamPayment,
  SHORTEST_CHECKOUT_MS,
  SIMULATED_CHECKOUT_CHECK_MS,
} from './lib/payments';
import {
  applyCheckoutSession,
  closeUnpaid,
  markPaid,
  reserveFreeAgentPayment,
  reservePlayerPayment,
  reserveRegistrationPayment,
  reserveTeamPayment,
  storeSession,
  type CheckoutOrigin,
  type CheckoutResult,
  type PaymentPayer,
} from './lib/paymentWrites';
import { mayInOrganization } from './lib/permissions';
import { playerCharge, pricedPlayers } from './lib/playerCharge';
import type { Priced } from './lib/priced';
import {
  registrationIdFields,
  registrationRefValidator,
  type RegistrationRef,
} from './lib/registrationRef';
import { rosteredEntriesInTeamParent } from './lib/rosterWrites';
import { shownCharge } from './lib/shownCharge';
import { paymentsConfigured, paymentsSimulated } from './lib/stripeConfig';
import { pricedTeam, teamCharge } from './lib/teamCharge';
import {
  playerPricePaid,
  playerPriceStates,
  rosteredEntriesOf,
  teamPricePaid,
  type PricePaid,
} from './lib/teamConfirmation';
import { paymentsAvailability, paymentsAvailabilityValidator } from './payments/availability';
import { freeAgentPricePaid, pricedFreeAgents } from './payments/freeAgent';
import {
  offlineQuoteValidator,
  organizationOf,
  quoteOffline,
  recordOfflinePayment,
  type OfflineQuote,
  type OfflineTarget,
} from './payments/offline';
import { newEntryQuoteValidator, quoteNewEntry } from './payments/playerEntry';
import { pricedRegistration, registrationPricePaid } from './payments/registration';
import {
  adjustmentsField,
  paidOfflineField,
  paymentStateValidator,
  shownPayment,
  shownPaymentFields,
  type NewestPayment,
} from './payments/shownPayment';
import {
  gatewayFailureReason,
  isFinalFailure,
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

/** The disputes of the organization's payments that Stripe has not closed, on every account it has had. */
export const openDisputes = query({
  args: { organizationId: v.id('organizations') },
  returns: openDisputesValidator,
  handler: async (ctx, { organizationId }): Promise<OpenDisputes> => {
    await requireOrgAdminOrForbidden(ctx, organizationId, 'viewPayments');
    return listOpenDisputes(ctx, organizationId);
  },
});

const teamPaymentValidator = v.object({
  state: paymentStateValidator,
  ...shownPaymentFields,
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
      ctx,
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
  ...shownPaymentFields,
});

const playerPriceStateValidator = v.union(
  v.literal('due'),
  v.literal('processing'),
  v.literal('paid'),
);

const playerPaymentsValidator = v.object({
  /** The caller's own entry, then their minors'. */
  own: v.array(ownPlayerPaymentValidator),
  /** Every rostered entry, for the captain and the season's organizers only. It holds no price. */
  rows: v.optional(
    v.array(
      v.object({
        rosterEntryId: v.id('rosterEntries'),
        state: playerPriceStateValidator,
        ...paidOfflineField,
        /** For the season's organizers: a player's refund or dispute is not the captain's to see. */
        ...adjustmentsField,
      }),
    ),
  ),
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
      ...(seesEveryRow && { rows: await playerPriceRows(ctx, teamId, organizes) }),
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
    ctx,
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

async function playerPriceRows(
  ctx: QueryCtx,
  teamId: Id<'teams'>,
  withAdjustments: boolean,
): Promise<NonNullable<PlayerPayments['rows']>> {
  const [entries, stateOf] = await Promise.all([
    rosteredEntriesOf(ctx, teamId),
    playerPriceStates(ctx, teamId),
  ]);
  const adjustments = await playerAdjustments(ctx, teamId, withAdjustments ? entries : []);
  return entries.map((entry) => {
    const state = stateOf(entry._id);
    return {
      rosterEntryId: entry._id,
      ...(state === 'paid_offline' ? { state: 'paid', paidOffline: true } : { state }),
      ...adjustmentsOf(adjustments, entry),
    };
  });
}

const checkoutTargetValidator = v.union(
  v.object({ kind: v.literal('team'), teamId: v.id('teams') }),
  v.object({ kind: v.literal('player'), rosterEntryId: v.id('rosterEntries') }),
  v.object({ kind: v.literal('registration'), registration: registrationRefValidator }),
  v.object({ kind: v.literal('free_agent'), freeAgentId: v.id('freeAgents') }),
);

type CheckoutTarget = Infer<typeof checkoutTargetValidator>;

/** Convex takes no union as the whole argument, so `checkoutTarget` refuses what the union would. */
const startArgs = {
  kind: v.union(
    v.literal('team'),
    v.literal('player'),
    v.literal('registration'),
    v.literal('free_agent'),
  ),
  teamId: v.optional(v.id('teams')),
  rosterEntryId: v.optional(v.id('rosterEntries')),
  freeAgentId: v.optional(v.id('freeAgents')),
  ...registrationIdFields,
};

function checkoutTarget({ kind, ...ids }: ObjectType<typeof startArgs>): CheckoutTarget {
  const { teamId, rosterEntryId, freeAgentId, campRegistrationId, trainingRegistrationId } = ids;
  if (Object.values(ids).filter((id) => id !== undefined).length === 1) {
    if (kind === 'team' && teamId !== undefined) return { kind, teamId };
    if (kind === 'player' && rosterEntryId !== undefined) return { kind, rosterEntryId };
    if (kind === 'free_agent' && freeAgentId !== undefined) return { kind, freeAgentId };
    if (kind === 'registration' && campRegistrationId !== undefined) {
      return { kind, registration: { campRegistrationId } };
    }
    if (kind === 'registration' && trainingRegistrationId !== undefined) {
      return { kind, registration: { trainingRegistrationId } };
    }
  }
  throw new Error(
    'A payment is for one team, one roster entry, one free agent, or one registration',
  );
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
    switch (target.kind) {
      case 'team':
        return reserveForTeam(ctx, target.teamId);
      case 'player':
        return reserveForPlayer(ctx, target.rosterEntryId);
      case 'registration':
        return reserveForRegistration(ctx, target.registration);
      case 'free_agent':
        return reserveForFreeAgent(ctx, target.freeAgentId);
    }
  },
});

async function reserveForTeam(ctx: MutationCtx, teamId: Id<'teams'>): Promise<ReservedCheckout> {
  const { user, team } = await requireCaptainOrForbidden(ctx, teamId);
  const priced = await pricedTeam(ctx, team);
  if (priced === null) throw paymentRefused('not_priced');
  return reserveCheckout(ctx, user, team.organizationId, {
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
  return reserveCheckout(ctx, user, team.organizationId, {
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

async function reserveForRegistration(
  ctx: MutationCtx,
  ref: RegistrationRef,
): Promise<ReservedCheckout> {
  const { user, registration } = await requireOwnRegistrationOrForbidden(ctx, ref);
  const priced = await pricedRegistration(ctx, registration);
  if (priced === null) throw paymentRefused('not_priced');
  const { due } = priced;
  if (due === null) throw paymentRefused('already_paid');
  return reserveCheckout(ctx, user, registration.organizationId, {
    pricePaid: () => registrationPricePaid(ctx, ref),
    newest: (status) => newestRegistrationPayment(ctx, ref, status),
    reserve: (payer, origin) => reserveRegistrationPayment(ctx, priced, due, payer, origin),
  });
}

async function reserveForFreeAgent(
  ctx: MutationCtx,
  freeAgentId: Id<'freeAgents'>,
): Promise<ReservedCheckout> {
  const { user, freeAgent } = await requireOwnFreeAgentOrForbidden(ctx, freeAgentId);
  const pricePaid = () => freeAgentPricePaid(ctx, freeAgentId);
  if (freeAgent.status !== 'waiting' && (await pricePaid()) === null) {
    throw paymentRefused('not_waiting');
  }
  const season = await ctx.db.get('seasons', freeAgent.seasonId);
  const league = season && (await ctx.db.get('leagues', season.leagueId));
  if (!season || !league) throw forbidden();
  const price = await pricedFreeAgents(ctx, season);
  if (price === null) throw paymentRefused('not_priced');
  return reserveCheckout(ctx, user, season.organizationId, {
    pricePaid,
    newest: (status) => newestFreeAgentPayment(ctx, freeAgentId, status),
    reserve: (payer, origin) =>
      reserveFreeAgentPayment(ctx, price, { freeAgentId, leagueName: league.name }, payer, origin),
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
  organizationId: Id<'organizations'>,
  { pricePaid, newest, requirePlace, reserve: reservePayment }: CheckoutSubject,
): Promise<ReservedCheckout> {
  if ((await pricePaid()) !== null) throw paymentRefused('already_paid');
  const pending = await newest('pending');
  if (pending?.checkoutCompletedAt !== undefined) throw paymentRefused('payment_processing');
  await requirePlace?.();
  const origin = await requireOpenPayments(ctx, organizationId);

  if (pending !== null) {
    const timeLeft = pending.checkoutExpiresAt - Date.now();
    // Its Checkout names the payer's email, and the captaincy can pass to someone else.
    const isPayer = pending.payerUserId === user._id;
    if (pending.checkoutUrl !== undefined) {
      if (!isPayer || timeLeft <= 0 || (await isUnconfirmed(ctx, pending))) {
        throw paymentRefused('checkout_expiring');
      }
      return { kind: 'open', url: pending.checkoutUrl };
    }
    const isOnAccount = pending.stripeAccountId === origin.stripeAccountId;
    if (isPayer && isOnAccount && timeLeft >= SHORTEST_CHECKOUT_MS) return createCheckout(pending);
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
  organizationId: Id<'organizations'>,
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
  freeAgentId: v.optional(v.id('freeAgents')),
  ...registrationIdFields,
};

async function requireOfflineTarget(
  ctx: QueryCtx,
  ids: ObjectType<typeof offlineTargetArgs>,
): Promise<{ user: Doc<'users'>; target: OfflineTarget }> {
  const { teamId, rosterEntryId, freeAgentId, campRegistrationId, trainingRegistrationId } = ids;
  if (Object.values(ids).filter((id) => id !== undefined).length === 1) {
    if (teamId !== undefined) {
      const { user, team } = await requireTeamOrganizerOrForbidden(ctx, teamId);
      return { user, target: { kind: 'team', team } };
    }
    if (rosterEntryId !== undefined) {
      const { user, team, entry } = await requireEntryOrganizerOrForbidden(ctx, rosterEntryId);
      return { user, target: { kind: 'player', team, entry } };
    }
    if (freeAgentId !== undefined) {
      const { user, ...found } = await requireFreeAgentOrganizerOrForbidden(ctx, freeAgentId);
      return { user, target: { kind: 'free_agent', ...found } };
    }
    if (campRegistrationId !== undefined) {
      return requireOfflineRegistration(ctx, { campRegistrationId });
    }
    if (trainingRegistrationId !== undefined) {
      return requireOfflineRegistration(ctx, { trainingRegistrationId });
    }
  }
  throw new Error(
    'An offline payment is for one team, one roster entry, one free agent, or one registration',
  );
}

async function requireOfflineRegistration(
  ctx: QueryCtx,
  ref: RegistrationRef,
): Promise<{ user: Doc<'users'>; target: OfflineTarget }> {
  const { user, registration } = await requireRegistrationOrganizerOrForbidden(ctx, ref);
  return { user, target: { kind: 'registration', registration } };
}

/** What marking the price paid offline would bill the organization, or why it can't be marked. */
export const offlineQuote = query({
  args: offlineTargetArgs,
  returns: offlineQuoteValidator,
  handler: async (ctx, args): Promise<OfflineQuote> => {
    const { user, target } = await requireOfflineTarget(ctx, args);
    const organizationId = organizationOf(target);
    const role = (await membershipOf(ctx, user._id, organizationId))?.role;
    const viewer = {
      viewsPayments: mayInOrganization(role, 'viewPayments'),
      mayConnect: mayInOrganization(role, 'connectStripe'),
      mayPay: mayInOrganization(role, 'payPlatformBill'),
    };
    const quote = await quoteOffline(ctx, target);
    if (!viewer.viewsPayments || quote.refusal?.code !== 'billed_fee_cap') {
      return { ...quote, viewer };
    }
    const refusal = { ...quote.refusal, feeLimit: await feeLimitOf(ctx, organizationId) };
    return { ...quote, refusal, viewer };
  },
});

/** Records that the team price, the player price, or the price of a registration was paid outside the platform, and bills the fee. It can't be undone. */
export const markOffline = mutation({
  args: offlineTargetArgs,
  returns: v.object({ feeCents: v.number() }),
  handler: async (ctx, args): Promise<{ feeCents: number }> => {
    const { user, target } = await requireOfflineTarget(ctx, args);
    const membership = await membershipOf(ctx, user._id, organizationOf(target));
    return withFeeLimit(ctx, membership, async () => ({
      feeCents: await recordOfflinePayment(ctx, target, user._id),
    }));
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
    if (stored && (await checkoutToExpire(ctx, paymentId)) !== null) {
      await ctx.scheduler.runAfter(0, internal.payments.expireCheckout, {
        paymentId,
        startedAt: Date.now(),
      });
    }
    return stored;
  },
});

export const OPEN_CHECKOUTS_PAGE_SIZE = 100;

/** Closes every open Checkout of an organization whose account takes no payments, one page at a time. */
export const expireOpenCheckouts = internalMutation({
  args: {
    organizationId: v.id('organizations'),
    cursor: v.optional(v.union(v.string(), v.null())),
    startedAt: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { organizationId, cursor = null, startedAt = Date.now() }) => {
    if (await hasActiveAccount(ctx, organizationId)) return null;
    const { page, isDone, continueCursor } = await ctx.db
      .query('payments')
      .withIndex('by_organizationId_and_status', (q) =>
        q.eq('organizationId', organizationId).eq('status', 'pending'),
      )
      .paginate({ cursor, numItems: OPEN_CHECKOUTS_PAGE_SIZE });
    for (const payment of page.filter(hasOpenCheckout)) {
      await ctx.scheduler.runAfter(0, internal.payments.expireCheckout, {
        paymentId: payment._id,
        startedAt,
      });
    }
    if (!isDone) {
      await ctx.scheduler.runAfter(0, internal.payments.expireOpenCheckouts, {
        organizationId,
        cursor: continueCursor,
        startedAt,
      });
    }
    return null;
  },
});

const openSessionValidator = v.object({ sessionId: v.string(), stripeAccountId: v.string() });

type OpenSession = Infer<typeof openSessionValidator>;

async function checkoutToExpire(
  ctx: Pick<QueryCtx, 'db'>,
  paymentId: Id<'payments'>,
): Promise<OpenSession | null> {
  const payment = await ctx.db.get('payments', paymentId);
  if (payment === null || !hasOpenCheckout(payment)) return null;
  if (await hasActiveAccount(ctx, payment.organizationId)) return null;
  return { sessionId: payment.checkoutSessionId, stripeAccountId: payment.stripeAccountId };
}

/** `null` once the payment has its answer, its Checkout has expired, or the account is active again. */
export const sessionToExpire = internalQuery({
  args: { paymentId: v.id('payments') },
  returns: v.union(v.null(), openSessionValidator),
  handler: (ctx, { paymentId }) => checkoutToExpire(ctx, paymentId),
});

/** Changes no payment: only what Stripe then says does, so a payer who finished first stays paid. */
export const expireCheckout = internalAction({
  args: {
    paymentId: v.id('payments'),
    startedAt: v.optional(v.number()),
    attempt: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { paymentId, startedAt = Date.now(), attempt = 1 }): Promise<null> => {
    const open: OpenSession | null = await ctx.runQuery(internal.payments.sessionToExpire, {
      paymentId,
    });
    if (open === null) return null;
    // Stripe answers a repeated key with the first answer, even when that was a failure, so each try
    // of each closing has a key of its own.
    const retry = attempt === 1 ? '' : `:${attempt}`;
    try {
      await stripeGateway(ctx).checkout.sessions.expire(open.sessionId, {
        idempotencyKey: `checkout-expire:${paymentId}:${startedAt}${retry}`,
        stripeAccount: open.stripeAccountId,
      });
    } catch (error) {
      console.error(
        `Checkout of payment ${paymentId} was not closed: ${gatewayFailureReason(error)}`,
      );
      if (isFinalFailure(error)) return null;
      await ctx.scheduler.runAfter(
        FIRST_EXPIRE_RETRY_MS * 2 ** (attempt - 1),
        internal.payments.expireCheckout,
        { paymentId, startedAt, attempt: attempt + 1 },
      );
    }
    return null;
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

/** Ends the checks of a payment that Stripe can no longer be asked about. Answers whether it did. */
export const stopUnconfirmedCheck = internalMutation({
  args: { paymentId: v.id('payments'), nextCheckId: v.id('_scheduled_functions') },
  returns: v.boolean(),
  handler: async (ctx, { paymentId, nextCheckId }): Promise<boolean> => {
    const payment = await ctx.db.get('payments', paymentId);
    if (payment === null || !(await isUnconfirmed(ctx, payment))) return false;
    await ctx.scheduler.cancel(nextCheckId);
    return true;
  },
});

/** For the platform's owner, from the Convex dashboard, once the organizer has said whether the money arrived. */
export const settleUnconfirmed = internalMutation({
  args: { paymentId: v.id('payments'), paid: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { paymentId, paid }) => {
    const payment = await ctx.db.get('payments', paymentId);
    if (
      payment === null ||
      payment.checkoutExpiresAt > Date.now() ||
      !(await isUnconfirmed(ctx, payment))
    ) {
      throw new Error(
        'Only a pending payment whose Checkout has expired and whose Stripe account is disconnected can be settled',
      );
    }
    await (paid ? markPaid(ctx, payment) : closeUnpaid(ctx, payment, 'expired'));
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
      const stopped: boolean = await ctx.runMutation(internal.payments.stopUnconfirmedCheck, {
        paymentId,
        nextCheckId,
      });
      const failure = stopped
        ? `Payment ${paymentId} can't be confirmed, because its Stripe account is disconnected`
        : `Checkout check failed for payment ${paymentId}`;
      console.error(`${failure}: ${gatewayFailureReason(error)}`);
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
