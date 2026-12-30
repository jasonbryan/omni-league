import type { Role } from '../../../convex/lib/roles';

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  assigned: 'Manager',
};

/** What someone on the staff can be made. A coach is stored as a manager of nothing. */
export type StaffRole = Role | 'coach';

/** For the middle of a sentence. */
export const ROLE_WITH_ARTICLE: Record<StaffRole, string> = {
  owner: 'an owner',
  admin: 'an admin',
  assigned: 'a manager',
  coach: 'a coach',
};
