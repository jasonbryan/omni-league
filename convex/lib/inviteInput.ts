// Imports nothing, so the app can import it.
export const INVITE_LIFETIME_MS = 14 * 24 * 60 * 60 * 1000;

// Enforced by `invites.restore`, not the page.
export const INVITE_RESTORE_WINDOW_MINUTES = 10;
export const INVITE_RESTORE_WINDOW_MS = INVITE_RESTORE_WINDOW_MINUTES * 60 * 1000;

/** The longest address, as RFC 5321 allows. */
export const MAX_INVITE_EMAIL_LENGTH = 254;

export type InviteInputCode =
  'emailEmpty' | 'emailInvalid' | 'leaguesEmpty' | 'alreadyMember' | 'alreadyInvited';

export type InviteField = 'email' | 'leagues';

export interface InviteInputError {
  field: InviteField;
  code: InviteInputCode;
  message: string;
}

export type InviteRestoreCode =
  'alreadyMember' | 'alreadyInvited' | 'windowPassed' | 'expired' | 'leaguesGone';

export interface InviteRestoreError {
  code: 'windowPassed' | 'expired' | 'leaguesGone' | 'notRevoked';
  message: string;
}

export interface InviteRevokeError {
  code: 'notPending';
  message: string;
}

export const INVITE_MESSAGES = {
  emailEmpty: 'Enter their email address.',
  emailInvalid: 'Enter an email address like name@example.com.',
  leaguesEmpty: 'Choose at least one league or season.',
  alreadyMember: (email: string) => `${email} is already on your staff.`,
  alreadyInvited: (email: string) =>
    `${email} already has a pending invite. To send a new link, revoke that invite first.`,
  revokeNotPending:
    'This invite is no longer pending, so there is nothing to revoke. It was accepted or revoked already.',
  restoreNotRevoked:
    'This invite is no longer revoked, so there is nothing to undo. It was restored or accepted already.',
  restoreWindowPassed: `You can undo a revoke for ${INVITE_RESTORE_WINDOW_MINUTES} minutes. That time has passed. Invite this address again.`,
  restoreExpired:
    'This invite had expired, so its link cannot work again. Invite this address again.',
  restoreAlreadyInvited: (email: string) =>
    `${email} already has a newer pending invite, so the old link stays revoked.`,
  restoreLeaguesGone:
    'A league, season, or program on this invite no longer exists. Invite this address again with the leagues, seasons, and programs you want.',
} as const;

// Better Auth stores addresses trimmed and in lower case.
export function normaliseInviteEmail(email: string): string {
  return email.trim().toLowerCase();
}

const SHAPE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export function checkInviteEmail(
  email: string,
): { ok: true; email: string } | { ok: false; error: InviteInputError } {
  const normalised = normaliseInviteEmail(email);
  if (normalised === '') {
    return {
      ok: false,
      error: { field: 'email', code: 'emailEmpty', message: INVITE_MESSAGES.emailEmpty },
    };
  }
  if (normalised.length > MAX_INVITE_EMAIL_LENGTH || !SHAPE.test(normalised)) {
    return {
      ok: false,
      error: { field: 'email', code: 'emailInvalid', message: INVITE_MESSAGES.emailInvalid },
    };
  }
  return { ok: true, email: normalised };
}

export interface ProgramOffers {
  tournaments: boolean;
  camps: boolean;
  trainings: boolean;
}

export const NOTHING_OFFERED: ProgramOffers = {
  tournaments: false,
  camps: false,
  trainings: false,
};

const OR = new Intl.ListFormat('en-US', { type: 'disjunction' });

function emptyMessage({ tournaments, camps, trainings }: ProgramOffers): string {
  const offered = [
    tournaments ? 'tournament' : null,
    camps ? 'camp' : null,
    trainings ? 'training program' : null,
  ].filter((kind) => kind !== null);
  if (offered.length === 0) return INVITE_MESSAGES.leaguesEmpty;
  return `Choose at least one ${OR.format(['league', 'season', ...offered])}.`;
}

export function checkInviteAssignments(
  chosenCount: number,
  offers: ProgramOffers,
): InviteInputError | null {
  if (chosenCount > 0) return null;
  return { field: 'leagues', code: 'leaguesEmpty', message: emptyMessage(offers) };
}
