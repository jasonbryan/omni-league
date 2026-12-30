// Imports only `convex/values` and other `convex/lib` files that do the same, so the app can import it.
import {
  HIDDEN_CHARACTER_MESSAGE,
  hasControlOrBidiCharacter,
  hasVisibleCharacter,
} from './nameCharacters';

export const MAX_COACH_NAME_LENGTH = 100;
export const MAX_PROGRAM_COACHES = 10;

export type CoachInputCode =
  'coachEmpty' | 'coachTooLong' | 'coachInvisible' | 'coachRepeated' | 'coachLimit';

export interface CoachInputError {
  field: 'name';
  code: CoachInputCode;
  message: string;
}

export interface CoachEmailError {
  field: 'email';
  code: 'emailInvalid' | 'alreadyCoaches' | 'alreadyInvited' | 'inviteExpired';
  message: string;
}

export const COACH_MESSAGES = {
  coachEmpty: 'Enter the coach’s name.',
  coachTooLong: (length: number) =>
    `Use ${MAX_COACH_NAME_LENGTH} characters or fewer. This name has ${length}.`,
  coachInvisible: HIDDEN_CHARACTER_MESSAGE,
  coachRepeated: (name: string) => `${name} is already on the list. Enter another name.`,
  coachLimit: `There are already ${MAX_PROGRAM_COACHES} coaches, the most allowed. Remove one first.`,
} as const;

export const ONLY_AN_OWNER_REVOKES = 'Only an owner can revoke an owner’s or admin’s invite.';

export const COACH_EMAIL_MESSAGES = {
  alreadyCoaches: (email: string) => `${email} is already a coach here. Enter another address.`,
  alreadyInvited: (email: string) =>
    `${email} is already invited to coach here. Enter another address.`,
  inviteExpired: (email: string) =>
    `${email} has an invite that expired. It has to be revoked on the Staff page first. ${ONLY_AN_OWNER_REVOKES}`,
} as const;

/** What `ConvexError` answers for a coach that someone else has removed, or given access or an invite, since the page read the list. */
export const COACH_GONE = {
  code: 'coachGone',
  message: 'This coach is no longer on the list.',
};
export const COACH_HAS_ACCESS = {
  code: 'coachHasAccess',
  message: 'This coach already has access.',
};
export const COACH_INVITED = {
  code: 'coachInvited',
  message: `This coach is already invited. If the link is lost, revoke the invite on the Staff page, then give access again. ${ONLY_AN_OWNER_REVOKES}`,
};

export const LAST_COACH_MESSAGE = 'A training program needs at least one coach. Add another first.';

/** A league or tournament has teams with captains, and no coaches of its own. */
export function takesCoaches(programType: string): boolean {
  return programType === 'camp' || programType === 'training';
}

export function minimumCoaches(programType: string): number {
  return programType === 'training' ? 1 : 0;
}

function nameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** The checks of the name alone, for a program that has no coach yet. */
export function checkCoachText(name: string) {
  const trimmed = name.trim();
  if (!hasVisibleCharacter(trimmed)) {
    return { code: 'coachEmpty', message: COACH_MESSAGES.coachEmpty } as const;
  }
  if (trimmed.length > MAX_COACH_NAME_LENGTH) {
    return {
      code: 'coachTooLong',
      message: COACH_MESSAGES.coachTooLong(trimmed.length),
    } as const;
  }
  if (hasControlOrBidiCharacter(trimmed)) {
    return { code: 'coachInvisible', message: COACH_MESSAGES.coachInvisible } as const;
  }
  return null;
}

/** `others` are the names of the program's other coaches. */
export function checkCoachName(name: string, others: readonly string[]): CoachInputError | null {
  const field = 'name';
  const text = checkCoachText(name);
  if (text) return { field, ...text };
  if (others.some((other) => nameKey(other) === nameKey(name))) {
    return { field, code: 'coachRepeated', message: COACH_MESSAGES.coachRepeated(name.trim()) };
  }
  return null;
}

export function checkNewCoach(name: string, current: readonly string[]): CoachInputError | null {
  const refusal = checkCoachName(name, current);
  if (refusal) return refusal;
  return current.length >= MAX_PROGRAM_COACHES
    ? { field: 'name', code: 'coachLimit', message: COACH_MESSAGES.coachLimit }
    : null;
}

export function coachesLabel(names: readonly string[]): 'Coach' | 'Coaches' {
  return names.length === 1 ? 'Coach' : 'Coaches';
}

export function coachNamesText(names: readonly string[]): string {
  return new Intl.ListFormat('en-US', { type: 'conjunction' }).format(names);
}

/** "Coach Dana Ruiz", "Coaches Dana Ruiz and Marcus Webb", or nothing without a coach. */
export function coachesText(names: readonly string[]): string {
  return names.length === 0 ? '' : `${coachesLabel(names)} ${coachNamesText(names)}`;
}
