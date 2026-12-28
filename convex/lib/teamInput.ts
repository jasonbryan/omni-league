// Imports nothing, so the app can import it.

export const MAX_TEAM_NAME_LENGTH = 60;

export type TeamNameCode = 'nameEmpty' | 'nameTooLong' | 'nameTaken';

export interface TeamNameError {
  field: 'name';
  code: TeamNameCode;
  message: string;
}

export interface RegistrationClosedError {
  code: 'registrationClosed';
  message: string;
}

export interface BracketCreatedRefusal {
  code: 'bracketCreated';
  message: string;
}

export interface SeasonFullRefusal {
  code: 'seasonFull';
  message: string;
}

export interface TournamentFullRefusal {
  code: 'tournamentFull';
  message: string;
}

export interface TeamFullRefusal {
  code: 'teamFull';
  message: string;
}

export type RosterRefusalCode = 'alreadyOnTeam' | 'alreadyOnAnotherTeam';

export interface RosterRefusal {
  code: RosterRefusalCode;
  teamName: string;
  message: string;
}

export interface WaitingFreeAgentRefusal {
  code: 'waitingFreeAgent';
  message: string;
}

export interface AlreadyFreeAgentRefusal {
  code: 'alreadyFreeAgent';
  message: string;
}

export interface AlreadyPlacedRefusal {
  code: 'alreadyPlaced';
  message: string;
}

/** Names no one, because the page that places them does. */
export interface FreeAgentUnpaidRefusal {
  code: 'freeAgentUnpaid';
  message: string;
}

export interface OnWaitlistRefusal {
  code: 'onWaitlist';
  teamName: string;
  position: number;
  message: string;
}

export interface NoRoomRefusal {
  code: 'noRoom';
  message: string;
}

export interface AlreadyPromotedRefusal {
  code: 'alreadyPromoted';
  message: string;
}

export interface CaptainRequiredRefusal {
  code: 'captainRequired';
  message: string;
}

export interface NotRosteredRefusal {
  code: 'notRostered';
  message: string;
}

export const SEASON_NOT_FOUND_CODE = 'seasonNotFound';
export const TOURNAMENT_NOT_FOUND_CODE = 'tournamentNotFound';

export const TEAM_MESSAGES = {
  nameEmpty: 'Enter a team name.',
  nameTooLong: (length: number) =>
    `Use ${MAX_TEAM_NAME_LENGTH} characters or fewer. This name has ${length}.`,
  nameTaken: (registered: string) =>
    `${registered} is already registered in this season. Choose another name.`,
  registrationClosed: 'Registration for this season is closed.',
  seasonFull: 'This season is full.',
  tournamentFull: 'This tournament is full.',
  tournamentRegistrationClosed: 'Registration for this tournament is closed.',
  tournamentBracketCreated: 'The bracket is created, so this tournament takes no more teams.',
  promoteBracketCreated: 'The bracket is created, so waiting teams cannot be promoted.',
  tournamentNameTaken: (registered: string) =>
    `${registered} is already registered in this tournament. Choose another name.`,
  alreadyOnAnotherTournamentTeam: (teamName: string) =>
    `Already on ${teamName} in this tournament.`,
  teamFull: 'The team is full.',
  alreadyOnTeam: 'Already on the team.',
  alreadyOnAnotherTeam: (teamName: string) => `Already on ${teamName} in this season.`,
  waitingFreeAgent:
    "You're registered as a free agent in this season. An organizer places free agents on teams.",
  alreadyFreeAgent: 'Already registered as a free agent in this season.',
  alreadyPlaced: 'Already placed on a team.',
  freeAgentUnpaid: "Hasn't paid the player price yet.",
  onWaitlist: (teamName: string) => `You're on the waitlist with ${teamName} in this season.`,
  onTournamentWaitlist: (teamName: string) =>
    `You're on the waitlist with ${teamName} in this tournament.`,
  noRoom: 'The season is full. Raise the maximum teams first.',
  noRoomInTournament: 'The tournament is full. Raise the maximum teams first.',
  alreadyPromoted: 'It has already been promoted.',
  captainRequired: 'A team needs its captain.',
  notRostered: 'No longer on the team.',
} as const;

export function normalizeTeamName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Names are unique in a season or a tournament by this key. */
export function teamSortName(name: string): string {
  return normalizeTeamName(name).toLowerCase();
}

export function checkTeamName(
  name: string,
): { ok: true; name: string } | { ok: false; error: TeamNameError } {
  const normalized = normalizeTeamName(name);
  if (normalized === '') {
    return {
      ok: false,
      error: { field: 'name', code: 'nameEmpty', message: TEAM_MESSAGES.nameEmpty },
    };
  }
  if (normalized.length > MAX_TEAM_NAME_LENGTH) {
    return {
      ok: false,
      error: {
        field: 'name',
        code: 'nameTooLong',
        message: TEAM_MESSAGES.nameTooLong(normalized.length),
      },
    };
  }
  return { ok: true, name: normalized };
}
