// The only writer of `feeAssessments`, so a roster place is reserved by one payment at a time, and of
// `billedFees` and `billedFeeGroups`, so a fee no payment carries is billed once and its group's totals hold.
// Every exported write that touches a team's fees ends with the refresh, so its confirmation changes in the same transaction.
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { applicationFee } from '../payments/fee';
import type { BilledFeeReason } from './billedFees';
import {
  feeParentFieldsOf,
  isTournament,
  parentFieldsOf,
  type FeeParentFields,
  type ParentDoc,
} from './parent';
import { placePassesOn, type PlaceReuseLimits } from './placeReuse';
import { copiedFees, type CopiedFees, type MayHoldFees } from './priceWrites';
import { registrationRef, type RegistrationDoc, type RegistrationRef } from './registrationRef';
import {
  assessmentsOf,
  billsLateAdditions,
  freePrepaidSlots,
  isFreeSlot,
  isPaidAssessment,
  rosteredEntriesOf,
  teamAndParent,
  writeTeamConfirmation,
} from './teamConfirmation';
import { chargesNothing } from './teamPricing';

export interface ReservedPlaces {
  entryIds: readonly Id<'rosterEntries'>[];
  slots: number;
}

/** A payment of a team price or a player price, which is the only kind that reserves places. */
export type TeamPayment = Doc<'payments'> & { teamId: Id<'teams'> };

export async function reserveAssessments(
  ctx: MutationCtx,
  payment: TeamPayment,
  { entryIds, slots }: ReservedPlaces,
): Promise<void> {
  const row = {
    organizationId: payment.organizationId,
    ...parentFieldsOf(payment),
    teamId: payment.teamId,
    paymentId: payment._id,
    status: 'reserved' as const,
  };
  for (const rosterEntryId of entryIds) {
    await ctx.db.insert('feeAssessments', { ...row, rosterEntryId });
  }
  for (let slot = 0; slot < slots; slot++) await ctx.db.insert('feeAssessments', row);
  await refreshTeamConfirmation(ctx, payment.teamId);
}

/** Bills what an offline payment owes, once, and writes the places of a team it is the first to pay for. Answers the billed fee, or `null` when nothing is owed. */
export async function billOffline(
  ctx: MutationCtx,
  payment: Doc<'offlinePayments'>,
  { entryIds, slots }: ReservedPlaces,
): Promise<Id<'billedFees'> | null> {
  const { _id: offlinePaymentId, organizationId, teamId } = payment;
  const { base, bps, floorCents, count, owed } = payment;
  const billedFeeId =
    owed === 0
      ? null
      : await recordBilledFee(ctx, {
          ...{ organizationId, base, bps, floorCents, count },
          ...feeParentFieldsOf(payment),
          reason: 'offline',
          offlinePaymentId,
          amountCents: owed,
        });
  if (teamId === undefined) return billedFeeId;
  const row = {
    ...{ organizationId, teamId, offlinePaymentId },
    ...parentFieldsOf(payment),
    ...(billedFeeId !== null && { billedFeeId }),
    status: 'billed' as const,
  };
  for (const rosterEntryId of entryIds) {
    await ctx.db.insert('feeAssessments', { ...row, rosterEntryId });
  }
  for (let slot = 0; slot < slots; slot++) await ctx.db.insert('feeAssessments', row);
  await refreshTeamConfirmation(ctx, teamId);
  return billedFeeId;
}

/** Call it once the payment is stored as paid: the refresh reads the payment too. */
export async function carryAssessments(ctx: MutationCtx, payment: TeamPayment): Promise<void> {
  for (const row of await reservedBy(ctx, payment._id)) {
    await ctx.db.patch('feeAssessments', row._id, {
      status: row.rosterEntryId === undefined ? 'prepaid_slot' : 'carried',
    });
  }
  await billShortfall(ctx, payment);
  await refreshTeamConfirmation(ctx, payment.teamId);
}

export async function releaseAssessments(
  ctx: MutationCtx,
  { _id, teamId }: TeamPayment,
): Promise<void> {
  for (const row of await reservedBy(ctx, _id)) {
    await ctx.db.delete('feeAssessments', row._id);
  }
  await refreshTeamConfirmation(ctx, teamId);
}

/** A roster entry on its team. */
export interface EntryPlace {
  teamId: Id<'teams'>;
  rosterEntryId: Id<'rosterEntries'>;
}

type PaidBefore = Pick<
  Doc<'feeAssessments'>,
  'organizationId' | 'seasonId' | 'tournamentId' | 'paymentId' | 'offlinePaymentId' | 'billedFeeId'
> & { status: 'carried' | 'billed' };

/** Writes the place of an entry that what its player paid before they had a team already pays for. */
export async function coverEntry(
  ctx: MutationCtx,
  { teamId, rosterEntryId }: EntryPlace,
  paid: PaidBefore,
): Promise<void> {
  await ctx.db.insert('feeAssessments', { ...paid, teamId, rosterEntryId });
  await refreshTeamConfirmation(ctx, teamId);
}

/** Leaves the team no free place, because what paid for it goes with the person. */
export async function releaseEntry(
  ctx: MutationCtx,
  { teamId, rosterEntryId }: EntryPlace,
): Promise<void> {
  const rows = await ctx.db
    .query('feeAssessments')
    .withIndex('by_rosterEntryId', (q) => q.eq('rosterEntryId', rosterEntryId))
    .collect();
  for (const row of rows) {
    if (row.releasedAt !== undefined) continue;
    await ctx.db.patch('feeAssessments', row._id, { releasedAt: Date.now() });
  }
  await refreshTeamConfirmation(ctx, teamId);
}

/**
 * Frees the paid places of players who left while places still pass on, gives the free places to the
 * rostered entries no payment has assessed, bills the organization for the entries it owes for, then
 * stores whether the team is confirmed. A gone team, season, or tournament is left alone, because
 * account deletion calls it and must not throw.
 */
export async function refreshTeamConfirmation(
  ctx: Pick<MutationCtx, 'db'>,
  teamId: Id<'teams'>,
): Promise<void> {
  const found = await teamAndParent(ctx, teamId);
  if (!found) return;
  await releasePlaces(ctx, teamId, found.parent);
  await fillFreeSlots(ctx, teamId);
  const reason = await unassessedBilledAs(ctx, teamId, found.parent);
  if (reason !== null) await billUnassessedEntries(ctx, teamId, found.parent, reason);
  await writeTeamConfirmation(ctx, found);
}

/** The row keeps naming the player who left, so one free place, with what paid for it, takes over from it. */
async function releasePlaces(
  ctx: Pick<MutationCtx, 'db'>,
  teamId: Id<'teams'>,
  parent: PlaceReuseLimits,
): Promise<void> {
  for (const row of await assessmentsOf(ctx, teamId)) {
    const { _id, organizationId, rosterEntryId, status } = row;
    const { paymentId, billedFeeId, offlinePaymentId } = row;
    if (rosterEntryId === undefined || row.releasedAt !== undefined) continue;
    if (!isPaidAssessment(row) || !(await leftInTime(ctx, rosterEntryId, parent))) continue;
    await ctx.db.patch('feeAssessments', _id, { releasedAt: Date.now() });
    await ctx.db.insert('feeAssessments', {
      organizationId,
      ...parentFieldsOf(row),
      teamId,
      status: status === 'billed' ? 'billed' : 'prepaid_slot',
      ...(paymentId !== undefined && { paymentId }),
      ...(billedFeeId !== undefined && { billedFeeId }),
      ...(offlinePaymentId !== undefined && { offlinePaymentId }),
      releasedFromAssessmentId: _id,
    });
  }
}

/** Whether the player left while places still pass on. An entry is gone once its account is deleted, which looks at the team again in the same transaction. */
export async function leftInTime(
  ctx: Pick<QueryCtx, 'db'>,
  rosterEntryId: Id<'rosterEntries'>,
  limits: PlaceReuseLimits,
): Promise<boolean> {
  const entry = await ctx.db.get('rosterEntries', rosterEntryId);
  const leftAt = entry === null ? Date.now() : entry.removedAt;
  return leftAt !== undefined && placePassesOn(limits, leftAt);
}

async function fillFreeSlots(ctx: Pick<MutationCtx, 'db'>, teamId: Id<'teams'>): Promise<void> {
  const assessments = await assessmentsOf(ctx, teamId);
  const freeSlots = assessments
    .filter(isFreeSlot)
    .sort((a, b) => a._creationTime - b._creationTime);
  if (freeSlots.length === 0) return;
  const waiting = await unassessedEntries(ctx, teamId, assessments);
  for (const [index, slot] of freeSlots.slice(0, waiting.length).entries()) {
    await ctx.db.patch('feeAssessments', slot._id, { rosterEntryId: waiting[index]._id });
  }
}

/** `null` where a player's entry waits for a payment instead. */
async function unassessedBilledAs(
  ctx: Pick<QueryCtx, 'db'>,
  teamId: Id<'teams'>,
  parent: ParentDoc,
): Promise<BilledFeeReason | null> {
  if (chargesNothing(parent)) return 'free_season';
  return (await billsLateAdditions(ctx, teamId, parent)) ? 'team_only_late_addition' : null;
}

/** Without copied fee settings it was never published, so nothing is owed yet. */
async function billUnassessedEntries(
  ctx: Pick<MutationCtx, 'db'>,
  teamId: Id<'teams'>,
  parent: ParentDoc,
  reason: BilledFeeReason,
): Promise<void> {
  const fees = copiedFees(parent);
  if (fees === null) return;
  const entries = await unassessedEntries(ctx, teamId, await assessmentsOf(ctx, teamId));
  for (const entry of entries) {
    await billEntryFloor(ctx, entry, { parent, fees }, reason);
  }
}

async function billEntryFloor(
  ctx: Pick<MutationCtx, 'db'>,
  { _id: rosterEntryId, teamId }: Doc<'rosterEntries'>,
  { parent, fees }: { parent: ParentDoc; fees: CopiedFees },
  reason: BilledFeeReason,
): Promise<void> {
  const owner = {
    organizationId: parent.organizationId,
    ...(isTournament(parent) ? { tournamentId: parent._id } : { seasonId: parent._id }),
  };
  const billedFeeId = await recordBilledFee(ctx, {
    ...owner,
    ...floorFee(fees),
    reason,
    rosterEntryId,
  });
  await ctx.db.insert('feeAssessments', {
    ...owner,
    teamId,
    rosterEntryId,
    billedFeeId,
    status: 'billed',
  });
}

/** What one person who takes a place owes, where no payment carries it. */
function floorFee({ feePercentBps, feeFloorCents, feeShownToPayer }: CopiedFees) {
  const calculation = { base: 0, bps: feePercentBps, floorCents: feeFloorCents, count: 1 };
  const { shortfall } = applicationFee({
    ...calculation,
    shownToPayer: feeShownToPayer,
    checkout: false,
  });
  return { ...calculation, amountCents: shortfall };
}

/** What the refresh would bill for this many new entries. `team` is `null` for a team not written yet. */
export async function newBilledFeeCents(
  ctx: Pick<QueryCtx, 'db'>,
  parent: ParentDoc,
  team: Doc<'teams'> | null,
  newEntryCount: number,
): Promise<number> {
  const fees = copiedFees(parent);
  if (fees === null) return 0;
  const isBilled =
    team === null
      ? chargesNothing(parent)
      : (await unassessedBilledAs(ctx, team._id, parent)) !== null;
  if (!isBilled) return 0;
  const freeSlots = team === null ? 0 : await freePrepaidSlots(ctx, team._id);
  return Math.max(0, newEntryCount - freeSlots) * floorFee(fees).amountCents;
}

/** What a registration with no price adds to the organization's bill. */
export function freeRegistrationFeeCents(program: MayHoldFees): number {
  const fees = copiedFees(program);
  return fees === null ? 0 : floorFee(fees).amountCents;
}

/** Bills one person's place in a camp session, a training series, or a class. The caller has written the registration, and checked that nothing has collected this person's floor. */
export async function billFreeRegistration(
  ctx: Pick<MutationCtx, 'db'>,
  program: MayHoldFees,
  registration: RegistrationDoc,
): Promise<void> {
  const fees = copiedFees(program);
  if (fees === null) return;
  await recordBilledFee(ctx, {
    organizationId: registration.organizationId,
    ...feeParentFieldsOf(registration),
    ...registrationRef(registration),
    ...floorFee(fees),
    reason: 'free_season',
  });
}

/** Once per payment, whichever path marks it paid. */
async function billShortfall(ctx: Pick<MutationCtx, 'db'>, payment: TeamPayment): Promise<void> {
  if (payment.shortfall === 0) return;
  const billed = await ctx.db
    .query('billedFees')
    .withIndex('by_paymentId', (q) => q.eq('paymentId', payment._id))
    .first();
  if (billed !== null) return;
  await recordBilledFee(ctx, {
    organizationId: payment.organizationId,
    ...parentFieldsOf(payment),
    reason: 'shortfall',
    paymentId: payment._id,
    amountCents: payment.shortfall,
    base: payment.base,
    bps: payment.bps,
    floorCents: payment.floorCents,
    count: payment.count,
  });
}

type NewBilledFee = Pick<
  Doc<'billedFees'>,
  'organizationId' | 'reason' | 'amountCents' | 'base' | 'bps' | 'floorCents' | 'count'
> &
  FeeParentFields &
  (
    | RegistrationRef
    | { rosterEntryId: Id<'rosterEntries'> }
    | { paymentId: Id<'payments'> }
    | { offlinePaymentId: Id<'offlinePayments'> }
  );

/** The only insert into `billedFees`, so each one is in its group's totals. */
async function recordBilledFee(
  ctx: Pick<MutationCtx, 'db'>,
  fee: NewBilledFee,
): Promise<Id<'billedFees'>> {
  const now = Date.now();
  const groupId = await addToPendingGroup(ctx, fee, now);
  return ctx.db.insert('billedFees', { ...fee, groupId, billedAt: now });
}

async function addToPendingGroup(
  ctx: Pick<MutationCtx, 'db'>,
  fee: NewBilledFee,
  updatedAt: number,
): Promise<Id<'billedFeeGroups'>> {
  const { organizationId, reason, amountCents } = fee;
  const parent = feeParentFieldsOf(fee);
  const group = await pendingGroup(ctx, parent, reason);
  if (group === null) {
    return ctx.db.insert('billedFeeGroups', {
      organizationId,
      ...parent,
      reason,
      count: 1,
      amountCents,
      status: 'pending',
      updatedAt,
    });
  }
  await ctx.db.patch('billedFeeGroups', group._id, {
    count: group.count + 1,
    amountCents: group.amountCents + amountCents,
    updatedAt,
  });
  return group._id;
}

/** The index follows the parent: every tournament's group has the same absent `seasonId`, so the season index would find another tournament's. */
function pendingGroup(
  ctx: Pick<QueryCtx, 'db'>,
  parent: FeeParentFields,
  reason: BilledFeeReason,
): Promise<Doc<'billedFeeGroups'> | null> {
  const groups = ctx.db.query('billedFeeGroups');
  if ('campId' in parent) {
    return groups
      .withIndex('by_campId_and_reason_and_status', (q) =>
        q.eq('campId', parent.campId).eq('reason', reason).eq('status', 'pending'),
      )
      .first();
  }
  if ('trainingId' in parent) {
    return groups
      .withIndex('by_trainingId_and_reason_and_status', (q) =>
        q.eq('trainingId', parent.trainingId).eq('reason', reason).eq('status', 'pending'),
      )
      .first();
  }
  if ('tournamentId' in parent) {
    return groups
      .withIndex('by_tournamentId_and_reason_and_status', (q) =>
        q.eq('tournamentId', parent.tournamentId).eq('reason', reason).eq('status', 'pending'),
      )
      .first();
  }
  return groups
    .withIndex('by_seasonId_and_reason_and_status', (q) =>
      q.eq('seasonId', parent.seasonId).eq('reason', reason).eq('status', 'pending'),
    )
    .first();
}

/** Puts a waiting group on a bill for good, so the next fee of its parent and reason opens another group. */
export async function closeFeeGroup(
  ctx: Pick<MutationCtx, 'db'>,
  group: Doc<'billedFeeGroups'>,
  bill: { platformBillId: Id<'platformBills'>; itemDescription: string },
): Promise<void> {
  if (group.status !== 'pending') throw new Error('Only a pending group can go on a bill');
  await ctx.db.patch('billedFeeGroups', group._id, {
    ...bill,
    status: 'invoiced',
    updatedAt: Date.now(),
  });
}

/** The first id stays: a second item for the group is one too many, and the invoice's total shows it. */
export async function storeInvoiceItem(
  ctx: Pick<MutationCtx, 'db'>,
  billedFeeGroupId: Id<'billedFeeGroups'>,
  stripeInvoiceItemId: string,
): Promise<void> {
  const group = await ctx.db.get('billedFeeGroups', billedFeeGroupId);
  if (group?.status !== 'invoiced') throw new Error('Only a group on a bill has an invoice item');
  if (group.stripeInvoiceItemId !== undefined) return;
  await ctx.db.patch('billedFeeGroups', billedFeeGroupId, {
    stripeInvoiceItemId,
    updatedAt: Date.now(),
  });
}

/** The rostered entries no assessment names, longest on the roster first. */
async function unassessedEntries(
  ctx: Pick<QueryCtx, 'db'>,
  teamId: Id<'teams'>,
  assessments: readonly Doc<'feeAssessments'>[],
): Promise<Doc<'rosterEntries'>[]> {
  const assessed = new Set(assessments.map(({ rosterEntryId }) => rosterEntryId));
  const rostered = await rosteredEntriesOf(ctx, teamId);
  // The index gives the order the entries were written in, which the stable sort keeps for a guardian
  // and a minor added at the same moment.
  return rostered.filter(({ _id }) => !assessed.has(_id)).sort((a, b) => a.addedAt - b.addedAt);
}

async function reservedBy(
  ctx: Pick<QueryCtx, 'db'>,
  paymentId: Id<'payments'>,
): Promise<Doc<'feeAssessments'>[]> {
  const rows = await ctx.db
    .query('feeAssessments')
    .withIndex('by_paymentId', (q) => q.eq('paymentId', paymentId))
    .collect();
  return rows.filter(({ status }) => status === 'reserved');
}
