import {
  MAX_MINORS_PER_SESSION,
  ageNotConfirmedMessage,
  participantKey,
  type AskedParticipant,
  type ParticipantName,
} from './individualRegistration';
import { addCalendarDays, registrationIsOpen } from './registration';
import { trainingClassDate } from './trainingPattern';

export type TrainingRegistrationCode =
  | 'trainingNotFound'
  | 'registrationClosed'
  | 'alreadyRegistered'
  | 'adultNotAllowed'
  | 'minorNotAllowed'
  | 'minorLimit'
  | 'ageNotConfirmed'
  | 'classFull'
  | 'classNotFound'
  | 'singleClassNotAllowed'
  | 'classPaymentOpen';

export const TRAINING_NOT_FOUND_CODE = 'trainingNotFound';

export interface TrainingRegistrationRefusal {
  code: TrainingRegistrationCode;
  message: string;
  field?: 'ageConfirmed' | 'minorName';
  unconfirmed?: true;
}

export const TRAINING_REGISTRATION_MESSAGES = {
  trainingNotFound: 'This training program is not open for registration.',
  registrationClosed: 'Registration for this training program is closed.',
  alreadyRegistered: (participant: ParticipantName) =>
    participant.kind === 'self'
      ? 'You are already registered for this training program.'
      : `${participant.minorName} is already registered for this training program.`,
  adultNotAllowed: (maximumAge: number) =>
    `This training program is for ages up to ${maximumAge}, so an adult cannot register themself.`,
  minorNotAllowed: (minimumAge: number) =>
    `This training program is for ages ${minimumAge} and over, so a minor cannot be registered for it.`,
  minorLimit: `You've registered ${MAX_MINORS_PER_SESSION} minors for this training program, which is the most one guardian can register.`,
  ageNotConfirmed: ageNotConfirmedMessage,
  classFull: (date: string) => `${trainingClassDate(date)} is full.`,
  classNotFound: 'This class is not open for registration.',
  singleClassNotAllowed: 'This training program does not take registrations for a single class.',
  classPaymentOpen:
    "Your payment for a class isn't finished. Finish it on Home, or try again in about an hour. A bank payment can take a few days.",
  classPaymentUnconfirmed:
    "Your payment for a class can't be confirmed. Ask the organizer if they received it.",
  classRegistrationClosed: (date: string) =>
    `Registration for ${trainingClassDate(date)} is closed.`,
  alreadyRegisteredForClass: (participant: ParticipantName, date: string) =>
    participant.kind === 'self'
      ? `You are already registered for ${trainingClassDate(date)}.`
      : `${participant.minorName} is already registered for ${trainingClassDate(date)}.`,
} as const;

export const CLASS_KEY_PREFIX = 'class:';

export const CLASS_KEY_END = 'class;';

export function classParticipantKey(classId: string, participant: AskedParticipant): string {
  return `${CLASS_KEY_PREFIX}${classId}:${participantKey(participant)}`;
}

export function singleClassIsOpen(classDate: string, nowMs: number): boolean {
  return registrationIsOpen(
    { registrationDeadline: classDate, startDate: addCalendarDays(classDate, 1) },
    nowMs,
  );
}

export function trainingHasAgeRange(ages: {
  minimumAge?: number | undefined;
  maximumAge?: number | undefined;
}): boolean {
  return ages.minimumAge !== undefined || ages.maximumAge !== undefined;
}
