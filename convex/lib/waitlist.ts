import { v, type Infer } from 'convex/values';

export const waitlistEntryStatusValidator = v.union(v.literal('waiting'), v.literal('promoted'));

export type WaitlistEntryStatus = Infer<typeof waitlistEntryStatusValidator>;

export const WAITLIST_READ_LIMIT = 200;
