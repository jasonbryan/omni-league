// Imports nothing, so the app can import it.

/** What a role over the whole organization can allow. */
export const ORGANIZATION_ACTIONS = [
  'manageOrganization',
  'manageStaff',
  'manageOwnersAndAdmins',
  'viewPayments',
  'connectStripe',
  'payPlatformBill',
] as const;
export type OrganizationAction = (typeof ORGANIZATION_ACTIONS)[number];

/** What a role in one league, tournament, camp, or training program can allow. */
export const PROGRAM_ACTIONS = [
  'view',
  'viewPaymentState',
  'viewGuardianContact',
  'manage',
] as const;
export type ProgramAction = (typeof PROGRAM_ACTIONS)[number];

/** What `programRole` answers. A manager and a coach have the role in that program alone. */
export type ProgramRole = 'owner' | 'admin' | 'manager' | 'coach';

type Table<Action> = ReadonlyMap<string, readonly Action[]>;

/** By the stored role. A role with no row here reaches only what is assigned to it. */
const ORGANIZATION_ROLES: Table<OrganizationAction> = new Map<
  string,
  readonly OrganizationAction[]
>([
  ['owner', ORGANIZATION_ACTIONS],
  ['admin', ['manageOrganization', 'manageStaff', 'viewPayments']],
]);

const PROGRAM_ROLES: Table<ProgramAction> = new Map<string, readonly ProgramAction[]>([
  ['owner', PROGRAM_ACTIONS],
  ['admin', PROGRAM_ACTIONS],
  ['manager', PROGRAM_ACTIONS],
  ['coach', ['view']],
]);

type MaybeRole = string | null | undefined;

const allows = <Action>(table: Table<Action>, role: MaybeRole, action: Action): boolean =>
  (table.get(role ?? '') ?? []).includes(action);

export const mayInOrganization = (role: MaybeRole, action: OrganizationAction): boolean =>
  allows(ORGANIZATION_ROLES, role, action);

export const mayInProgram = (role: MaybeRole, action: ProgramAction): boolean =>
  allows(PROGRAM_ROLES, role, action);

/** Whether the role is over the whole organization, so it carries no leagues or programs. */
export const isOrganizationWide = (role: MaybeRole): role is 'owner' | 'admin' =>
  ORGANIZATION_ROLES.has(role ?? '');

/** The role in one program that a stored role comes to. Managing a program wins over coaching it, and an assigned person who does neither has no role there. */
export function programRole(
  role: string,
  isAssigned: boolean,
  isCoach = false,
): ProgramRole | null {
  if (isOrganizationWide(role)) return role;
  if (role !== 'assigned') return null;
  if (isAssigned) return 'manager';
  return isCoach ? 'coach' : null;
}

/** What someone needs to give, change, or take back these roles. */
export const staffActionFor = (...roles: string[]): OrganizationAction =>
  roles.some(isOrganizationWide) ? 'manageOwnersAndAdmins' : 'manageStaff';
