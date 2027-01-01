// Imports only `convex/values` and other `convex/lib` files that do the same, so the app can import it.
import { v, type Infer } from 'convex/values';
import { normalizeMinorName } from './minorName';
import { formatCalendarDate } from './seasonInput';

export const ADULT_AGE = 18;

export const MAX_MINORS_PER_SESSION = 20;

/** Who a registration is asked for: the account holder, or one of their saved minors. */
export const askedParticipantValidator = v.union(
  v.object({ kind: v.literal('self') }),
  v.object({ kind: v.literal('minor'), minorId: v.id('minors') }),
);

export type AskedParticipant = Infer<typeof askedParticipantValidator>;

/** As stored: `minorName` is a copy, which `renameSavedMinor` keeps the same as the saved minor's. */
export const participantValidator = v.union(
  v.object({ kind: v.literal('self') }),
  v.object({ kind: v.literal('minor'), minorId: v.id('minors'), minorName: v.string() }),
);

export type Participant = Infer<typeof participantValidator>;

/** Enough of a participant to write about them, a minor who is not saved yet included. */
export type ParticipantName = { kind: 'self' } | { kind: 'minor'; minorName: string };

export const SELF_PARTICIPANT = { kind: 'self' } as const;

export const SELF_KEY = 'self';

export const MINOR_KEY_PREFIX = 'minor:';

/** Every key that starts with `minor:` sorts below this one, since `;` is the character after `:`. */
export const MINOR_KEY_END = 'minor;';

export function participantKey(participant: AskedParticipant): string {
  return participant.kind === 'self' ? SELF_KEY : `${MINOR_KEY_PREFIX}${participant.minorId}`;
}

/** `undefined` is no maximum. */
export function adultMayRegister(maximumAge: number | undefined): boolean {
  return maximumAge === undefined || maximumAge >= ADULT_AGE;
}

/** A minor cannot truthfully confirm an age range that starts at 18. `undefined` is no minimum. */
export function minorMayRegister(minimumAge: number | undefined): boolean {
  return minimumAge === undefined || minimumAge < ADULT_AGE;
}

export function participantsOffered(ages: {
  minimumAge?: number | undefined;
  maximumAge?: number | undefined;
}): ('self' | 'minor')[] {
  return [
    ...(adultMayRegister(ages.maximumAge) ? (['self'] as const) : []),
    ...(minorMayRegister(ages.minimumAge) ? (['minor'] as const) : []),
  ];
}

function yearsOld(minimumAge: number | undefined, maximumAge: number | undefined): string {
  if (minimumAge === undefined && maximumAge !== undefined) return `${maximumAge} or younger`;
  if (minimumAge !== undefined && maximumAge === undefined) return `${minimumAge} or older`;
  if (minimumAge === maximumAge) return `${minimumAge} years old`;
  return `${minimumAge} to ${maximumAge} years old`;
}

export function ageConfirmationLabel(
  participant: ParticipantName,
  minimumAge: number | undefined,
  maximumAge: number | undefined,
  startDate: string,
): string {
  const years = `${yearsOld(minimumAge, maximumAge)} on ${formatCalendarDate(startDate)}`;
  if (participant.kind === 'self') return `I am ${years}`;
  const name = normalizeMinorName(participant.minorName);
  return `${name === '' ? 'This minor' : name} is ${years}.`;
}

export function ageNotConfirmedMessage(participant: ParticipantName): string {
  if (participant.kind === 'self') return 'Confirm your age to continue.';
  const name = normalizeMinorName(participant.minorName);
  return `Confirm ${name === '' ? 'this minor' : name}'s age to continue.`;
}
