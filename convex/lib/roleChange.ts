// Imports nothing, so the app can import it.
export type RoleChangeRefusal = 'ownRole' | 'roleChanged' | 'assignmentsChanged' | 'assignmentGone';

export interface RoleChangeError {
  code: RoleChangeRefusal;
}

/** Why a change to someone on the staff was refused. The page adds what to do next. */
export const ROLE_CHANGE_MESSAGES = {
  ownRole: () => "You can't change your own role.",
  roleChanged: (name: string) => `${name}'s role was changed by someone else.`,
  assignmentsChanged: (name: string) => `What ${name} runs was changed by someone else.`,
  assignmentGone: () => 'One of the leagues or programs no longer exists.',
} as const satisfies Record<RoleChangeRefusal, (name: string) => string>;
