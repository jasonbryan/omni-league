import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { adjustmentText, paymentAdjustments, refundableCents } from '../lib/paymentAdjustments';
import { offlineFreeAgentPayment } from '../lib/offlinePayments';
import { newestFreeAgentPayment } from '../lib/payments';
import { newEntryFee } from '../lib/playerCharge';
import { parentPrice, type ParentPrice } from '../lib/priced';
import { shownCharge, type ShownCharge } from '../lib/shownCharge';
import { priceState, type PricePaid, type PriceState } from '../lib/teamConfirmation';
import { paymentsAvailabilityValidator, type PaymentsAvailability } from './availability';
import {
  adjustmentsField,
  paidOfflineField,
  paymentStateValidator,
  shownPayment,
  shownPaymentFields,
} from './shownPayment';
import { assertTakesPayments, availabilityOf } from './takesPayments';

type Ctx = Pick<QueryCtx, 'db'>;

export function pricedFreeAgents(ctx: Ctx, season: Doc<'seasons'>): Promise<ParentPrice | null> {
  return parentPrice(ctx, season, 'playerPriceCents');
}

export const freeAgentCharge = (price: ParentPrice): ShownCharge =>
  shownCharge(price, newEntryFee(price, 0));

export type FreeAgentPaid =
  { how: 'checkout'; row: Doc<'payments'> } | { how: 'offline'; row: Doc<'offlinePayments'> };

export async function freeAgentPaid(
  ctx: Ctx,
  freeAgentId: Id<'freeAgents'>,
): Promise<FreeAgentPaid | null> {
  const payment = await newestFreeAgentPayment(ctx, freeAgentId, 'paid');
  if (payment !== null) return { how: 'checkout', row: payment };
  const mark = await offlineFreeAgentPayment(ctx, freeAgentId);
  return mark && { how: 'offline', row: mark };
}

export async function freeAgentPricePaid(
  ctx: Ctx,
  freeAgentId: Id<'freeAgents'>,
): Promise<PricePaid | null> {
  return (await freeAgentPaid(ctx, freeAgentId))?.how ?? null;
}

async function freeAgentPriceState(
  ctx: Ctx,
  season: Doc<'seasons'>,
  freeAgentId: Id<'freeAgents'>,
): Promise<'not_priced' | PriceState> {
  if ((await pricedFreeAgents(ctx, season)) === null) return 'not_priced';
  return priceState(
    await freeAgentPricePaid(ctx, freeAgentId),
    await newestFreeAgentPayment(ctx, freeAgentId, 'pending'),
  );
}

export async function assertFreeAgentPayable(ctx: Ctx, season: Doc<'seasons'>): Promise<void> {
  if ((await pricedFreeAgents(ctx, season)) === null) return;
  await assertTakesPayments(ctx, season.organizationId);
}

async function awaitedPriceState(
  ctx: Ctx,
  season: Doc<'seasons'>,
  availability: PaymentsAvailability,
  freeAgentId: Id<'freeAgents'>,
): Promise<PriceState | null> {
  const state = await freeAgentPriceState(ctx, season, freeAgentId);
  if (state === 'not_priced') return null;
  const isPaid = state === 'paid' || state === 'paid_offline';
  return !isPaid && availability === 'not_configured' ? null : state;
}

export async function awaitsFreeAgentPayment(
  ctx: Ctx,
  season: Doc<'seasons'>,
  freeAgentId: Id<'freeAgents'>,
): Promise<boolean> {
  const availability = await availabilityOf(ctx, season.organizationId);
  const state = await awaitedPriceState(ctx, season, availability, freeAgentId);
  return state === 'due' || state === 'processing';
}

export async function freeAgentPaymentDue(
  ctx: Ctx,
  season: Doc<'seasons'>,
  { _id, status }: Doc<'freeAgents'>,
): Promise<boolean> {
  if (status !== 'waiting') return false;
  const availability = await availabilityOf(ctx, season.organizationId);
  return (await awaitedPriceState(ctx, season, availability, _id)) === 'due';
}

export function refundOwedCents(payment: Doc<'payments'>): number {
  const { status, freeAgentId, teamId } = payment;
  const isUnplaced = status === 'paid' && freeAgentId !== undefined && teamId === undefined;
  return isUnplaced ? refundableCents(payment) : 0;
}

const refundOwedField = { refundableCents: v.optional(v.number()) };

export const freeAgentPaymentValidator = v.object({
  state: paymentStateValidator,
  ...shownPaymentFields,
  ...refundOwedField,
  availability: paymentsAvailabilityValidator,
});

export type FreeAgentPayment = Infer<typeof freeAgentPaymentValidator>;

function moneyBackFields(paid: Doc<'payments'>): {
  adjustments?: string[];
  refundableCents?: number;
} {
  const text = adjustmentText(paid);
  const owedCents = refundOwedCents(paid);
  return {
    ...(text !== null && { adjustments: [text] }),
    ...(owedCents > 0 && { refundableCents: owedCents }),
  };
}

export async function ownFreeAgentPayment(
  ctx: Ctx,
  season: Doc<'seasons'>,
  freeAgentId: Id<'freeAgents'>,
): Promise<FreeAgentPayment | null> {
  const price = await pricedFreeAgents(ctx, season);
  if (price === null) return null;
  const paid = await newestFreeAgentPayment(ctx, freeAgentId, 'paid');
  return {
    ...(await shownPayment(
      ctx,
      await freeAgentPricePaid(ctx, freeAgentId),
      price,
      (status) => newestFreeAgentPayment(ctx, freeAgentId, status),
      () => freeAgentCharge(price),
    )),
    ...(paid !== null && moneyBackFields(paid)),
    availability: await availabilityOf(ctx, season.organizationId),
  };
}

export const organizerFreeAgentPaymentValidator = v.object({
  state: v.union(v.literal('due'), v.literal('processing'), v.literal('paid')),
  ...paidOfflineField,
  ...adjustmentsField,
  ...refundOwedField,
  refunded: v.optional(v.literal(true)),
});

export type OrganizerFreeAgentPayment = Infer<typeof organizerFreeAgentPaymentValidator>;

export async function organizerFreeAgentPayment(
  ctx: Ctx,
  season: Doc<'seasons'>,
  availability: PaymentsAvailability,
  freeAgentId: Id<'freeAgents'>,
): Promise<OrganizerFreeAgentPayment | null> {
  const state = await awaitedPriceState(ctx, season, availability, freeAgentId);
  if (state === 'paid_offline') return { state: 'paid', paidOffline: true };
  if (state !== 'paid') return state && { state };
  const paid = await newestFreeAgentPayment(ctx, freeAgentId, 'paid');
  if (paid === null) throw new Error('A free agent who has paid has a payment');
  return {
    state,
    ...moneyBackFields(paid),
    ...(paymentAdjustments(paid).fullyRefunded && { refunded: true as const }),
  };
}

export const unplacedPaymentValidator = v.object({
  paymentId: v.id('payments'),
  amountCents: v.number(),
  paidAt: v.number(),
  stripePaymentId: v.optional(v.string()),
});

export type UnplacedPayment = Infer<typeof unplacedPaymentValidator>;

export async function deletedFreeAgentPayments(
  ctx: Ctx,
  seasonId: Id<'seasons'>,
  waiting: ReadonlySet<Id<'freeAgents'>>,
  limit: number,
): Promise<UnplacedPayment[]> {
  const paid = await ctx.db
    .query('payments')
    .withIndex('by_seasonId_and_teamId_and_status', (q) =>
      q.eq('seasonId', seasonId).eq('teamId', undefined).eq('status', 'paid'),
    )
    .take(limit + waiting.size);
  const unplaced: UnplacedPayment[] = [];
  for (const payment of paid) {
    const { _id: paymentId, freeAgentId, paidAt, createdAt, paymentIntentId } = payment;
    const amountCents = refundOwedCents(payment);
    if (amountCents === 0 || freeAgentId === undefined || waiting.has(freeAgentId)) continue;
    if ((await ctx.db.get('freeAgents', freeAgentId)) !== null) continue;
    unplaced.push({
      paymentId,
      amountCents,
      paidAt: paidAt ?? createdAt,
      ...(paymentIntentId !== undefined && { stripePaymentId: paymentIntentId }),
    });
    if (unplaced.length === limit) break;
  }
  return unplaced;
}
