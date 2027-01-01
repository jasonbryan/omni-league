import type { Role } from '../../../convex/lib/roles';

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  assigned: 'Manager',
};

export type StaffRole = Role | 'coach';

export const ROLE_WITH_ARTICLE: Record<StaffRole, string> = {
  owner: 'an owner',
  admin: 'an admin',
  assigned: 'a manager',
  coach: 'a coach',
};
