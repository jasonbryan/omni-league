import { v, type Infer } from 'convex/values';

export const roleValidator = v.union(v.literal('owner'), v.literal('admin'), v.literal('assigned'));

export type Role = Infer<typeof roleValidator>;

export const programRoleValidator = v.union(
  v.literal('owner'),
  v.literal('admin'),
  v.literal('manager'),
  v.literal('coach'),
);
