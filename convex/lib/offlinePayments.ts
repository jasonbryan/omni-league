import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { feeParentIdFields } from './parent';
import { registrationIdFields, type RegistrationRef } from './registrationRef';

type Ctx = Pick<QueryCtx, 'db'>;

/** A price an organizer recorded as paid outside the platform. It has no status, because a mark is never taken back. */
export const offlinePaymentFields = {
  organizationId: v.id('organizations'),
  ...feeParentIdFields,
  /** Absent on a `registration`, which one of the registration ids names. Also absent on a free agent's mark while they wait. */
  teamId: v.optional(v.id('teams')),
  ...registrationIdFields,
  /** The series that took the place of the class this mark paid for, whatever the series costs. */
  creditedToRegistrationId: v.optional(v.id('trainingRegistrations')),
  kind: v.union(v.literal('team'), v.literal('player'), v.literal('registration')),
  /** Set on a `player` mark, but not while a free agent waits. The entry may be gone: the mark is the platform's fee record. */
  rosterEntryId: v.optional(v.id('rosterEntries')),
  /** Who was marked before they had a team. Placement adds the team and the entry, and removal takes both off again. */
  freeAgentId: v.optional(v.id('freeAgents')),
  /** What the fee was calculated from, and its parts. */
  base: v.number(),
  bps: v.number(),
  floorCents: v.number(),
  count: v.number(),
  percentPart: v.number(),
  floorPart: v.number(),
  owed: v.number(),
  /** The places of a team the fee is the first to pay for, `count` in all. None for a free agent, whose place goes with them. */
  entriesBilled: v.number(),
  slotsBilled: v.number(),
  /** Absent when nothing is `owed`. */
  billedFeeId: v.optional(v.id('billedFees')),
  /** The account may be gone. */
  markedByUserId: v.id('users'),
  markedAt: v.number(),
};

export function offlineTeamPayment(
  ctx: Ctx,
  teamId: Id<'teams'>,
): Promise<Doc<'offlinePayments'> | null> {
  return ctx.db
    .query('offlinePayments')
    .withIndex('by_teamId_and_kind', (q) => q.eq('teamId', teamId).eq('kind', 'team'))
    .first();
}

export function offlinePlayerPayment(
  ctx: Ctx,
  rosterEntryId: Id<'rosterEntries'>,
): Promise<Doc<'offlinePayments'> | null> {
  return ctx.db
    .query('offlinePayments')
    .withIndex('by_rosterEntryId', (q) => q.eq('rosterEntryId', rosterEntryId))
    .first();
}

export function offlineFreeAgentPayment(
  ctx: Ctx,
  freeAgentId: Id<'freeAgents'>,
): Promise<Doc<'offlinePayments'> | null> {
  return ctx.db
    .query('offlinePayments')
    .withIndex('by_freeAgentId', (q) => q.eq('freeAgentId', freeAgentId))
    .first();
}

/** Every entry of the team marked paid offline, removed ones included. */
export function offlinePlayerPaymentsOfTeam(
  ctx: Ctx,
  teamId: Id<'teams'>,
): Promise<Doc<'offlinePayments'>[]> {
  return ctx.db
    .query('offlinePayments')
    .withIndex('by_teamId_and_kind', (q) => q.eq('teamId', teamId).eq('kind', 'player'))
    .collect();
}

export function offlineRegistrationPayment(
  ctx: Ctx,
  ref: RegistrationRef,
): Promise<Doc<'offlinePayments'> | null> {
  const marks = ctx.db.query('offlinePayments');
  const ofRegistration =
    'campRegistrationId' in ref
      ? marks.withIndex('by_campRegistrationId', (q) =>
          q.eq('campRegistrationId', ref.campRegistrationId),
        )
      : marks.withIndex('by_trainingRegistrationId', (q) =>
          q.eq('trainingRegistrationId', ref.trainingRegistrationId),
        );
  return ofRegistration.first();
}
