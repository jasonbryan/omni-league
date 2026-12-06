import { type Infer, v } from 'convex/values';

export const authEmailKindValidator = v.union(
  v.literal('verify-email'),
  v.literal('reset-password'),
);
export type AuthEmailKind = Infer<typeof authEmailKindValidator>;

export const authEmailSendStatusValidator = v.union(
  v.literal('queued'),
  v.literal('sent'),
  v.literal('delivered'),
  v.literal('delivery_delayed'),
  v.literal('bounced'),
  v.literal('complained'),
  v.literal('failed'),
  v.literal('suppressed'),
  v.literal('skipped_limited'),
  v.literal('skipped_capped'),
  v.literal('skipped_suppressed'),
  v.literal('failed_config'),
);
export type AuthEmailSendStatus = Infer<typeof authEmailSendStatusValidator>;

export const authEmailSuppressionReasonValidator = v.union(
  v.literal('bounced'),
  v.literal('complained'),
  v.literal('suppressed'),
);

// 5 below Resend Free's 100 a day, so the project's own budget is reached before Resend's quota.
export const DEFAULT_DAILY_LIMIT = 95;

export const MIN_GAP_MS = 60 * 1000;

export const ADDRESS_WINDOW_MS = 24 * 60 * 60 * 1000;

export const ADDRESS_WINDOW_LIMIT = 5;

export async function recipientHash(address: string): Promise<string> {
  const normalised = address.trim().toLowerCase();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalised));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function parseDailyLimit(raw: string | undefined): { limit: number; valid: boolean } {
  if (raw === undefined) return { limit: DEFAULT_DAILY_LIMIT, valid: true };
  const limit = /^[0-9]+$/.test(raw) ? Number(raw) : Number.NaN;
  if (Number.isSafeInteger(limit) && limit >= 1) return { limit, valid: true };
  return { limit: DEFAULT_DAILY_LIMIT, valid: false };
}

export type AuthEmailMode = 'enabled' | 'disabled' | 'invalid';

export function authEmailMode(raw: string | undefined): AuthEmailMode {
  if (raw === undefined) return 'enabled';
  return raw === 'true' ? 'disabled' : 'invalid';
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function nextUtcMidnight(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1);
}
