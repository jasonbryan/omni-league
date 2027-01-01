export const FREE_FAILURES = 5;

export const HARD_LIMIT = 100;

const MINUTE_MS = 60 * 1000;

export const MAX_WAIT_MS = 60 * MINUTE_MS;

export const IDLE_ROW_LIFETIME_MS = 24 * 60 * MINUTE_MS;

const MAX_KEY_LENGTH = 254;

export function waitAfterFailures(failures: number): number {
  if (failures < FREE_FAILURES) return 0;
  return Math.min(MAX_WAIT_MS, MINUTE_MS * 2 ** (failures - FREE_FAILURES));
}

export function idleRowExpiresAt(row: { failures: number; blockedUntil: number }): number | null {
  if (row.failures >= FREE_FAILURES) return null;
  return row.blockedUntil + IDLE_ROW_LIFETIME_MS;
}

export function retryMinutes(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / 60));
}

export function tooManyAttemptsMessage(retryAfterSeconds: number): string {
  const minutes = retryMinutes(retryAfterSeconds);
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

export async function throttleKey(email: string): Promise<string> {
  const lower = email.toLowerCase();
  if (lower.length <= MAX_KEY_LENGTH) return lower;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lower));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'));
  return `sha256:${hex.join('')}`;
}
