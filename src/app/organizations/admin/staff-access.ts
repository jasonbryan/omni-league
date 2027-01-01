import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import { isOrganizationWide } from '../../../../convex/lib/permissions';
import { ROLE_CHANGE_MESSAGES, type RoleChangeRefusal } from '../../../../convex/lib/roleChange';
import type { Role } from '../../../../convex/lib/roles';
import { ConvexOfflineError, type api } from '../../core/data/convex';
import { ROLE_LABEL, type StaffRole } from '../staff-roles';
import type { ChosenIds } from './assignment-choice';
import type { ConfirmAlertView } from './confirm-dialog';

export type MemberRow = FunctionReturnType<typeof api.memberships.listForOrganization>[number];
export type CoachedProgram = NonNullable<MemberRow['coaches']>[number];

export type StaffAccess = Pick<
  MemberRow,
  'role' | 'leagueNames' | 'tournamentNames' | 'campNames' | 'trainingNames' | 'coaches'
>;

export interface StoredAccess extends ChosenIds {
  role: Role;
}

export interface StaffChange {
  member: MemberRow;
  role: StaffRole;
  chosen: ChosenIds;
}

const STORED_ROLE: Record<StaffRole, Role> = {
  owner: 'owner',
  admin: 'admin',
  assigned: 'assigned',
  coach: 'assigned',
};

export const storedRole = (role: StaffRole): Role => STORED_ROLE[role];

export function storedAccess({ role, leagueIds = [], programIds = [] }: MemberRow): StoredAccess {
  return { role, leagueIds, programIds };
}

export function hasNoAccess(access: StaffAccess): boolean {
  return (
    !isOrganizationWide(access.role) &&
    managedNames(access).length === 0 &&
    (access.coaches ?? []).length === 0
  );
}

export function sameIds(a: ChosenIds, b: ChosenIds): boolean {
  const left = new Set<string>([...a.leagueIds, ...a.programIds]);
  const right = new Set<string>([...b.leagueIds, ...b.programIds]);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

export function managedNames(access: StaffAccess): string[] {
  if (isOrganizationWide(access.role)) return [];
  const { leagueNames, tournamentNames = [], campNames = [], trainingNames = [] } = access;
  return [...leagueNames, ...tournamentNames, ...campNames, ...trainingNames];
}

export function staffRoleOf(access: StaffAccess): StaffRole {
  const managesNothing = !isOrganizationWide(access.role) && managedNames(access).length === 0;
  return managesNothing && !hasNoAccess(access) ? 'coach' : access.role;
}

const nameOrCount = (names: readonly string[]): string =>
  names.length === 1 ? names[0] : `${names.length} programs`;

export function staffSummary(access: StaffAccess): string {
  const { role, coaches = [], campNames = [], trainingNames = [] } = access;
  const managed = managedNames(access);
  const coached = coaches.map(({ name }) => name);
  const alsoCoaches = coached.length > 0 ? `, coach of ${coached.length}` : '';
  if (isOrganizationWide(role)) return ROLE_LABEL[role] + alsoCoaches;
  if (hasNoAccess(access)) return 'No access';
  if (managed.length === 0) return `Coach of ${nameOrCount(coached)}`;
  if (managed.length === 1 && coaches.length === 1) {
    const [{ type, name }] = coaches;
    const managesIt = (type === 'camp' ? campNames : trainingNames).includes(name);
    if (managesIt) return `Manager and coach of ${name}`;
  }
  return `Manager of ${nameOrCount(managed)}${alsoCoaches}`;
}

export function codeOf(failure: unknown): unknown {
  const data: unknown = failure instanceof ConvexError ? failure.data : null;
  return typeof data === 'object' && data !== null && 'code' in data ? data.code : null;
}

export function refusalText(failure: unknown, name: string): string | null {
  const code = codeOf(failure);
  if (code === 'leaguesEmpty') return `${name} no longer coaches anything.`;
  return typeof code === 'string' && code in ROLE_CHANGE_MESSAGES
    ? ROLE_CHANGE_MESSAGES[code as RoleChangeRefusal](name)
    : null;
}

export function offlineAlert(name: string): ConfirmAlertView {
  return {
    kind: 'offline',
    description: `Nothing has changed for ${name}. Try again when you're connected.`,
  };
}

export function failureAlert(
  failure: unknown,
  { name, title, next }: { name: string; title: string; next: string },
): ConfirmAlertView {
  if (failure instanceof ConvexOfflineError) return offlineAlert(name);
  const refusal = refusalText(failure, name);
  return {
    kind: 'failed',
    title,
    description: refusal
      ? `${refusal} ${next}`
      : `Nothing has changed for ${name}. Reload the page and try again.`,
  };
}
