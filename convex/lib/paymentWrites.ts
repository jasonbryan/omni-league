// The only writer of `payments`. A payment leaves `pending` once, and that write settles its
// reserved places, so they are carried or released exactly once.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import type { CheckoutFee } from '../payments/fee';
import {
  carryAssessments,
  releaseAssessments,
  reserveAssessments,
  type ReservedPlaces,
} from './feeAssessmentWrites';
import { paymentRefused } from './paymentRefusal';
import { CHECKOUT_LIFETIME_MS, PAYMENT_CURRENCY } from './payments';
import { playerCharge } from './playerCharge';
import type { Priced } from './priced';
import type { StripeEventOutcome } from './stripeEvents';
import { teamCharge } from './teamCharge';
import { teamPricePaid } from './teamConfirmation';

export interface PaymentPayer {
  userId: Id<'users'>;
  email: string | null;
}

export interface CheckoutOrigin {
  stripeAccountId: string;
  siteUrl: string;
}

export async function reserveTeamPayment(
  ctx: MutationCtx,
  priced: Priced,
  payer: PaymentPayer,
  origin: CheckoutOrigin,
): Promise<Doc<'payments'>> {
  const { entryIds, slots, fee } = await teamCharge(ctx, priced);
  return reservePayment(ctx, priced, payer, origin, {
    kind: 'team',
    item: `${priced.season.name} team price: ${priced.team.name}`,
    fee,
    places: { entryIds, slots },
    returnParameter: 'payment',
  });
}

/** The entry's charge is read here, after any earlier payment of the entry has closed. */
export async function reservePlayerPayment(
  ctx: MutationCtx,
  priced: Priced,
  entry: Doc<'rosterEntries'>,
  payer: PaymentPayer,
  origin: CheckoutOrigin,
): Promise<Doc<'payments'>> {
  const { heldByTeamPayment, count, fee } = await playerCharge(ctx, priced, entry);
  if (heldByTeamPayment) throw paymentRefused('payment_in_progress');
  const isLateAddition = count === 1 && (await teamPricePaid(ctx, priced.team._id));
  return reservePayment(ctx, priced, payer, origin, {
    kind: isLateAddition ? 'late_addition' : 'player',
    rosterEntryId: entry._id,
    // Names the team and never the player, who may be a minor.
    item: `${priced.season.name} player price: ${priced.team.name}`,
    fee,
    places: { entryIds: count === 1 ? [entry._id] : [], slots: 0 },
    returnParameter: 'playerPayment',
    cancelledQuery: `&entry=${entry._id}`,
  });
}

interface Purchase {
  kind: Doc<'payments'>['kind'];
  rosterEntryId?: Id<'rosterEntries'>;
  item: string;
  fee: CheckoutFee;
  places: ReservedPlaces;
  returnParameter: string;
  cancelledQuery?: string;
}

async function reservePayment(
  ctx: MutationCtx,
  { team, season, priceCents, fees }: Priced,
  payer: PaymentPayer,
  { stripeAccountId, siteUrl }: CheckoutOrigin,
  { kind, rosterEntryId, item, fee, places, returnParameter, cancelledQuery = '' }: Purchase,
): Promise<Doc<'payments'>> {
  const now = Date.now();
  const teamPage = new URL(`/app/teams/${team._id}`, siteUrl).href;
  const paymentId = await ctx.db.insert('payments', {
    organizationId: team.organizationId,
    seasonId: season._id,
    teamId: team._id,
    payerUserId: payer.userId,
    kind,
    ...(rosterEntryId !== undefined && { rosterEntryId }),
    stripeAccountId,
    currency: PAYMENT_CURRENCY,
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count: places.entryIds.length + places.slots,
    shownToPayer: fees.feeShownToPayer,
    ...fee,
    entriesCarried: places.entryIds.length,
    slotsCarried: places.slots,
    checkoutLineItems: [
      { name: item, amount: priceCents },
      ...(fees.feeShownToPayer && fee.owed > 0 ? [{ name: 'Platform fee', amount: fee.owed }] : []),
    ],
    ...(payer.email !== null && { checkoutCustomerEmail: payer.email }),
    checkoutSuccessUrl: teamPage,
    checkoutCancelUrl: `${teamPage}?${returnParameter}=cancelled${cancelledQuery}`,
    checkoutExpiresAt: now + CHECKOUT_LIFETIME_MS,
    status: 'pending',
    createdAt: now,
  });
  await ctx.db.patch('payments', paymentId, {
    checkoutSuccessUrl: `${teamPage}?${returnParameter}=${paymentId}`,
  });
  const payment = await ctx.db.get('payments', paymentId);
  if (payment === null) throw new Error('No payment has this id');
  await reserveAssessments(ctx, payment, places);
  return payment;
}

/** Whether the session is the payment's own: a create that ends after its payment was replaced is not. */
export async function storeSession(
  ctx: MutationCtx,
  paymentId: Id<'payments'>,
  { sessionId, url }: { sessionId: string; url: string },
): Promise<boolean> {
  const payment = await ctx.db.get('payments', paymentId);
  if (payment?.status !== 'pending') return false;
  if (payment.checkoutSessionId !== undefined) return payment.checkoutSessionId === sessionId;
  await ctx.db.patch('payments', paymentId, {
    checkoutSessionId: sessionId,
    checkoutUrl: url,
    checkoutCustomerEmail: undefined,
  });
  return true;
}

export async function closeUnpaid(
  ctx: MutationCtx,
  payment: Doc<'payments'>,
  status: 'failed' | 'expired',
): Promise<void> {
  if (payment.status !== 'pending') throw new Error('Only a pending payment can close unpaid');
  await ctx.db.patch('payments', payment._id, { status, checkoutCustomerEmail: undefined });
  await releaseAssessments(ctx, payment);
}

/** `processing` is a finished Checkout whose bank payment has not settled. */
export type CheckoutResult = 'open' | 'processing' | 'paid' | 'failed' | 'expired';

export interface CheckoutSessionReport {
  organizationId: Id<'organizations'>;
  stripeAccountId: string;
  sessionId: string;
  amountTotal: number | null;
  currency: string | null;
  paymentIntentId: string | null;
  result: CheckoutResult;
}

type CheckoutOutcome = Extract<
  StripeEventOutcome,
  'applied' | 'rejected_mismatch' | 'owner_review'
>;

/** What Stripe says about a session, from an event or from the Checkout check. */
export async function applyCheckoutSession(
  ctx: MutationCtx,
  payment: Doc<'payments'>,
  report: CheckoutSessionReport,
): Promise<CheckoutOutcome> {
  if (!isOwnSession(payment, report)) return 'rejected_mismatch';
  if (payment.status === 'paid') return 'applied';
  if (payment.status !== 'pending') return report.result === 'paid' ? 'owner_review' : 'applied';
  switch (report.result) {
    case 'open':
      break;
    case 'processing':
      if (payment.checkoutCompletedAt === undefined) {
        await ctx.db.patch('payments', payment._id, { checkoutCompletedAt: Date.now() });
      }
      break;
    case 'paid':
      await ctx.db.patch('payments', payment._id, {
        status: 'paid',
        paidAt: Date.now(),
        ...(report.paymentIntentId !== null && { paymentIntentId: report.paymentIntentId }),
      });
      await carryAssessments(ctx, payment);
      break;
    case 'failed':
      await closeUnpaid(ctx, payment, 'failed');
      break;
    case 'expired':
      // A finished Checkout never expires, so its places stay held until the bank payment settles.
      if (payment.checkoutCompletedAt === undefined) await closeUnpaid(ctx, payment, 'expired');
      break;
  }
  return 'applied';
}

function isOwnSession(payment: Doc<'payments'>, report: CheckoutSessionReport): boolean {
  return (
    report.organizationId === payment.organizationId &&
    report.stripeAccountId === payment.stripeAccountId &&
    payment.checkoutSessionId !== undefined &&
    report.sessionId === payment.checkoutSessionId &&
    report.amountTotal === payment.amount &&
    report.currency === payment.currency
  );
}
