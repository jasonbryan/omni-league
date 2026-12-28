import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { adjustmentText } from '../lib/paymentAdjustments';
import { newestFreeAgentPayment } from '../lib/payments';
import { newEntryFee } from '../lib/playerCharge';
import { parentPrice, type ParentPrice } from '../lib/priced';
import { shownCharge, type ShownCharge } from '../lib/shownCharge';
import { priceState, type PricePaid } from '../lib/teamConfirmation';
import { paymentsAvailabilityValidator, type PaymentsAvailability } from './availability';
import {
  adjustmentsField,
  paymentStateValidator,
  shownPayment,
  shownPaymentFields,
} from './shownPayment';
import { assertTakesPayments, availabilityOf } from './takesPayments';

type Ctx = Pick<QueryCtx, 'db'>;

/** The player price, which a free agent pays before they have a team. `null` where the season charges none. */
export function pricedFreeAgents(ctx: Ctx, season: Doc<'seasons'>): Promise<ParentPrice | null> {
  return parentPrice(ctx, season, 'playerPriceCents');
}

/** Their payment is the first to pay for their place, whichever team they get. */
export const freeAgentCharge = (price: ParentPrice): ShownCharge =>
  shownCharge(price, newEntryFee(price, 0));

export async function freeAgentPricePaid(
  ctx: Ctx,
  freeAgentId: Id<'freeAgents'>,
): Promise<PricePaid | null> {
  return (await newestFreeAgentPayment(ctx, freeAgentId, 'paid')) === null ? null : 'checkout';
}

/** The one answer to where a free agent's price stands. */
async function freeAgentPriceState(
  ctx: Ctx,
  season: Doc<'seasons'>,
  freeAgentId: Id<'freeAgents'>,
): Promise<'not_priced' | 'due' | 'processing' | 'paid'> {
  if ((await pricedFreeAgents(ctx, season)) === null) return 'not_priced';
  const state = priceState(
    await freeAgentPricePaid(ctx, freeAgentId),
    await newestFreeAgentPayment(ctx, freeAgentId, 'pending'),
  );
  return state === 'paid_offline' ? 'paid' : state;
}

/** Registering calls this before its first write. The platform's fee rides on their payment, so a past-due bill refuses nothing. */
export async function assertFreeAgentPayable(ctx: Ctx, season: Doc<'seasons'>): Promise<void> {
  if ((await pricedFreeAgents(ctx, season)) === null) return;
  await assertTakesPayments(ctx, season.organizationId);
}

/** `null` where nobody waits for the payment: a season with no player price, and an unpaid one on a deployment that could never take it. */
async function awaitedPriceState(
  ctx: Ctx,
  season: Doc<'seasons'>,
  availability: PaymentsAvailability,
  freeAgentId: Id<'freeAgents'>,
): Promise<'due' | 'processing' | 'paid' | null> {
  const state = await freeAgentPriceState(ctx, season, freeAgentId);
  if (state === 'not_priced') return null;
  return state !== 'paid' && availability === 'not_configured' ? null : state;
}

/** Whether they must pay before an organizer can place them. */
export async function awaitsFreeAgentPayment(
  ctx: Ctx,
  season: Doc<'seasons'>,
  freeAgentId: Id<'freeAgents'>,
): Promise<boolean> {
  const availability = await availabilityOf(ctx, season.organizationId);
  const state = await awaitedPriceState(ctx, season, availability, freeAgentId);
  return state === 'due' || state === 'processing';
}

/** Whether a free agent has something to pay now, which a bank payment that settles is not. */
export async function freeAgentPaymentDue(
  ctx: Ctx,
  season: Doc<'seasons'>,
  { _id, status }: Doc<'freeAgents'>,
): Promise<boolean> {
  if (status !== 'waiting') return false;
  const availability = await availabilityOf(ctx, season.organizationId);
  return (await awaitedPriceState(ctx, season, availability, _id)) === 'due';
}

export const freeAgentPaymentValidator = v.object({
  state: paymentStateValidator,
  ...shownPaymentFields,
  availability: paymentsAvailabilityValidator,
});

export type FreeAgentPayment = Infer<typeof freeAgentPaymentValidator>;

async function adjustmentsOf(
  ctx: Ctx,
  freeAgentId: Id<'freeAgents'>,
): Promise<{ adjustments?: string[] }> {
  const paid = await newestFreeAgentPayment(ctx, freeAgentId, 'paid');
  const text = paid && adjustmentText(paid);
  return text === null ? {} : { adjustments: [text] };
}

/** What the free agent sees of their own price; `null` where the season charges none. */
export async function ownFreeAgentPayment(
  ctx: Ctx,
  season: Doc<'seasons'>,
  freeAgentId: Id<'freeAgents'>,
): Promise<FreeAgentPayment | null> {
  const price = await pricedFreeAgents(ctx, season);
  if (price === null) return null;
  return {
    ...(await shownPayment(
      await freeAgentPricePaid(ctx, freeAgentId),
      price,
      (status) => newestFreeAgentPayment(ctx, freeAgentId, status),
      () => freeAgentCharge(price),
    )),
    ...(await adjustmentsOf(ctx, freeAgentId)),
    availability: await availabilityOf(ctx, season.organizationId),
  };
}

export const organizerFreeAgentPaymentValidator = v.object({
  state: v.union(v.literal('due'), v.literal('processing'), v.literal('paid')),
  ...adjustmentsField,
});

export type OrganizerFreeAgentPayment = Infer<typeof organizerFreeAgentPaymentValidator>;

/** What the season's organizers see of it, which holds no amount; `null` where nobody waits for it. */
export async function organizerFreeAgentPayment(
  ctx: Ctx,
  season: Doc<'seasons'>,
  availability: PaymentsAvailability,
  freeAgentId: Id<'freeAgents'>,
): Promise<OrganizerFreeAgentPayment | null> {
  const state = await awaitedPriceState(ctx, season, availability, freeAgentId);
  if (state !== 'paid') return state && { state };
  return { state, ...(await adjustmentsOf(ctx, freeAgentId)) };
}
