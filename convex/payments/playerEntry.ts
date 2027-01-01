import { type Infer, type ObjectType, v } from 'convex/values';
import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { assertNewEntriesBillable } from '../lib/billingRestrictions';
import { parentOf } from '../lib/parent';
import { newEntryPlace, newEntryFee, pricedPlayers } from '../lib/playerCharge';
import type { Priced } from '../lib/priced';
import { shownCharge, shownChargeFields } from '../lib/shownCharge';
import { freePrepaidSlots } from '../lib/teamConfirmation';
import { paymentsAvailabilityValidator } from './availability';
import { assertTakesPayments, availabilityOf } from './takesPayments';

type Ctx = Pick<QueryCtx, 'db'>;

const MOST_NEW_ENTRIES = 2;

export const newEntryQuoteValidator = v.object({
  ...shownChargeFields,
  freePrepaidSlots: v.number(),
  teamPaymentInProgress: v.boolean(),
});

export type NewEntryQuote = Infer<typeof newEntryQuoteValidator>;

export const newEntryPaymentFields = {
  playerPayment: v.union(v.null(), newEntryQuoteValidator),
  payments: v.union(v.null(), paymentsAvailabilityValidator),
};

export type NewEntryPayment = ObjectType<typeof newEntryPaymentFields>;

export async function quoteNewEntry(ctx: Ctx, price: Priced): Promise<NewEntryQuote> {
  const { freeSlots, heldByTeamPayment } = await newEntryPlace(ctx, price);
  return {
    ...shownCharge(price, newEntryFee(price, freeSlots)),
    freePrepaidSlots: Math.min(freeSlots, MOST_NEW_ENTRIES),
    teamPaymentInProgress: heldByTeamPayment,
  };
}

export async function newEntryPayment(ctx: Ctx, team: Doc<'teams'>): Promise<NewEntryPayment> {
  const price = await pricedPlayers(ctx, team);
  if (price === null) return { playerPayment: null, payments: null };
  return {
    playerPayment: await quoteNewEntry(ctx, price),
    payments: await availabilityOf(ctx, team.organizationId),
  };
}

export async function assertEntriesPayable(
  ctx: Ctx,
  team: Doc<'teams'>,
  newEntries: number,
): Promise<void> {
  const parent = await parentOf(ctx, team);
  if (parent) await assertNewEntriesBillable(ctx, parent, team, newEntries);
  if ((await pricedPlayers(ctx, team)) === null) return;
  if ((await freePrepaidSlots(ctx, team._id)) >= newEntries) return;
  await assertTakesPayments(ctx, team.organizationId);
}
