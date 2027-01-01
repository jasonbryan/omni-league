import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { feeParentIdFields } from './parent';
import { registrationIdFields, type RegistrationRef } from './registrationRef';

type Ctx = Pick<QueryCtx, 'db'>;

export const offlinePaymentFields = {
  organizationId: v.id('organizations'),
  ...feeParentIdFields,
  teamId: v.optional(v.id('teams')),
  ...registrationIdFields,
  creditedToRegistrationId: v.optional(v.id('trainingRegistrations')),
  kind: v.union(v.literal('team'), v.literal('player'), v.literal('registration')),
  rosterEntryId: v.optional(v.id('rosterEntries')),
  freeAgentId: v.optional(v.id('freeAgents')),
  base: v.number(),
  bps: v.number(),
  floorCents: v.number(),
  count: v.number(),
  percentPart: v.number(),
  floorPart: v.number(),
  owed: v.number(),
  entriesBilled: v.number(),
  slotsBilled: v.number(),
  billedFeeId: v.optional(v.id('billedFees')),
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
