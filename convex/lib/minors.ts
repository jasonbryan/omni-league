import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import {
  MAX_SAVED_MINORS,
  MINOR_MESSAGES,
  checkMinorName,
  minorNameKey,
  type SavedMinorRefusal,
} from './minorName';

type ReadCtx = Pick<QueryCtx, 'db'>;
type WriteCtx = Pick<MutationCtx, 'db'>;

const DELETION_BATCH = 100;

function refuse(code: SavedMinorRefusal['code'], message: string): never {
  throw new ConvexError({ field: 'minorName', code, message } satisfies SavedMinorRefusal);
}

function checkedName(name: string): string {
  const checked = checkMinorName(name);
  if (!checked.ok) throw new ConvexError({ ...checked.error });
  return checked.name;
}

/** By name. */
export async function savedMinorsOf(
  ctx: ReadCtx,
  guardianUserId: Id<'users'>,
): Promise<Doc<'minors'>[]> {
  return ctx.db
    .query('minors')
    .withIndex('by_guardianUserId_and_nameKey', (q) => q.eq('guardianUserId', guardianUserId))
    .take(MAX_SAVED_MINORS);
}

async function assertNameFree(
  ctx: ReadCtx,
  guardianUserId: Id<'users'>,
  name: string,
  renamedId: Id<'minors'> | null,
): Promise<void> {
  const same = await ctx.db
    .query('minors')
    .withIndex('by_guardianUserId_and_nameKey', (q) =>
      q.eq('guardianUserId', guardianUserId).eq('nameKey', minorNameKey(name)),
    )
    .unique();
  if (same && same._id !== renamedId) refuse('minorSaved', MINOR_MESSAGES.minorSaved(same.name));
}

/** The caller has checked that the guardian is the one signed in. */
export async function saveMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  enteredName: string,
): Promise<{ minorId: Id<'minors'>; name: string }> {
  const name = checkedName(enteredName);
  await assertNameFree(ctx, guardianUserId, name, null);
  const saved = await savedMinorsOf(ctx, guardianUserId);
  if (saved.length >= MAX_SAVED_MINORS) {
    refuse('savedMinorLimit', MINOR_MESSAGES.savedMinorLimit);
  }
  const minorId = await ctx.db.insert('minors', {
    guardianUserId,
    name,
    nameKey: minorNameKey(name),
    createdAt: Date.now(),
  });
  return { minorId, name };
}

/** Another guardian's minor is refused like an unknown one. */
async function ownMinor(
  ctx: ReadCtx,
  guardianUserId: Id<'users'>,
  minorId: Id<'minors'>,
): Promise<Doc<'minors'>> {
  const minor = await ctx.db.get('minors', minorId);
  if (minor?.guardianUserId !== guardianUserId) refuse('minorGone', MINOR_MESSAGES.minorGone);
  return minor;
}

export async function renameSavedMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  minorId: Id<'minors'>,
  enteredName: string,
): Promise<{ minorId: Id<'minors'>; name: string }> {
  await ownMinor(ctx, guardianUserId, minorId);
  const name = checkedName(enteredName);
  await assertNameFree(ctx, guardianUserId, name, minorId);
  await ctx.db.patch('minors', minorId, { name, nameKey: minorNameKey(name) });
  return { minorId, name };
}

export async function removeSavedMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  minorId: Id<'minors'>,
): Promise<void> {
  await ownMinor(ctx, guardianUserId, minorId);
  await ctx.db.delete('minors', minorId);
}

export async function deleteUserMinors(ctx: WriteCtx, guardianUserId: Id<'users'>): Promise<void> {
  for (;;) {
    const batch = await ctx.db
      .query('minors')
      .withIndex('by_guardianUserId_and_nameKey', (q) => q.eq('guardianUserId', guardianUserId))
      .take(DELETION_BATCH);
    for (const minor of batch) await ctx.db.delete('minors', minor._id);
    if (batch.length < DELETION_BATCH) return;
  }
}
