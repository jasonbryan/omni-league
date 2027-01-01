import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { CAMP_REGISTRATION_MESSAGES, type CampRegistrationRefusal } from './campRegistration';
import { minorRegistrationsOf, minorWaitlistEntriesOf } from './campRegistrationReads';
import { CAMP_WAITLIST_MESSAGES, type CampWaitlistCode } from './campWaitlist';
import {
  MAX_MINORS_PER_SESSION,
  adultMayRegister,
  minorMayRegister,
  participantKey,
  type AskedParticipant,
  type Participant,
} from './individualRegistration';
import { ownMinor } from './minors';
import { registrationIsOpen } from './registration';

export function refuseRegistration(
  refusal: Omit<CampRegistrationRefusal, 'code'> & {
    code: CampRegistrationRefusal['code'] | CampWaitlistCode;
  },
): never {
  // Spread: `ConvexError` data must be a plain object value, which an interface is not.
  throw new ConvexError({ ...refusal });
}

/** Another guardian's minor and a removed one are refused like an unknown one. */
export async function checkedParticipant(
  ctx: Pick<QueryCtx, 'db'>,
  userId: Id<'users'>,
  asked: AskedParticipant,
): Promise<Participant> {
  if (asked.kind === 'self') return asked;
  const { _id, name } = await ownMinor(ctx, userId, asked.minorId);
  return { kind: 'minor', minorId: _id, minorName: name };
}

/** Whether the session has a place is the caller's to check. */
export async function checkedRegistrant(
  ctx: Pick<QueryCtx, 'db'>,
  {
    userId,
    session,
    camp,
    asked,
    ageConfirmed,
  }: {
    userId: Id<'users'>;
    session: Doc<'campSessions'>;
    camp: Doc<'camps'>;
    asked: AskedParticipant;
    ageConfirmed: boolean;
  },
): Promise<Participant> {
  if (!registrationIsOpen(session, Date.now())) {
    refuseRegistration({
      code: 'registrationClosed',
      message: CAMP_REGISTRATION_MESSAGES.registrationClosed,
    });
  }
  const participant = await checkedParticipant(ctx, userId, asked);
  const key = participantKey(participant);
  const existing = await ctx.db
    .query('campRegistrations')
    .withIndex('by_sessionId_and_userId_and_participantKey', (q) =>
      q.eq('sessionId', session._id).eq('userId', userId).eq('participantKey', key),
    )
    .first();
  const minorField = participant.kind === 'minor' && { field: 'minorName' as const };
  if (existing) {
    refuseRegistration({
      code: 'alreadyRegistered',
      ...minorField,
      message: CAMP_REGISTRATION_MESSAGES.alreadyRegistered(existing.participant),
    });
  }
  const waiting = await ctx.db
    .query('campWaitlistEntries')
    .withIndex('by_sessionId_and_userId_and_participantKey', (q) =>
      q.eq('sessionId', session._id).eq('userId', userId).eq('participantKey', key),
    )
    .order('desc')
    .first();
  if (waiting?.status === 'waiting') {
    refuseRegistration({
      code: 'alreadyWaiting',
      ...minorField,
      message: CAMP_WAITLIST_MESSAGES.alreadyWaiting(waiting.participant),
    });
  }
  if (participant.kind === 'self' && !adultMayRegister(camp.maximumAge)) {
    refuseRegistration({
      code: 'adultNotAllowed',
      message: CAMP_REGISTRATION_MESSAGES.adultNotAllowed(camp.maximumAge),
    });
  }
  if (participant.kind === 'minor' && !minorMayRegister(camp.minimumAge)) {
    refuseRegistration({
      code: 'minorNotAllowed',
      message: CAMP_REGISTRATION_MESSAGES.minorNotAllowed(camp.minimumAge),
    });
  }
  if (!ageConfirmed) {
    refuseRegistration({
      code: 'ageNotConfirmed',
      field: 'ageConfirmed',
      message: CAMP_REGISTRATION_MESSAGES.ageNotConfirmed(participant),
    });
  }
  if (participant.kind === 'minor') {
    const held =
      (await minorRegistrationsOf(ctx, session._id, userId)).length +
      (await minorWaitlistEntriesOf(ctx, session._id, userId)).length;
    if (held >= MAX_MINORS_PER_SESSION) {
      refuseRegistration({
        code: 'minorLimit',
        field: 'minorName',
        message: CAMP_REGISTRATION_MESSAGES.minorLimit,
      });
    }
  }
  return participant;
}
