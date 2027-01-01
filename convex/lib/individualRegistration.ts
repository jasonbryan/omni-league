import { v, type Infer } from 'convex/values';
import { minorNameKey, normalizeMinorName, type MinorNameError } from './minorName';
import { formatCalendarDate } from './seasonInput';

export const ADULT_AGE = 18;

export const MAX_MINORS_PER_SESSION = 20;

export const participantValidator = v.union(
  v.object({ kind: v.literal('self') }),
  v.object({ kind: v.literal('minor'), minorName: v.string() }),
);

export type Participant = Infer<typeof participantValidator>;

export const SELF_PARTICIPANT = { kind: 'self' } as const;

export const SELF_KEY = 'self';

export const MINOR_KEY_PREFIX = 'minor:';

export const MINOR_KEY_END = 'minor;';

export function participantKey(participant: Participant): string {
  return participant.kind === 'self'
    ? SELF_KEY
    : `${MINOR_KEY_PREFIX}${minorNameKey(participant.minorName)}`;
}

export function adultMayRegister(maximumAge: number | undefined): boolean {
  return maximumAge === undefined || maximumAge >= ADULT_AGE;
}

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
  participant: Participant,
  minimumAge: number | undefined,
  maximumAge: number | undefined,
  startDate: string,
): string {
  const years = `${yearsOld(minimumAge, maximumAge)} on ${formatCalendarDate(startDate)}`;
  if (participant.kind === 'self') return `I am ${years}`;
  const name = normalizeMinorName(participant.minorName);
  return `${name === '' ? 'My child' : name} is ${years}.`;
}

export function ageNotConfirmedMessage(participant: Participant): string {
  if (participant.kind === 'self') return 'Confirm your age to continue.';
  const name = normalizeMinorName(participant.minorName);
  return `Confirm ${name === '' ? 'your child' : name}'s age to continue.`;
}

export function childNameError(error: MinorNameError): MinorNameError {
  return error.code === 'minorNameEmpty'
    ? { ...error, message: "Enter your child's name." }
    : error;
}
