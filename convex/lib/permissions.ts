export const ORGANIZATION_ACTIONS = [
  'manageOrganization',
  'manageStaff',
  'manageOwnersAndAdmins',
  'viewPayments',
  'connectStripe',
  'payPlatformBill',
] as const;
export type OrganizationAction = (typeof ORGANIZATION_ACTIONS)[number];

export const PROGRAM_ACTIONS = ['view', 'viewPaymentState', 'manage'] as const;
export type ProgramAction = (typeof PROGRAM_ACTIONS)[number];

export type ProgramRole = 'owner' | 'admin' | 'manager' | 'coach';

type Table<Action> = ReadonlyMap<string, readonly Action[]>;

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

export const isOrganizationWide = (role: MaybeRole): role is 'owner' | 'admin' =>
  ORGANIZATION_ROLES.has(role ?? '');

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

export const staffActionFor = (...roles: string[]): OrganizationAction =>
  roles.some(isOrganizationWide) ? 'manageOwnersAndAdmins' : 'manageStaff';
