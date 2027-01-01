import { checkInviteEmail, INVITE_MESSAGES } from './inviteInput';

export const TEAM_INVITE_LIST_LIMIT = 200;

export type TeamInviteCode = 'emailEmpty' | 'emailInvalid' | 'alreadyOnTeam' | 'alreadyInvited';

export interface TeamInviteInputError {
  field: 'email';
  code: TeamInviteCode;
  message: string;
}

export const TEAM_INVITE_MESSAGES = {
  alreadyOnTeam: (email: string) => `${email} is already on the team.`,
  alreadyInvited: INVITE_MESSAGES.alreadyInvited,
} as const;

export function checkTeamInviteEmail(
  email: string,
): { ok: true; email: string } | { ok: false; error: TeamInviteInputError } {
  const checked = checkInviteEmail(email);
  if (checked.ok) return checked;
  const { code, message } = checked.error;
  return {
    ok: false,
    error: { field: 'email', code: code === 'emailEmpty' ? 'emailEmpty' : 'emailInvalid', message },
  };
}

export function teamInviteLink(origin: string, token: string): string {
  return `${origin}/teams/join#${token}`;
}

export type TeamInviteAcceptCode =
  | 'invalid'
  | 'emailMismatch'
  | 'alreadyOnTeam'
  | 'alreadyOnAnotherTeam'
  | 'waitingFreeAgent'
  | 'onWaitlist'
  | 'teamFull'
  | 'nothingChosen'
  | 'minorNameEmpty'
  | 'minorNameTooLong'
  | 'minorNameInvisible'
  | 'minorInSeason'
  | 'minorLimit';
