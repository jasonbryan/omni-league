import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { parentIdFields } from './parent';

type Ctx = Pick<QueryCtx, 'db'>;

/** A price an organizer recorded as paid outside the platform. It has no status, because a mark is never taken back. */
export const offlinePaymentFields = {
  organizationId: v.id('organizations'),
  ...parentIdFields,
  teamId: v.id('teams'),
  kind: v.union(v.literal('team'), v.literal('player')),
  /** Set on a `player` mark. The entry may be gone: the mark is the platform's fee record. */
  rosterEntryId: v.optional(v.id('rosterEntries')),
  /** What the fee was calculated from, and its parts. */
  base: v.number(),
  bps: v.number(),
  floorCents: v.number(),
  count: v.number(),
  percentPart: v.number(),
  floorPart: v.number(),
  owed: v.number(),
  /** The places the fee is the first to pay for, `count` in all. */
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
