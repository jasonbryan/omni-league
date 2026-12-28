import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { parentIdFields } from './parent';
import { registrationIdFields, type RegistrationRef } from './registrationRef';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

export const CHECKOUT_LIFETIME_MS = 35 * MINUTE_MS;
/** Stripe refuses a session that expires in under 30 minutes; the request gets one more. */
export const SHORTEST_CHECKOUT_MS = 31 * MINUTE_MS;
/** After the session has expired, so its last event has had time to arrive. */
export const FIRST_CHECKOUT_CHECK_MS = 15 * MINUTE_MS;
/** No event reaches staging. The payer's page loads again first, so it shows the payment processing. */
export const SIMULATED_CHECKOUT_CHECK_MS = 8_000;
export const CHECKOUT_CHECK_INTERVAL_MS = 15 * MINUTE_MS;
export const BANK_PAYMENT_CHECK_INTERVAL_MS = DAY_MS;
export const CHECKOUT_CHECKS_LIFETIME_MS = 14 * DAY_MS;
/** Doubled after each failure, so a Checkout is tried a few times before it expires by itself. */
export const FIRST_EXPIRE_RETRY_MS = MINUTE_MS;

export const PAYMENT_CURRENCY = 'usd';

const paymentKindValidator = v.union(
  v.literal('team'),
  v.literal('player'),
  v.literal('late_addition'),
  v.literal('registration'),
);

type PaymentKind = Infer<typeof paymentKindValidator>;

/** Both pay a player price. A `late_addition` is also the first to pay for a place past those the team paid for. */
export const PLAYER_PAYMENT_KINDS = [
  'player',
  'late_addition',
] as const satisfies readonly PaymentKind[];

const paymentStatusValidator = v.union(
  v.literal('pending'),
  v.literal('paid'),
  v.literal('failed'),
  v.literal('expired'),
);

export type PaymentStatus = Infer<typeof paymentStatusValidator>;

const checkoutLineItemsValidator = v.array(v.object({ name: v.string(), amount: v.number() }));

export const paymentFields = {
  organizationId: v.id('organizations'),
  ...parentIdFields,
  /** Absent, with the season and the tournament, on a `registration`, which one of the registration ids names. Also absent on a free agent's payment while they wait. */
  teamId: v.optional(v.id('teams')),
  ...registrationIdFields,
  /** The series that took the place of the class this payment paid for, whatever the series costs. */
  creditedToRegistrationId: v.optional(v.id('trainingRegistrations')),
  payerUserId: v.id('users'),
  kind: paymentKindValidator,
  /** The one entry a payment of a `PLAYER_PAYMENT_KINDS` kind covers. The entry may be gone, as on an assessment. */
  rosterEntryId: v.optional(v.id('rosterEntries')),
  /** Who paid before they had a team. Placement adds the team and the entry, and removal takes both off again. */
  freeAgentId: v.optional(v.id('freeAgents')),
  /** The account the session is created on, which stays when the organization connects another. */
  stripeAccountId: v.string(),
  amount: v.number(),
  currency: v.literal(PAYMENT_CURRENCY),
  base: v.number(),
  bps: v.number(),
  floorCents: v.number(),
  count: v.number(),
  shownToPayer: v.boolean(),
  percentPart: v.number(),
  floorPart: v.number(),
  owed: v.number(),
  carried: v.number(),
  shortfall: v.number(),
  entriesCarried: v.number(),
  slotsCarried: v.number(),
  checkoutLineItems: checkoutLineItemsValidator,
  /** Kept only until the session is stored or the payment closes. */
  checkoutCustomerEmail: v.optional(v.string()),
  checkoutSuccessUrl: v.string(),
  checkoutCancelUrl: v.string(),
  checkoutExpiresAt: v.number(),
  checkoutSessionId: v.optional(v.string()),
  checkoutUrl: v.optional(v.string()),
  /** Set when the payer has finished Checkout with a bank payment that Stripe has not settled. */
  checkoutCompletedAt: v.optional(v.number()),
  paymentIntentId: v.optional(v.string()),
  status: paymentStatusValidator,
  createdAt: v.number(),
  paidAt: v.optional(v.number()),
  // What Stripe says happened to the money since. The payment stays `paid`, because its fee is kept.
  /** Cents refunded in all. */
  refundedAmount: v.optional(v.number()),
  refundedAt: v.optional(v.number()),
  /** The newest dispute; Stripe allows more than one on a charge. */
  disputeId: v.optional(v.string()),
  disputeAmount: v.optional(v.number()),
  /** `closed` is a dispute that ended with nothing lost. */
  disputeStatus: v.optional(v.union(v.literal('open'), v.literal('closed'), v.literal('lost'))),
  disputeNeedsResponse: v.optional(v.boolean()),
  /** Absent when the payer's bank takes no response. */
  disputeEvidenceDueBy: v.optional(v.number()),
  /** When Stripe created the newest event applied to the dispute, which orders the ones that follow. */
  disputeEventCreated: v.optional(v.number()),
};

export const feeAssessmentFields = {
  organizationId: v.id('organizations'),
  ...parentIdFields,
  teamId: v.id('teams'),
  /** Absent on a free place. The entry may be gone: the assessment is the platform's fee record. */
  rosterEntryId: v.optional(v.id('rosterEntries')),
  /** Absent on a `billed` place, which no payment pays for. */
  paymentId: v.optional(v.id('payments')),
  /** Set on a `billed` place, except where its offline payment owed nothing. */
  billedFeeId: v.optional(v.id('billedFees')),
  /** Set on a `billed` place that an offline payment pays for. */
  offlinePaymentId: v.optional(v.id('offlinePayments')),
  status: v.union(
    v.literal('reserved'),
    v.literal('carried'),
    v.literal('prepaid_slot'),
    v.literal('billed'),
  ),
  /** Set once the place no longer pays for the entry named here: it passed on when they left before the start, or a free agent took their payment with them. */
  releasedAt: v.optional(v.number()),
  /** On the place that took over from a released one. */
  releasedFromAssessmentId: v.optional(v.id('feeAssessments')),
};

export const checkoutSessionParamsValidator = v.object({
  paymentId: v.id('payments'),
  organizationId: v.id('organizations'),
  lineItems: checkoutLineItemsValidator,
  customerEmail: v.optional(v.string()),
  successUrl: v.string(),
  cancelUrl: v.string(),
  expiresAt: v.number(),
  applicationFee: v.number(),
});

export type CheckoutSessionParams = Infer<typeof checkoutSessionParamsValidator>;

/** Only stored values, so every attempt sends Stripe the same body under the same key. */
export function checkoutSessionParams(payment: Doc<'payments'>): CheckoutSessionParams {
  return {
    paymentId: payment._id,
    organizationId: payment.organizationId,
    lineItems: payment.checkoutLineItems,
    ...(payment.checkoutCustomerEmail !== undefined && {
      customerEmail: payment.checkoutCustomerEmail,
    }),
    successUrl: payment.checkoutSuccessUrl,
    cancelUrl: payment.checkoutCancelUrl,
    expiresAt: payment.checkoutExpiresAt,
    applicationFee: payment.carried,
  };
}

/** Whether the payer can still pay on Stripe's page, as far as the system knows. */
export function hasOpenCheckout(
  payment: Doc<'payments'>,
): payment is Doc<'payments'> & { checkoutSessionId: string } {
  return (
    payment.status === 'pending' &&
    payment.checkoutSessionId !== undefined &&
    payment.checkoutCompletedAt === undefined &&
    payment.checkoutExpiresAt > Date.now()
  );
}

export function paymentOfIntent(
  ctx: Pick<QueryCtx, 'db'>,
  paymentIntentId: string,
): Promise<Doc<'payments'> | null> {
  return ctx.db
    .query('payments')
    .withIndex('by_paymentIntentId', (q) => q.eq('paymentIntentId', paymentIntentId))
    .first();
}

export function newestTeamPayment(
  ctx: Pick<QueryCtx, 'db'>,
  teamId: Id<'teams'>,
  status: PaymentStatus,
): Promise<Doc<'payments'> | null> {
  return ctx.db
    .query('payments')
    .withIndex('by_teamId_and_kind_and_status', (q) =>
      q.eq('teamId', teamId).eq('kind', 'team').eq('status', status),
    )
    .order('desc')
    .first();
}

export function newestPlayerPayment(
  ctx: Pick<QueryCtx, 'db'>,
  rosterEntryId: Id<'rosterEntries'>,
  status: PaymentStatus,
): Promise<Doc<'payments'> | null> {
  return ctx.db
    .query('payments')
    .withIndex('by_rosterEntryId_and_status', (q) =>
      q.eq('rosterEntryId', rosterEntryId).eq('status', status),
    )
    .order('desc')
    .first();
}

export function newestFreeAgentPayment(
  ctx: Pick<QueryCtx, 'db'>,
  freeAgentId: Id<'freeAgents'>,
  status: PaymentStatus,
): Promise<Doc<'payments'> | null> {
  return ctx.db
    .query('payments')
    .withIndex('by_freeAgentId_and_status', (q) =>
      q.eq('freeAgentId', freeAgentId).eq('status', status),
    )
    .order('desc')
    .first();
}

export function newestRegistrationPayment(
  ctx: Pick<QueryCtx, 'db'>,
  ref: RegistrationRef,
  status: PaymentStatus,
): Promise<Doc<'payments'> | null> {
  const payments = ctx.db.query('payments');
  const ofRegistration =
    'campRegistrationId' in ref
      ? payments.withIndex('by_campRegistrationId_and_status', (q) =>
          q.eq('campRegistrationId', ref.campRegistrationId).eq('status', status),
        )
      : payments.withIndex('by_trainingRegistrationId_and_status', (q) =>
          q.eq('trainingRegistrationId', ref.trainingRegistrationId).eq('status', status),
        );
  return ofRegistration.order('desc').first();
}

/** Every entry of the team with a player payment in this status, removed ones included. */
export async function playerPaymentsOfTeam(
  ctx: Pick<QueryCtx, 'db'>,
  teamId: Id<'teams'>,
  status: PaymentStatus,
): Promise<Doc<'payments'>[]> {
  const ofEachKind = await Promise.all(
    PLAYER_PAYMENT_KINDS.map((kind) =>
      ctx.db
        .query('payments')
        .withIndex('by_teamId_and_kind_and_status', (q) =>
          q.eq('teamId', teamId).eq('kind', kind).eq('status', status),
        )
        .collect(),
    ),
  );
  return ofEachKind.flat();
}
