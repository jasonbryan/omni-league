import type { TestConvex } from 'convex-test';
import { expect } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import {
  participantKey,
  type AskedParticipant,
  type ParticipantName,
} from './lib/individualRegistration';
import { findOrSaveMinor, participantNamed } from './lib/minors';
import { addMinorEntry, type NewMinorEntry } from './lib/rosterWrites';
import { getCurrentUser } from './lib/users';
import { classParticipantKey } from './lib/trainingRegistration';
import type schema from './schema';

type Caller = Pick<TestConvex<typeof schema>, 'run' | 'mutation'>;

export const savedMinorId = (
  caller: Pick<Caller, 'run'>,
  minorName: string,
): Promise<Id<'minors'>> =>
  caller.run(async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) throw new Error('Only a signed-in caller has saved minors');
    return (await findOrSaveMinor(ctx, user._id, minorName)).minorId;
  });

export async function asked(
  caller: Pick<Caller, 'run'>,
  named: ParticipantName,
): Promise<AskedParticipant> {
  if (named.kind === 'self') return named;
  return { kind: 'minor', minorId: await savedMinorId(caller, named.minorName) };
}

export const addSavedMinor = async (caller: Caller, teamId: Id<'teams'>, minorName: string) =>
  caller.mutation(api.rosterEntries.addMinor, {
    teamId,
    minorId: await savedMinorId(caller, minorName),
  });

export const acceptInvite = async (
  caller: Caller,
  token: string,
  { joinSelf, minorName }: { joinSelf?: boolean; minorName?: string } = {},
) =>
  caller.mutation(api.teamInvites.accept, {
    token,
    ...(joinSelf !== undefined && { joinSelf }),
    ...(minorName !== undefined && { minorId: await savedMinorId(caller, minorName) }),
  });

export const addMinorNamed = async (
  ctx: MutationCtx,
  team: Doc<'teams'>,
  { minorName, ...entry }: Omit<NewMinorEntry, 'minorId'>,
): Promise<Id<'rosterEntries'>> =>
  addMinorEntry(ctx, team, {
    ...entry,
    ...(await findOrSaveMinor(ctx, entry.guardianUserId, minorName)),
  });

export const storedParticipant = (named: ParticipantName) =>
  named.kind === 'self'
    ? named
    : { kind: named.kind, minorId: expect.any(String) as string, minorName: named.minorName };

export const storedMinor = (minorName: string) => storedParticipant({ kind: 'minor', minorName });

export const MINOR_KEY = expect.stringMatching(/^minor:[^:]+$/) as string;

export async function participantFields(
  ctx: Pick<MutationCtx, 'db'>,
  userId: Id<'users'>,
  named: ParticipantName,
  classId?: Id<'trainingClasses'>,
) {
  const participant = await participantNamed(ctx, userId, named);
  return {
    participant,
    participantKey:
      classId === undefined
        ? participantKey(participant)
        : classParticipantKey(classId, participant),
  };
}
