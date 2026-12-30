// Imports nothing, so the app can import it.
export type RoleChangeRefusal = 'ownRole' | 'roleChanged' | 'assignmentsChanged' | 'assignmentGone';

export interface RoleChangeError {
  code: RoleChangeRefusal;
}

export const ROLE_CHANGE_MESSAGES = {
  ownRole: () => "You can't change your own role. Ask an owner to change it.",
  roleChanged: (name: string) =>
    `${name}'s role was changed by someone else. Check the list and try again.`,
  assignmentsChanged: (name: string) =>
    `${name}'s leagues, seasons, and programs were changed by someone else. Check the list and try again.`,
  assignmentGone: (name: string, currentRole: string) =>
    `${name} stays ${currentRole}. A league, season, or program they ran no longer exists.`,
} as const satisfies Record<RoleChangeRefusal, (name: string, currentRole: string) => string>;

export const chosenAssignmentGone = (name: string, currentRole: string): string =>
  `${name} is still ${currentRole}. A league, season, or program you chose no longer exists. Choose again and save.`;

export const ASSIGNMENT_CHANGE_MESSAGES = {
  chosenGone: (name: string) =>
    `${name}'s leagues, seasons, and programs are unchanged. A league, season, or program you chose no longer exists. Choose again and save.`,
  ranGone: (name: string, names: string) =>
    `${name} still runs ${names}. A league, season, or program they ran before no longer exists.`,
  offline: (name: string) =>
    `${name}'s leagues, seasons, and programs are unchanged. Try again when you're connected.`,
  undoOffline: (name: string, names: string) =>
    `${name} still runs ${names}. Try again when you're connected.`,
  failed: (name: string) =>
    `${name}'s leagues, seasons, and programs are unchanged. Reload the page and try again.`,
} as const;
