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

export const AUTH_EMAIL_SEND_STATUSES: readonly AuthEmailSendStatus[] =
  authEmailSendStatusValidator.members.map((member) => member.value);

export type AuthEmailSuppressionReason = Infer<typeof authEmailSuppressionReasonValidator>;

type EventStatus = 'sent' | 'delivered' | 'delivery_delayed' | 'bounced' | 'complained' | 'failed';

export type FinalEventStatus = Extract<EventStatus, 'bounced' | 'complained' | 'failed'>;

const EVENT_STATUS_RANK: Readonly<Partial<Record<AuthEmailSendStatus, number>>> = {
  queued: 0,
  sent: 1,
  delivery_delayed: 2,
  delivered: 3,
  bounced: 4,
  complained: 4,
  failed: 4,
};

export function outranks(next: AuthEmailSendStatus, current: AuthEmailSendStatus): boolean {
  const nextRank = EVENT_STATUS_RANK[next];
  const currentRank = EVENT_STATUS_RANK[current];
  return nextRank !== undefined && currentRank !== undefined && nextRank > currentRank;
}

const EVENT_STATUSES: Readonly<Record<string, EventStatus>> = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.delivery_delayed': 'delivery_delayed',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.failed': 'failed',
};

export function eventStatus(type: string): EventStatus | null {
  return EVENT_STATUSES[type] ?? null;
}

export function isFinalEventStatus(status: EventStatus): status is FinalEventStatus {
  return status === 'bounced' || status === 'complained' || status === 'failed';
}

export function suppressionReason(
  type: string,
  bounceType: string | undefined,
): AuthEmailSuppressionReason | null {
  if (type === 'email.complained') return 'complained';
  if (type === 'email.bounced' && bounceType?.toLowerCase() === 'permanent') return 'bounced';
  return null;
}

export function previousUtcDay(now: number): { utcDate: string; start: number; end: number } {
  const date = new Date(now);
  const end = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - 1);
  return { utcDate: utcDay(start), start, end };
}

export function firstOfMonth(utcDate: string): string {
  return `${utcDate.slice(0, 8)}01`;
}

export const RESEND_FREE_MONTHLY_QUOTA = 3000;

export const MONTHLY_WARNING_COUNT = 2400;

export const FREE_PLAN_MAX_DAILY_LIMIT = 100;

export function crossesMonthlyWarning(monthToDate: number, dayCount: number): boolean {
  return monthToDate >= MONTHLY_WARNING_COUNT && monthToDate - dayCount < MONTHLY_WARNING_COUNT;
}

export const DIGEST_STATUSES: readonly AuthEmailSendStatus[] = [
  'failed',
  'failed_config',
  'bounced',
  'complained',
  'skipped_capped',
];

export const STATUS_READ_CAP = 1000;

export function formatCount(count: number): string {
  return String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
