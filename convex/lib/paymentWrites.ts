import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import type { CheckoutFee } from '../payments/fee';
import type { PlaceDue, PricedRegistration } from '../payments/registration';
import {
  carryAssessments,
  coverEntry,
  releaseAssessments,
  releaseEntry,
  reserveAssessments,
  type EntryPlace,
  type ReservedPlaces,
  type TeamPayment,
} from './feeAssessmentWrites';
import { parentFieldsOf } from './parent';
import { paymentRefused } from './paymentRefusal';
import { CHECKOUT_LIFETIME_MS, PAYMENT_CURRENCY } from './payments';
import { newEntryFee, playerCharge } from './playerCharge';
import type { ParentPrice, Priced } from './priced';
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
  return reserveForTeam(ctx, priced, payer, origin, {
    kind: 'team',
    item: `${priced.parent.name} team price: ${priced.team.name}`,
    fee,
    places: { entryIds, slots },
    returnParameter: 'payment',
  });
}

export async function reservePlayerPayment(
  ctx: MutationCtx,
  priced: Priced,
  entry: Doc<'rosterEntries'>,
  payer: PaymentPayer,
  origin: CheckoutOrigin,
): Promise<Doc<'payments'>> {
  const { heldByTeamPayment, count, fee } = await playerCharge(ctx, priced, entry);
  if (heldByTeamPayment) throw paymentRefused('payment_in_progress');
  const isLateAddition = count === 1 && (await teamPricePaid(ctx, priced.team._id)) !== null;
  return reserveForTeam(ctx, priced, payer, origin, {
    kind: isLateAddition ? 'late_addition' : 'player',
    rosterEntryId: entry._id,
    item: `${priced.parent.name} player price: ${priced.team.name}`,
    fee,
    places: { entryIds: count === 1 ? [entry._id] : [], slots: 0 },
    returnParameter: 'playerPayment',
    cancelledQuery: `&entry=${entry._id}`,
  });
}

export async function reserveRegistrationPayment(
  ctx: MutationCtx,
  { ref, organizationId, item }: PricedRegistration,
  { fee, count, ...price }: PlaceDue,
  payer: PaymentPayer,
  origin: CheckoutOrigin,
): Promise<Doc<'payments'>> {
  if (fee.shortfall > 0) throw new Error('A registration price must carry its whole fee');
  const registrationId =
    'campRegistrationId' in ref ? ref.campRegistrationId : ref.trainingRegistrationId;
  return insertPayment(ctx, payer, origin, {
    paysFor: { organizationId, ...ref, kind: 'registration' },
    price,
    item,
    fee,
    places: { entryIds: [], slots: 0 },
    count,
    returnPath: '/app',
    returnParameter: 'registrationPayment',
    cancelledQuery: `&registration=${registrationId}`,
  });
}

export async function reserveFreeAgentPayment(
  ctx: MutationCtx,
  price: ParentPrice,
  { freeAgentId, leagueName }: { freeAgentId: Id<'freeAgents'>; leagueName: string },
  payer: PaymentPayer,
  origin: CheckoutOrigin,
): Promise<Doc<'payments'>> {
  const { parent } = price;
  const fee = newEntryFee(price, 0);
  if (fee.shortfall > 0) throw new Error('A player price must carry its whole fee');
  return insertPayment(ctx, payer, origin, {
    paysFor: {
      organizationId: parent.organizationId,
      ...parent.fields,
      freeAgentId,
      kind: 'player',
    },
    price,
    item: `${parent.name} player price: ${leagueName}`,
    fee,
    places: { entryIds: [], slots: 0 },
    count: 1,
    returnPath: '/app',
    returnParameter: 'freeAgentPayment',
    cancelledQuery: `&freeAgent=${freeAgentId}`,
  });
}

export async function attachFreeAgentPayment(
  ctx: MutationCtx,
  payment: Doc<'payments'>,
  place: EntryPlace,
): Promise<void> {
  await ctx.db.patch('payments', payment._id, place);
  await coverEntry(ctx, place, {
    organizationId: payment.organizationId,
    ...parentFieldsOf(payment),
    paymentId: payment._id,
    status: 'carried',
  });
}

export async function detachFreeAgentPayment(
  ctx: MutationCtx,
  payment: Doc<'payments'>,
  place: EntryPlace,
): Promise<void> {
  await ctx.db.patch('payments', payment._id, { teamId: undefined, rosterEntryId: undefined });
  await releaseEntry(ctx, place);
}

export async function creditClassPayments(
  ctx: MutationCtx,
  payments: readonly Doc<'payments'>[],
  creditedToRegistrationId: Id<'trainingRegistrations'>,
): Promise<void> {
  for (const { _id } of payments) await ctx.db.patch('payments', _id, { creditedToRegistrationId });
}

type PaysFor = Pick<Doc<'payments'>, 'organizationId' | 'kind'> &
  Partial<
    Pick<
      Doc<'payments'>,
      | 'seasonId'
      | 'tournamentId'
      | 'teamId'
      | 'rosterEntryId'
      | 'freeAgentId'
      | 'campRegistrationId'
      | 'trainingRegistrationId'
    >
  >;

interface Purchase {
  paysFor: PaysFor;
  price: Pick<ParentPrice, 'priceCents' | 'fees'>;
  item: string;
  fee: CheckoutFee;
  places: ReservedPlaces;
  count: number;
  returnPath: string;
  returnParameter: string;
  cancelledQuery?: string;
}

type TeamPurchase = Pick<
  Purchase,
  'item' | 'fee' | 'places' | 'returnParameter' | 'cancelledQuery'
> &
  Pick<PaysFor, 'kind' | 'rosterEntryId'>;

async function reserveForTeam(
  ctx: MutationCtx,
  { team, parent, ...price }: Priced,
  payer: PaymentPayer,
  origin: CheckoutOrigin,
  { kind, rosterEntryId, ...purchase }: TeamPurchase,
): Promise<Doc<'payments'>> {
  const { places } = purchase;
  const payment = await insertPayment(ctx, payer, origin, {
    ...purchase,
    paysFor: {
      organizationId: team.organizationId,
      ...parent.fields,
      teamId: team._id,
      kind,
      ...(rosterEntryId !== undefined && { rosterEntryId }),
    },
    price,
    count: places.entryIds.length + places.slots,
    returnPath: `/app/teams/${team._id}`,
  });
  await reserveAssessments(ctx, { ...payment, teamId: team._id }, places);
  return payment;
}

async function insertPayment(
  ctx: MutationCtx,
  payer: PaymentPayer,
  { stripeAccountId, siteUrl }: CheckoutOrigin,
  {
    paysFor,
    price: { priceCents, fees },
    item,
    fee,
    places,
    count,
    returnPath,
    returnParameter,
    cancelledQuery = '',
  }: Purchase,
): Promise<Doc<'payments'>> {
  const now = Date.now();
  const returnPage = new URL(returnPath, siteUrl).href;
  const paymentId = await ctx.db.insert('payments', {
    ...paysFor,
    payerUserId: payer.userId,
    stripeAccountId,
    currency: PAYMENT_CURRENCY,
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count,
    shownToPayer: fees.feeShownToPayer,
    ...fee,
    entriesCarried: places.entryIds.length,
    slotsCarried: places.slots,
    checkoutLineItems: [
      { name: item, amount: priceCents },
      ...(fees.feeShownToPayer && fee.owed > 0 ? [{ name: 'Platform fee', amount: fee.owed }] : []),
    ],
    ...(payer.email !== null && { checkoutCustomerEmail: payer.email }),
    checkoutSuccessUrl: returnPage,
    checkoutCancelUrl: `${returnPage}?${returnParameter}=cancelled${cancelledQuery}`,
    checkoutExpiresAt: now + CHECKOUT_LIFETIME_MS,
    status: 'pending',
    createdAt: now,
  });
  await ctx.db.patch('payments', paymentId, {
    checkoutSuccessUrl: `${returnPage}?${returnParameter}=${paymentId}`,
  });
  const payment = await ctx.db.get('payments', paymentId);
  if (payment === null) throw new Error('No payment has this id');
  return payment;
}

function isTeamPayment(payment: Doc<'payments'>): payment is TeamPayment {
  return payment.teamId !== undefined;
}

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
  if (isTeamPayment(payment)) await releaseAssessments(ctx, payment);
}

export async function markPaid(
  ctx: MutationCtx,
  payment: Doc<'payments'>,
  paymentIntentId: string | null = null,
): Promise<void> {
  if (payment.status !== 'pending') throw new Error('Only a pending payment can be marked paid');
  await ctx.db.patch('payments', payment._id, {
    status: 'paid',
    paidAt: Date.now(),
    ...(paymentIntentId !== null && { paymentIntentId }),
  });
  if (isTeamPayment(payment)) await carryAssessments(ctx, payment);
}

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

type PaymentOutcome = Extract<StripeEventOutcome, 'applied' | 'rejected_mismatch' | 'owner_review'>;

export async function applyCheckoutSession(
  ctx: MutationCtx,
  payment: Doc<'payments'>,
  report: CheckoutSessionReport,
): Promise<PaymentOutcome> {
  if (!isOwnSession(payment, report)) return 'rejected_mismatch';
  if (payment.status === 'paid') {
    if (payment.paymentIntentId === undefined && report.paymentIntentId !== null) {
      await ctx.db.patch('payments', payment._id, { paymentIntentId: report.paymentIntentId });
    }
    return 'applied';
  }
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
      await markPaid(ctx, payment, report.paymentIntentId);
      break;
    case 'failed':
      await closeUnpaid(ctx, payment, 'failed');
      break;
    case 'expired':
      if (payment.checkoutCompletedAt === undefined) await closeUnpaid(ctx, payment, 'expired');
      break;
  }
  return 'applied';
}

function isOwnSession(payment: Doc<'payments'>, report: CheckoutSessionReport): boolean {
  return (
    isOnOwnAccount(payment, report) &&
    payment.checkoutSessionId !== undefined &&
    report.sessionId === payment.checkoutSessionId &&
    report.amountTotal === payment.amount
  );
}

function isOnOwnAccount(
  payment: Doc<'payments'>,
  report: Pick<CheckoutSessionReport, 'organizationId' | 'stripeAccountId' | 'currency'>,
): boolean {
  return (
    report.organizationId === payment.organizationId &&
    report.stripeAccountId === payment.stripeAccountId &&
    report.currency === payment.currency
  );
}

export interface StripeObjectReport {
  organizationId: Id<'organizations'>;
  stripeAccountId: string;
  amount: number;
  currency: string;
  at: number;
}

export interface RefundReport extends StripeObjectReport {
  refundedAmount: number;
}

export async function applyRefund(
  ctx: MutationCtx,
  payment: Doc<'payments'>,
  { refundedAmount, at, ...charge }: RefundReport,
): Promise<PaymentOutcome> {
  if (!isOnOwnAccount(payment, charge) || charge.amount !== payment.amount) {
    return 'rejected_mismatch';
  }
  if (payment.status !== 'paid') return 'owner_review';
  if (refundedAmount > (payment.refundedAmount ?? 0)) {
    await ctx.db.patch('payments', payment._id, { refundedAmount, refundedAt: at });
  }
  return 'applied';
}

export interface DisputeReport extends StripeObjectReport {
  disputeId: string;
  status: NonNullable<Doc<'payments'>['disputeStatus']>;
  needsResponse: boolean;
  evidenceDueBy: number | null;
}

export async function applyDispute(
  ctx: MutationCtx,
  payment: Doc<'payments'>,
  report: DisputeReport,
): Promise<PaymentOutcome> {
  if (!isOnOwnAccount(payment, report) || report.amount > payment.amount) {
    return 'rejected_mismatch';
  }
  if (payment.status !== 'paid') return 'owner_review';
  if (supersedesDispute(payment, report)) {
    await ctx.db.patch('payments', payment._id, {
      disputeId: report.disputeId,
      disputeAmount: report.amount,
      disputeStatus: report.status,
      disputeNeedsResponse: report.needsResponse,
      disputeEvidenceDueBy: report.evidenceDueBy ?? undefined,
      disputeEventCreated: report.at,
    });
  }
  return 'applied';
}

function supersedesDispute(
  { disputeId, disputeStatus, disputeEventCreated = 0 }: Doc<'payments'>,
  report: DisputeReport,
): boolean {
  if (disputeId === undefined) return true;
  const isFinished = disputeStatus !== 'open';
  if (report.disputeId !== disputeId) return isFinished && report.at > disputeEventCreated;
  const reopens = isFinished && report.status === 'open';
  return report.at > disputeEventCreated || (report.at === disputeEventCreated && !reopens);
}
