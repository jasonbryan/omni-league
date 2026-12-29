import type { Role } from '../../../convex/lib/roles';

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  assigned: 'Manager',
};

/** For the middle of a sentence. */
export const ROLE_WITH_ARTICLE: Record<Role, string> = {
  owner: 'an owner',
  admin: 'an admin',
  assigned: 'a manager',
};
