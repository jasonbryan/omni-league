// The only writer of `offlinePayments`. A mark and its billed fee are one transaction, and neither is ever taken back.
import { ConvexError, v, type Infer } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { feeLimitValidator } from '../lib/billedFeeLimit';
import { billingRefusal } from '../lib/billingRestrictions';
import { canBeBilled, connectedAccountOf, isUnconfirmed } from '../lib/connectedAccounts';
import {
  billOffline,
  coverEntry,
  refreshTeamConfirmation,
  releaseEntry,
  type EntryPlace,
  type ReservedPlaces,
} from '../lib/feeAssessmentWrites';
import { feeParentFieldsOf, parentFieldsOf } from '../lib/parent';
import {
  newestFreeAgentPayment,
  newestPlayerPayment,
  newestRegistrationPayment,
  newestTeamPayment,
  type PaymentStatus,
} from '../lib/payments';
import { playerCharge, pricedPlayers } from '../lib/playerCharge';
import { billedFee, type ParentPrice } from '../lib/priced';
import { registrationRef, type RegistrationDoc } from '../lib/registrationRef';
import { pricedTeam, teamCharge } from '../lib/teamCharge';
import {
  playerPricePaid,
  priceState,
  teamPricePaid,
  type PricePaid,
} from '../lib/teamConfirmation';
import type { ApplicationFee } from './fee';
import { freeAgentPricePaid, pricedFreeAgents } from './freeAgent';
import { pricedRegistration, registrationPricePaid } from './registration';
import { unconfirmedField } from './shownPayment';

type Ctx = Pick<QueryCtx, 'db'>;

const refusalValidator = v.object({
  code: v.union(
    v.literal('not_rostered'),
    v.literal('not_waiting'),
    v.literal('not_priced'),
    v.literal('already_paid'),
    v.literal('payment_processing'),
    v.literal('payment_in_progress'),
    v.literal('billing_unavailable'),
    v.literal('platform_bill_past_due'),
    v.literal('billed_fee_cap'),
  ),
  /** Set when a player's mark waits for the team's own payment, which pays for the player's place, or may. */
  teamPayment: v.optional(v.union(v.literal('open'), v.literal('processing'))),
  /** Set when the payment the mark waits for can't be confirmed, so it does not end by itself. */
  ...unconfirmedField,
  /** Set with `billed_fee_cap` for a viewer who may open the Payments page. */
  feeLimit: v.optional(feeLimitValidator),
});

export type OfflineRefusal = Infer<typeof refusalValidator>;

export const offlineQuoteValidator = v.object({
  name: v.string(),
  /** What is left to pay of a series that takes the place of paid classes; `null` with no such price. */
  priceCents: v.union(v.null(), v.number()),
  /** `null` when the mark is refused. */
  feeCents: v.union(v.null(), v.number()),
  refusal: v.union(v.null(), refusalValidator),
  /** Whether the viewer may open the Payments page, and what they may do there about a refusal. */
  viewer: v.object({
    viewsPayments: v.boolean(),
    mayConnect: v.boolean(),
    mayPay: v.boolean(),
  }),
});

export type OfflineQuote = Infer<typeof offlineQuoteValidator>;

export type OfflineTarget =
  | { kind: 'team'; team: Doc<'teams'> }
  | { kind: 'player'; team: Doc<'teams'>; entry: Doc<'rosterEntries'> }
  | { kind: 'free_agent'; freeAgent: Doc<'freeAgents'>; season: Doc<'seasons'> }
  | { kind: 'registration'; registration: RegistrationDoc };

export function organizationOf(target: OfflineTarget): Id<'organizations'> {
  switch (target.kind) {
    case 'team':
    case 'player':
      return target.team.organizationId;
    case 'free_agent':
      return target.freeAgent.organizationId;
    case 'registration':
      return target.registration.organizationId;
  }
}

type Price = Pick<ParentPrice, 'priceCents' | 'fees'>;

/** What the fee is taken for, as a Checkout of the same price would count it. */
interface Counted {
  /** The people the fee's floor is taken for. */
  count: number;
  /** The places of a team among them. A registration and a waiting free agent have none. */
  places: ReservedPlaces;
}

interface OfflineCharge extends Price, Counted {
  fee: ApplicationFee;
}

type Assessed =
  { refusal: OfflineRefusal; priceCents: number | null } | { refusal: null; charge: OfflineCharge };

/** The one answer to whether a price can be marked, and for what fee, so the dialog and the mark agree. */
async function assessMark(ctx: Ctx, target: OfflineTarget): Promise<Assessed> {
  if (target.kind === 'player' && target.entry.status !== 'rostered') {
    return { refusal: { code: 'not_rostered' }, priceCents: null };
  }
  if (target.kind === 'free_agent' && (await isPlacedUnpaid(ctx, target.freeAgent))) {
    return { refusal: { code: 'not_waiting' }, priceCents: null };
  }
  const subject = await subjectOf(ctx, target);
  if (subject === null) {
    return { refusal: { code: 'not_priced' }, priceCents: null };
  }
  const { priceCents, fees } = subject.price;
  const refused = (refusal: OfflineRefusal) => ({ refusal, priceCents });
  const pending = await subject.newest('pending');
  if (subject.paid !== null) return refused({ code: 'already_paid' });
  if (pending !== null) {
    const code =
      priceState(null, pending) === 'processing' ? 'payment_processing' : 'payment_in_progress';
    return refused({ code, ...(await unconfirmedOf(ctx, pending)) });
  }
  const counted = await subject.counted();
  if ('teamPayment' in counted) return refused({ code: 'payment_in_progress', ...counted });
  const organizationId = organizationOf(target);
  if (!canBeBilled(await connectedAccountOf(ctx, organizationId))) {
    return refused({ code: 'billing_unavailable' });
  }
  const fee = billedFee({ priceCents, fees }, counted.count);
  const code = await billingRefusal(ctx, organizationId, fee.owed);
  if (code !== null) return refused({ code });
  return { refusal: null, charge: { priceCents, fees, ...counted, fee } };
}

async function unconfirmedOf(
  ctx: Ctx,
  pending: Doc<'payments'> | null,
): Promise<Pick<OfflineRefusal, 'unconfirmed'>> {
  return pending !== null && (await isUnconfirmed(ctx, pending)) ? { unconfirmed: true } : {};
}

/** Their roster entry owes the price instead. */
async function isPlacedUnpaid(ctx: Ctx, { _id, status }: Doc<'freeAgents'>): Promise<boolean> {
  return status !== 'waiting' && (await freeAgentPricePaid(ctx, _id)) === null;
}

type HeldByTeamPayment = Required<Pick<OfflineRefusal, 'teamPayment'>> &
  Pick<OfflineRefusal, 'unconfirmed'>;

interface Subject {
  price: Price;
  paid: PricePaid | null;
  newest: (status: PaymentStatus) => Promise<Doc<'payments'> | null>;
  /** The team's payment, where it pays for the place or may. */
  counted: () => Promise<Counted | HeldByTeamPayment>;
}

/** `null` with no such price. */
function subjectOf(ctx: Ctx, target: OfflineTarget): Promise<Subject | null> {
  switch (target.kind) {
    case 'team':
      return teamSubject(ctx, target.team);
    case 'player':
      return playerSubject(ctx, target.team, target.entry);
    case 'free_agent':
      return freeAgentSubject(ctx, target.season, target.freeAgent);
    case 'registration':
      return registrationSubject(ctx, target.registration);
  }
}

async function teamSubject(ctx: Ctx, team: Doc<'teams'>): Promise<Subject | null> {
  const priced = await pricedTeam(ctx, team);
  return (
    priced && {
      price: priced,
      paid: await teamPricePaid(ctx, team._id),
      newest: (status) => newestTeamPayment(ctx, team._id, status),
      counted: async () => {
        const { entryIds, slots } = await teamCharge(ctx, priced);
        return { count: entryIds.length + slots, places: { entryIds, slots } };
      },
    }
  );
}

async function playerSubject(
  ctx: Ctx,
  team: Doc<'teams'>,
  entry: Doc<'rosterEntries'>,
): Promise<Subject | null> {
  const priced = await pricedPlayers(ctx, team);
  return (
    priced && {
      price: priced,
      paid: await playerPricePaid(ctx, entry._id),
      newest: (status) => newestPlayerPayment(ctx, entry._id, status),
      counted: async () => {
        const { heldByTeamPayment, count } = await playerCharge(ctx, priced, entry);
        if (!heldByTeamPayment) {
          return { count, places: { entryIds: count === 1 ? [entry._id] : [], slots: 0 } };
        }
        const teamPayment = await newestTeamPayment(ctx, team._id, 'pending');
        const isOpen = teamPayment?.checkoutCompletedAt === undefined;
        return {
          teamPayment: isOpen ? 'open' : 'processing',
          ...(await unconfirmedOf(ctx, teamPayment)),
        };
      },
    }
  );
}

/** Their price is the first to pay for their place, whichever team they get. */
async function freeAgentSubject(
  ctx: Ctx,
  season: Doc<'seasons'>,
  { _id }: Doc<'freeAgents'>,
): Promise<Subject | null> {
  const price = await pricedFreeAgents(ctx, season);
  return (
    price && {
      price,
      paid: await freeAgentPricePaid(ctx, _id),
      newest: (status) => newestFreeAgentPayment(ctx, _id, status),
      counted: () => Promise.resolve({ count: 1, places: { entryIds: [], slots: 0 } }),
    }
  );
}

async function registrationSubject(
  ctx: Ctx,
  registration: RegistrationDoc,
): Promise<Subject | null> {
  const priced = await pricedRegistration(ctx, registration);
  if (priced === null) return null;
  const { ref, price, due } = priced;
  return {
    price: due ?? price,
    // Paid classes can leave nothing of a series to pay.
    paid: due === null ? 'checkout' : await registrationPricePaid(ctx, ref),
    newest: (status) => newestRegistrationPayment(ctx, ref, status),
    counted: () => Promise.resolve({ count: due?.count ?? 0, places: { entryIds: [], slots: 0 } }),
  };
}

export async function quoteOffline(
  ctx: Ctx,
  target: OfflineTarget,
): Promise<Omit<OfflineQuote, 'viewer'>> {
  const name = await nameOf(ctx, target);
  const assessed = await assessMark(ctx, target);
  if (assessed.refusal !== null) return { name, ...assessed, feeCents: null };
  const { priceCents, fee } = assessed.charge;
  return { name, priceCents, feeCents: fee.owed, refusal: null };
}

async function nameOf(ctx: Ctx, target: OfflineTarget): Promise<string> {
  if (target.kind === 'team') return target.team.name;
  const { minorName, userId } = personOf(target);
  return minorName ?? (await ctx.db.get('users', userId))?.name ?? '';
}

function personOf(target: Exclude<OfflineTarget, { kind: 'team' }>): {
  userId: Id<'users'>;
  minorName?: string | undefined;
} {
  switch (target.kind) {
    case 'player':
      return target.entry;
    case 'free_agent':
      return { userId: target.freeAgent.userId };
    case 'registration': {
      const { userId, participant } = target.registration;
      return {
        userId,
        minorName: participant.kind === 'minor' ? participant.minorName : undefined,
      };
    }
  }
}

/** What the mark names as paid for. */
function paidForFieldsOf(target: OfflineTarget) {
  const { kind } = target;
  if (kind === 'registration') {
    const { registration } = target;
    return { kind, ...feeParentFieldsOf(registration), ...registrationRef(registration) };
  }
  if (kind === 'free_agent') {
    const { _id: freeAgentId, seasonId } = target.freeAgent;
    return { kind: 'player' as const, seasonId, freeAgentId };
  }
  const { team } = target;
  return {
    ...{ kind, teamId: team._id },
    ...parentFieldsOf(team),
    ...(kind === 'player' && { rosterEntryId: target.entry._id }),
  };
}

/** Answers the fee billed, in cents. */
export async function recordOfflinePayment(
  ctx: MutationCtx,
  target: OfflineTarget,
  markedByUserId: Id<'users'>,
): Promise<number> {
  // A place the team has paid for is taken first, so the entry's fee is not billed again.
  if ('team' in target) await refreshTeamConfirmation(ctx, target.team._id);
  const assessed = await assessMark(ctx, target);
  if (assessed.refusal !== null) throw new ConvexError(assessed.refusal);
  const { priceCents, fees, count, places, fee } = assessed.charge;
  const offlinePaymentId = await ctx.db.insert('offlinePayments', {
    organizationId: organizationOf(target),
    ...paidForFieldsOf(target),
    base: priceCents,
    bps: fees.feePercentBps,
    floorCents: fees.feeFloorCents,
    count,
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

/** Hands a free agent's mark to the entry they were just placed in, as `attachFreeAgentPayment` does a payment. */
export async function attachFreeAgentMark(
  ctx: MutationCtx,
  mark: Doc<'offlinePayments'>,
  place: EntryPlace,
): Promise<void> {
  const { _id: offlinePaymentId, organizationId, billedFeeId } = mark;
  await ctx.db.patch('offlinePayments', offlinePaymentId, place);
  await coverEntry(ctx, place, {
    ...{ organizationId, offlinePaymentId },
    ...parentFieldsOf(mark),
    ...(billedFeeId !== undefined && { billedFeeId }),
    status: 'billed',
  });
}

/** Takes the mark back off the entry they were removed from, for their next team. */
export async function detachFreeAgentMark(
  ctx: MutationCtx,
  { _id }: Doc<'offlinePayments'>,
  place: EntryPlace,
): Promise<void> {
  await ctx.db.patch('offlinePayments', _id, { teamId: undefined, rosterEntryId: undefined });
  await releaseEntry(ctx, place);
}

/** Names the series on the marks of the classes it takes the place of. They stay paid for those classes. */
export async function creditOfflinePayments(
  ctx: MutationCtx,
  marks: readonly Doc<'offlinePayments'>[],
  creditedToRegistrationId: Id<'trainingRegistrations'>,
): Promise<void> {
  for (const { _id } of marks) {
    await ctx.db.patch('offlinePayments', _id, { creditedToRegistrationId });
  }
}
