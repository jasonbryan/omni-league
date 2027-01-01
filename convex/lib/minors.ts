import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import type { Participant, ParticipantName } from './individualRegistration';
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

/** Each holds a copy of the name in `participant.minorName`. */
const TABLES_WITH_COPIES = [
  'campRegistrations',
  'campWaitlistEntries',
  'trainingRegistrations',
  'trainingWaitlistEntries',
] as const;

const COPIES_PAGE = 100;

function refuse(code: SavedMinorRefusal['code'], message: string): never {
  throw new ConvexError({ field: 'minorName', code, message } satisfies SavedMinorRefusal);
}

function checkedName(name: string): string {
  const checked = checkMinorName(name);
  if (!checked.ok) throw new ConvexError({ ...checked.error });
  return checked.name;
}

/** By name, the removed ones left out. */
export async function savedMinorsOf(
  ctx: ReadCtx,
  guardianUserId: Id<'users'>,
): Promise<Doc<'minors'>[]> {
  return ctx.db
    .query('minors')
    .withIndex('by_guardianUserId_and_removedAt_and_nameKey', (q) =>
      q.eq('guardianUserId', guardianUserId).eq('removedAt', undefined),
    )
    .take(MAX_SAVED_MINORS);
}

/** A removed one included. */
function minorNamed(
  ctx: ReadCtx,
  guardianUserId: Id<'users'>,
  name: string,
): Promise<Doc<'minors'> | null> {
  return ctx.db
    .query('minors')
    .withIndex('by_guardianUserId_and_nameKey', (q) =>
      q.eq('guardianUserId', guardianUserId).eq('nameKey', minorNameKey(name)),
    )
    .unique();
}

/** The caller has checked that the guardian is the one signed in. A removed minor of that name comes back, with their registrations. */
export async function saveMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  enteredName: string,
  { skipLimit = false }: { skipLimit?: boolean } = {},
): Promise<{ minorId: Id<'minors'>; name: string }> {
  const name = checkedName(enteredName);
  const same = await minorNamed(ctx, guardianUserId, name);
  if (same && same.removedAt === undefined) {
    refuse('minorSaved', MINOR_MESSAGES.minorSaved(same.name));
  }
  if (!skipLimit && (await savedMinorsOf(ctx, guardianUserId)).length >= MAX_SAVED_MINORS) {
    refuse('savedMinorLimit', MINOR_MESSAGES.savedMinorLimit);
  }
  if (same) {
    await ctx.db.patch('minors', same._id, { removedAt: undefined });
    await setName(ctx, same, name);
    return { minorId: same._id, name };
  }
  const minorId = await ctx.db.insert('minors', {
    guardianUserId,
    name,
    nameKey: minorNameKey(name),
    createdAt: Date.now(),
  });
  return { minorId, name };
}

/** The saved one of that name, or a new one, past the limit too. */
async function findOrSaveMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  name: string,
): Promise<{ minorId: Id<'minors'>; name: string }> {
  const same = await minorNamed(ctx, guardianUserId, name);
  if (same && same.removedAt === undefined) return { minorId: same._id, name: same.name };
  return saveMinor(ctx, guardianUserId, name, { skipLimit: true });
}

/** For demo and test data, which names a minor. */
export async function participantNamed(
  ctx: WriteCtx,
  userId: Id<'users'>,
  participant: ParticipantName,
): Promise<Participant> {
  if (participant.kind === 'self') return participant;
  const { minorId, name } = await findOrSaveMinor(ctx, userId, participant.minorName);
  return { kind: 'minor', minorId, minorName: name };
}

/** Another guardian's minor and a removed one are refused like an unknown one. */
export async function ownMinor(
  ctx: ReadCtx,
  guardianUserId: Id<'users'>,
  minorId: Id<'minors'>,
): Promise<Doc<'minors'>> {
  const minor = await ctx.db.get('minors', minorId);
  if (minor?.guardianUserId !== guardianUserId || minor.removedAt !== undefined) {
    refuse('minorGone', MINOR_MESSAGES.minorGone);
  }
  return minor;
}

function copiesAfter(
  ctx: ReadCtx,
  table: (typeof TABLES_WITH_COPIES)[number],
  minorId: Id<'minors'>,
  creationTime: number,
) {
  return ctx.db
    .query(table)
    .withIndex('by_participant_minorId', (q) =>
      q.eq('participant.minorId', minorId).gt('_creationTime', creationTime),
    );
}

async function hasCopies(ctx: ReadCtx, minorId: Id<'minors'>): Promise<boolean> {
  for (const table of TABLES_WITH_COPIES) {
    if ((await copiesAfter(ctx, table, minorId, 0).first()) !== null) return true;
  }
  return false;
}

/** On the saved minor and every copy. */
async function setName(ctx: WriteCtx, minor: Doc<'minors'>, name: string): Promise<void> {
  if (name === minor.name) return;
  await ctx.db.patch('minors', minor._id, { name, nameKey: minorNameKey(name) });
  const participant = { kind: 'minor', minorId: minor._id, minorName: name } as const;
  for (const table of TABLES_WITH_COPIES) {
    // A renamed row stays in the index, so each page starts after the last row read.
    for (let after = 0; ;) {
      const page = await copiesAfter(ctx, table, minor._id, after).take(COPIES_PAGE);
      for (const row of page) await ctx.db.patch(table, row._id, { participant });
      if (page.length < COPIES_PAGE) break;
      after = page[page.length - 1]._creationTime;
    }
  }
}

export async function renameSavedMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  minorId: Id<'minors'>,
  enteredName: string,
): Promise<{ minorId: Id<'minors'>; name: string }> {
  const minor = await ownMinor(ctx, guardianUserId, minorId);
  const name = checkedName(enteredName);
  const same = await minorNamed(ctx, guardianUserId, name);
  if (same && same._id !== minorId) {
    if (same.removedAt === undefined) refuse('minorSaved', MINOR_MESSAGES.minorSaved(same.name));
    refuse('minorRemoved', MINOR_MESSAGES.minorRemoved(same.name));
  }
  await setName(ctx, minor, name);
  return { minorId, name };
}

/** A minor who is registered or waiting, or was, is kept and marked: those places stay, and point at the row. */
export async function removeSavedMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  minorId: Id<'minors'>,
): Promise<void> {
  await ownMinor(ctx, guardianUserId, minorId);
  if (await hasCopies(ctx, minorId)) {
    await ctx.db.patch('minors', minorId, { removedAt: Date.now() });
  } else {
    await ctx.db.delete('minors', minorId);
  }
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
