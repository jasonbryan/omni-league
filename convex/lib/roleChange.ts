// Imports nothing, so the app can import it.
export type RoleChangeRefusal = 'ownRole' | 'roleChanged' | 'assignmentGone';

export interface RoleChangeError {
  code: RoleChangeRefusal;
}

export const ROLE_CHANGE_MESSAGES = {
  ownRole: () => "You can't change your own role. Ask another org admin to change it.",
  roleChanged: (name: string) =>
    `${name}'s role was changed by someone else. Check the list and try again.`,
  assignmentGone: (name: string) =>
    `${name} stays an org admin. A league or program they ran no longer exists.`,
} as const satisfies Record<RoleChangeRefusal, (name: string) => string>;

// `assignmentGone` above is for an Undo, which puts back what the member ran; on a Save the caller has just chosen it.
export const chosenAssignmentGone = (name: string): string =>
  `${name} is still an org admin. A league or program you chose no longer exists. Choose again and save.`;
