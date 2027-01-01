import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import { participantKey, type Participant } from './individualRegistration';
import {
  insertTrainingClassRegistration,
  insertTrainingSeriesRegistration,
} from './trainingRegistrationWrites';
import { classParticipantKey } from './trainingRegistration';
import { waitingClassEntriesOfUser } from './trainingWaitlistReads';

export async function insertTrainingWaitlistEntry(
  ctx: MutationCtx,
  training: Doc<'trainings'>,
  entry: {
    userId: Id<'users'>;
    participant: Participant;
    ageConfirmedAt?: number;
    classId?: Id<'trainingClasses'>;
  },
): Promise<Id<'trainingWaitlistEntries'>> {
  const { ageConfirmedAt, classId, ...fixed } = entry;
  return ctx.db.insert('trainingWaitlistEntries', {
    ...fixed,
    ...(ageConfirmedAt !== undefined && { ageConfirmedAt }),
    ...(classId !== undefined && { classId }),
    trainingId: training._id,
    organizationId: training.organizationId,
    participantKey:
      classId === undefined
        ? participantKey(entry.participant)
        : classParticipantKey(classId, entry.participant),
    status: 'waiting',
    requestedAt: Date.now(),
  });
}

export async function promoteTrainingWaitlistEntry(
  ctx: MutationCtx,
  entry: Doc<'trainingWaitlistEntries'>,
  training: Doc<'trainings'>,
  classes: readonly Doc<'trainingClasses'>[],
  replaced: readonly Doc<'trainingRegistrations'>[],
): Promise<Id<'trainingRegistrations'>> {
  const registrationId = await insertTrainingSeriesRegistration(
    ctx,
    training,
    classes,
    {
      userId: entry.userId,
      participant: entry.participant,
      ...(entry.ageConfirmedAt !== undefined && { ageConfirmedAt: entry.ageConfirmedAt }),
    },
    replaced,
  );
  await ctx.db.patch('trainingWaitlistEntries', entry._id, {
    status: 'promoted',
    promotedAt: Date.now(),
    registrationId,
  });
  return registrationId;
}

export async function deleteWaitingClassEntriesOf(
  ctx: MutationCtx,
  trainingId: Id<'trainings'>,
  userId: Id<'users'>,
  participant: Participant,
): Promise<void> {
  const key = participantKey(participant);
  for (const entry of await waitingClassEntriesOfUser(ctx, trainingId, userId)) {
    if (participantKey(entry.participant) === key)
      await ctx.db.delete('trainingWaitlistEntries', entry._id);
  }
}

export async function promoteTrainingClassEntry(
  ctx: MutationCtx,
  entry: Doc<'trainingWaitlistEntries'>,
  training: Doc<'trainings'>,
  trainingClass: Doc<'trainingClasses'>,
): Promise<Id<'trainingRegistrations'>> {
  const registrationId = await insertTrainingClassRegistration(ctx, training, trainingClass, {
    userId: entry.userId,
    participant: entry.participant,
    ...(entry.ageConfirmedAt !== undefined && { ageConfirmedAt: entry.ageConfirmedAt }),
  });
  await ctx.db.patch('trainingWaitlistEntries', entry._id, {
    status: 'promoted',
    promotedAt: Date.now(),
    registrationId,
  });
  return registrationId;
}

const USER_ENTRIES_BATCH = 100;

export async function deleteUserTrainingWaitlistEntries(
  ctx: Pick<MutationCtx, 'db'>,
  userId: Id<'users'>,
): Promise<void> {
  for (;;) {
    const batch = await ctx.db
      .query('trainingWaitlistEntries')
      .withIndex('by_userId', (q) => q.eq('userId', userId))
      .take(USER_ENTRIES_BATCH);
    for (const entry of batch) await ctx.db.delete('trainingWaitlistEntries', entry._id);
    if (batch.length < USER_ENTRIES_BATCH) return;
  }
}
