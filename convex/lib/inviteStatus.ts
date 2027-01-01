import { v, type Infer } from 'convex/values';

export const inviteStatusValidator = v.union(
  v.literal('pending'),
  v.literal('revoked'),
  v.literal('accepted'),
);

export type InviteStatus = Infer<typeof inviteStatusValidator>;
