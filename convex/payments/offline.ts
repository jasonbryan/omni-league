// The only writer of `offlinePayments`. A mark and its billed fee are one transaction, and neither is ever taken back.
import { ConvexError, v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { billingRefusal } from '../lib/billingRestrictions';
import { canBeBilled, connectedAccountOf } from '../lib/connectedAccounts';
import {
  billOffline,
  refreshTeamConfirmation,
  type ReservedPlaces,
} from '../lib/feeAssessmentWrites';
import { newestPlayerPayment, newestTeamPayment, type PaymentStatus } from '../lib/payments';
import { playerCharge, pricedPlayers } from '../lib/playerCharge';
import { billedFee, type Priced } from '../lib/priced';
import { pricedTeam, teamCharge } from '../lib/teamCharge';
import {
  playerPricePaid,
  priceState,
  teamPricePaid,
  type PricePaid,
} from '../lib/teamConfirmation';
import type { ApplicationFee } from './fee';

type Ctx = Pick<QueryCtx, 'db'>;

const refusalValidator = v.object({
  code: v.union(
    v.literal('not_rostered'),
    v.literal('not_priced'),
    v.literal('already_paid'),
    v.literal('payment_processing'),
    v.literal('payment_in_progress'),
    v.literal('billing_unavailable'),
    v.literal('platform_bill_past_due'),
  ),
  /** Set when a player's mark waits for the team's own payment, which pays for the player's place, or may. */
  teamPayment: v.optional(v.union(v.literal('open'), v.literal('processing'))),
});

export type OfflineRefusal = Infer<typeof refusalValidator>;

export const offlineQuoteValidator = v.object({
  name: v.string(),
  /** `null` with no such price. */
  priceCents: v.union(v.null(), v.number()),
  /** `null` when the mark is refused. */
  feeCents: v.union(v.null(), v.number()),
  refusal: v.union(v.null(), refusalValidator),
  /** Whether the viewer may open the Payments page, where an account that can't be billed is set up. */
  viewerIsOrgAdmin: v.boolean(),
});

export type OfflineQuote = Infer<typeof offlineQuoteValidator>;

export type OfflineTarget =
  | { kind: 'team'; team: Doc<'teams'> }
  | { kind: 'player'; team: Doc<'teams'>; entry: Doc<'rosterEntries'> };

interface OfflineCharge {
  priced: Priced;
  places: ReservedPlaces;
  fee: ApplicationFee;
}

type Assessed =
  { refusal: OfflineRefusal; priceCents: number | null } | { refusal: null; charge: OfflineCharge };

/** The one answer to whether a price can be marked, and for what fee, so the dialog and the mark agree. */
async function assessMark(ctx: Ctx, target: OfflineTarget): Promise<Assessed> {
  if (target.kind === 'player' && target.entry.status !== 'rostered') {
    return { refusal: { code: 'not_rostered' }, priceCents: null };
  }
  const { priced, paid, newest, placesOf } = await subjectOf(ctx, target);
  if (priced === null) {
    return { refusal: { code: 'not_priced' }, priceCents: null };
  }
  const refused = (refusal: OfflineRefusal) => ({ refusal, priceCents: priced.priceCents });
  const pending = await newest('pending');
  const state = priceState(paid, pending);
  if (state !== 'due') {
    return refused({ code: state === 'processing' ? 'payment_processing' : 'already_paid' });
  }
  if (pending !== null) return refused({ code: 'payment_in_progress' });
  const places = await placesOf(priced);
  if (places === 'held_by_team_payment') {
    const teamPayment = await newestTeamPayment(ctx, target.team._id, 'pending');
    return refused({
      code: 'payment_in_progress',
      teamPayment: teamPayment?.checkoutCompletedAt === undefined ? 'open' : 'processing',
    });
  }
  if (!canBeBilled(await connectedAccountOf(ctx, target.team.organizationId))) {
    return refused({ code: 'billing_unavailable' });
  }
  const code = await billingRefusal(ctx, target.team.organizationId);
  if (code !== null) return refused({ code });
  const count = places.entryIds.length + places.slots;
  return { refusal: null, charge: { priced, places, fee: billedFee(priced, count) } };
}

interface Subject {
  priced: Priced | null;
  paid: PricePaid | null;
  newest: (status: PaymentStatus) => Promise<Doc<'payments'> | null>;
  /** The places a Checkout of the same price would be the first to pay for. */
  placesOf: (priced: Priced) => Promise<ReservedPlaces | 'held_by_team_payment'>;
}

async function subjectOf(ctx: Ctx, target: OfflineTarget): Promise<Subject> {
  const { team } = target;
  if (target.kind === 'team') {
    return {
      priced: await pricedTeam(ctx, team),
      paid: await teamPricePaid(ctx, team._id),
      newest: (status) => newestTeamPayment(ctx, team._id, status),
      placesOf: (priced) => teamCharge(ctx, priced),
    };
  }
  const { entry } = target;
  return {
    priced: await pricedPlayers(ctx, team),
    paid: await playerPricePaid(ctx, entry._id),
    newest: (status) => newestPlayerPayment(ctx, entry._id, status),
    placesOf: async (priced) => {
      const { heldByTeamPayment, count } = await playerCharge(ctx, priced, entry);
      return heldByTeamPayment
        ? 'held_by_team_payment'
        : { entryIds: count === 1 ? [entry._id] : [], slots: 0 };
    },
  };
}

export async function quoteOffline(
  ctx: Ctx,
  target: OfflineTarget,
): Promise<Omit<OfflineQuote, 'viewerIsOrgAdmin'>> {
  const name = await nameOf(ctx, target);
  const assessed = await assessMark(ctx, target);
  if (assessed.refusal !== null) return { name, ...assessed, feeCents: null };
  const { priced, fee } = assessed.charge;
  return { name, priceCents: priced.priceCents, feeCents: fee.owed, refusal: null };
}

async function nameOf(ctx: Ctx, target: OfflineTarget): Promise<string> {
  if (target.kind === 'team') return target.team.name;
  const { minorName, userId } = target.entry;
  return minorName ?? (await ctx.db.get('users', userId))?.name ?? '';
}

/** Answers the fee billed, in cents. */
export async function recordOfflinePayment(
  ctx: MutationCtx,
  target: OfflineTarget,
  markedByUserId: Id<'users'>,
): Promise<number> {
  // A place the team has paid for is taken first, so the entry's fee is not billed again.
  await refreshTeamConfirmation(ctx, target.team._id);
  const assessed = await assessMark(ctx, target);
  if (assessed.refusal !== null) throw new ConvexError(assessed.refusal);
  const { priced, places, fee } = assessed.charge;
  const offlinePaymentId = await ctx.db.insert('offlinePayments', {
    organizationId: priced.team.organizationId,
    ...priced.parent.fields,
    teamId: priced.team._id,
    kind: target.kind,
    ...(target.kind === 'player' && { rosterEntryId: target.entry._id }),
    base: priced.priceCents,
    bps: priced.fees.feePercentBps,
    floorCents: priced.fees.feeFloorCents,
    count: places.entryIds.length + places.slots,
    percentPart: fee.percentPart,
    floorPart: fee.floorPart,
    owed: fee.owed,
    entriesBilled: places.entryIds.length,
    slotsBilled: places.slots,
    markedByUserId,
    markedAt: Date.now(),
  });
  const payment = await ctx.db.get('offlinePayments', offlinePaymentId);
  if (payment === null) throw new Error('No offline payment has this id');
  const billedFeeId = await billOffline(ctx, payment, places);
  if (billedFeeId !== null) await ctx.db.patch('offlinePayments', payment._id, { billedFeeId });
  return fee.owed;
}
