import { v, type Infer } from 'convex/values';

export const roleValidator = v.union(v.literal('owner'), v.literal('admin'), v.literal('assigned'));

export type Role = Infer<typeof roleValidator>;

/** Someone's role in one camp or training program, as `programRole` answers it. */
export const programRoleValidator = v.union(
  v.literal('owner'),
  v.literal('admin'),
  v.literal('manager'),
  v.literal('coach'),
);
