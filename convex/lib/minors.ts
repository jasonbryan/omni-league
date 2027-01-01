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
import type { RosterMinor } from './rosterWrites';

type ReadCtx = Pick<QueryCtx, 'db'>;
type WriteCtx = Pick<MutationCtx, 'db'>;

const DELETION_BATCH = 100;

const TABLES_WITH_PARTICIPANT = [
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

export async function findOrSaveMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  enteredName: string,
): Promise<RosterMinor> {
  const same = await minorNamed(ctx, guardianUserId, enteredName);
  if (same && same.removedAt === undefined) return { minorId: same._id, minorName: same.name };
  const { minorId, name } = await saveMinor(ctx, guardianUserId, enteredName, { skipLimit: true });
  return { minorId, minorName: name };
}

export async function participantNamed(
  ctx: WriteCtx,
  userId: Id<'users'>,
  participant: ParticipantName,
): Promise<Participant> {
  if (participant.kind === 'self') return participant;
  return { kind: 'minor', ...(await findOrSaveMinor(ctx, userId, participant.minorName)) };
}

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

export async function ownRosterMinor(
  ctx: ReadCtx,
  guardianUserId: Id<'users'>,
  minorId: Id<'minors'>,
): Promise<RosterMinor> {
  return { minorId, minorName: (await ownMinor(ctx, guardianUserId, minorId)).name };
}

function copiesAfter(
  ctx: ReadCtx,
  table: (typeof TABLES_WITH_PARTICIPANT)[number],
  minorId: Id<'minors'>,
  creationTime: number,
) {
  return ctx.db
    .query(table)
    .withIndex('by_participant_minorId', (q) =>
      q.eq('participant.minorId', minorId).gt('_creationTime', creationTime),
    );
}

function rosterEntriesAfter(ctx: ReadCtx, minorId: Id<'minors'>, creationTime: number) {
  return ctx.db
    .query('rosterEntries')
    .withIndex('by_minorId', (q) => q.eq('minorId', minorId).gt('_creationTime', creationTime));
}

async function hasCopies(ctx: ReadCtx, minorId: Id<'minors'>): Promise<boolean> {
  if ((await rosterEntriesAfter(ctx, minorId, 0).first()) !== null) return true;
  for (const table of TABLES_WITH_PARTICIPANT) {
    if ((await copiesAfter(ctx, table, minorId, 0).first()) !== null) return true;
  }
  return false;
}

async function forEachCopy<Row extends { _creationTime: number }>(
  copiesAfterTime: (creationTime: number) => { take: (count: number) => Promise<Row[]> },
  change: (row: Row) => Promise<void>,
): Promise<void> {
  for (let after = 0; ;) {
    const page = await copiesAfterTime(after).take(COPIES_PAGE);
    for (const row of page) await change(row);
    if (page.length < COPIES_PAGE) return;
    after = page[page.length - 1]._creationTime;
  }
}

async function setName(
  ctx: WriteCtx,
  { _id: minorId, name: currentName }: Doc<'minors'>,
  minorName: string,
): Promise<void> {
  await forEachCopy(
    (after) => rosterEntriesAfter(ctx, minorId, after),
    (entry) => ctx.db.patch('rosterEntries', entry._id, { minorName }),
  );
  if (minorName === currentName) return;
  await ctx.db.patch('minors', minorId, { name: minorName, nameKey: minorNameKey(minorName) });
  const participant = { kind: 'minor', minorId, minorName } as const;
  for (const table of TABLES_WITH_PARTICIPANT) {
    await forEachCopy(
      (after) => copiesAfter(ctx, table, minorId, after),
      (row) => ctx.db.patch(table, row._id, { participant }),
    );
  }
}

async function rename(
  ctx: WriteCtx,
  minor: Doc<'minors'>,
  enteredName: string,
): Promise<{ minorId: Id<'minors'>; name: string }> {
  const name = checkedName(enteredName);
  const same = await minorNamed(ctx, minor.guardianUserId, name);
  if (same && same._id !== minor._id) {
    if (same.removedAt === undefined) refuse('minorSaved', MINOR_MESSAGES.minorSaved(same.name));
    refuse('minorRemoved', MINOR_MESSAGES.minorRemoved(same.name));
  }
  await setName(ctx, minor, name);
  return { minorId: minor._id, name };
}

export async function renameSavedMinor(
  ctx: WriteCtx,
  guardianUserId: Id<'users'>,
  minorId: Id<'minors'>,
  enteredName: string,
): Promise<{ minorId: Id<'minors'>; name: string }> {
  return rename(ctx, await ownMinor(ctx, guardianUserId, minorId), enteredName);
}

export async function renameRosteredMinor(
  ctx: WriteCtx,
  { minorId }: Doc<'rosterEntries'>,
  enteredName: string,
): Promise<string> {
  const minor = minorId === undefined ? null : await ctx.db.get('minors', minorId);
  if (!minor) throw new Error('No saved minor has this id');
  return (await rename(ctx, minor, enteredName)).name;
}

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
