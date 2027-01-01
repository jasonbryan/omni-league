import type { TestConvex } from 'convex-test';
import { expect } from 'vitest';
import type { Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import {
  participantKey,
  type AskedParticipant,
  type ParticipantName,
} from './lib/individualRegistration';
import { participantNamed } from './lib/minors';
import { getCurrentUser } from './lib/users';
import { classParticipantKey } from './lib/trainingRegistration';
import type schema from './schema';

/** A minor as `register` and `join` take one: the caller's saved minor of that name, saved now if there is none. */
export async function asked(
  caller: Pick<TestConvex<typeof schema>, 'run'>,
  named: ParticipantName,
): Promise<AskedParticipant> {
  if (named.kind === 'self') return named;
  return caller.run(async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (!user) throw new Error('Only a signed-in caller has saved minors');
    const participant = await participantNamed(ctx, user._id, named);
    return participant.kind === 'self'
      ? participant
      : { kind: 'minor', minorId: participant.minorId };
  });
}

/** A named participant as it is stored and returned, whatever the saved minor's id. */
export const storedParticipant = (named: ParticipantName) =>
  named.kind === 'self'
    ? named
    : { kind: named.kind, minorId: expect.any(String) as string, minorName: named.minorName };

export const storedMinor = (minorName: string) => storedParticipant({ kind: 'minor', minorName });

/** `minor:` and the saved minor's id. */
export const MINOR_KEY = expect.stringMatching(/^minor:[^:]+$/) as string;

/** What a row stores for a named participant, for a test that inserts the row itself. */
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
