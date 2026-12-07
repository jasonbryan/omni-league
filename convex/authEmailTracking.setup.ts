/// <reference types="vite/client" />
import resendTest from '@convex-dev/resend/test';
import { convexTest } from 'convex-test';
import { vi, type MockInstance } from 'vitest';
import { internal } from './_generated/api';
import type { Doc } from './_generated/dataModel';
import schema from './schema';
import { modules } from './test.setup';

export const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

// Marker values: a test fails if any of them shows up in a log line.
export const TO = 'marker-player-71c4@example.com';
export const OWNER = 'marker-owner-3e9a@example.com';
export const API_KEY = 're_marker_key_5d2a';
export const FROM = 'Omni League <no-reply@mail.example.com>';
export const WEBHOOK_KEY = 'marker-webhook-key-32-bytes-long';
export const WEBHOOK_SECRET = `whsec_${btoa(WEBHOOK_KEY)}`;

export function setup() {
  const t = convexTest(schema, modules);
  const resend = resendTest.register(t, 'resend');
  return Object.assign(t, { resend });
}

export type T = ReturnType<typeof setup>;

export interface Stubs {
  fetchMock: MockInstance<typeof fetch>;
  resendIds: string[];
}

export function stubSender(): Stubs {
  vi.useFakeTimers({ now: NOW });
  vi.stubEnv('IS_TEST', undefined);
  // `convex/http.ts` builds the Better Auth routes on load, which warns without these.
  vi.stubEnv('CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('SITE_URL', 'http://localhost:4200');
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-only-secret-0123456789abcdef0123456789');
  vi.stubEnv('RESEND_API_KEY', API_KEY);
  vi.stubEnv('EMAIL_FROM', FROM);
  vi.stubEnv('EMAIL_REPLY_TO', undefined);
  vi.stubEnv('EMAIL_DAILY_LIMIT', undefined);
  vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
  vi.stubEnv('RESEND_WEBHOOK_SECRET', WEBHOOK_SECRET);
  vi.stubEnv('OWNER_ALERT_EMAIL', OWNER);
  const resendIds: string[] = [];
  const fetchMock = vi.fn<typeof fetch>((_input, init) => {
    const batch = JSON.parse(init?.body as string) as unknown[];
    const data = batch.map(() => {
      const id = `resend-${resendIds.length + 1}`;
      resendIds.push(id);
      return { id };
    });
    return Promise.resolve(
      new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, resendIds };
}

export function restoreStubs(): void {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
}

export function runScheduled(t: T): Promise<void> {
  return t.finishAllScheduledFunctions(vi.runAllTimers);
}

export async function enqueue(
  t: T,
  to = TO,
  kind: 'verify-email' | 'reset-password' = 'reset-password',
): Promise<Doc<'authEmailSends'>> {
  await t.mutation(internal.authEmail.enqueue, { kind, to, url: 'https://example.test/link' });
  const rows = await sends(t);
  const row = rows.at(-1);
  if (!row) throw new Error('enqueue wrote no row');
  return row;
}

// Hands the email to Resend through the mocked fetch, so the component holds a Resend id.
export async function sendAuthEmail(
  t: T,
  stubs: Stubs,
  to = TO,
): Promise<{ row: Doc<'authEmailSends'>; resendId: string }> {
  const row = await enqueue(t, to);
  await runScheduled(t);
  const resendId = stubs.resendIds.at(-1);
  if (!resendId) throw new Error('the component sent nothing');
  return { row, resendId };
}

export function sends(t: T): Promise<Doc<'authEmailSends'>[]> {
  return t.run((ctx) => ctx.db.query('authEmailSends').collect());
}

export function suppressions(t: T): Promise<Doc<'authEmailSuppressions'>[]> {
  return t.run((ctx) => ctx.db.query('authEmailSuppressions').collect());
}

export function captureLogs(): string[] {
  const lines: string[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(
        args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '),
      );
    });
  }
  return lines;
}

export type EventType =
  | 'email.sent'
  | 'email.delivered'
  | 'email.delivery_delayed'
  | 'email.bounced'
  | 'email.complained'
  | 'email.failed'
  | 'email.opened'
  | 'email.clicked';

export function emailEvent(
  type: EventType,
  resendId: string,
  options: { bounceType?: string; to?: string } = {},
): Record<string, unknown> {
  const createdAt = new Date(Date.now()).toISOString();
  const data: Record<string, unknown> = {
    created_at: createdAt,
    email_id: resendId,
    from: FROM,
    to: [options.to ?? TO],
    subject: 'Reset your Omni League password',
  };
  if (type === 'email.bounced') {
    data['bounce'] = {
      message: `The mailbox ${options.to ?? TO} does not exist`,
      subType: 'General',
      type: options.bounceType ?? 'Permanent',
    };
  }
  if (type === 'email.failed') data['failed'] = { reason: `refused ${options.to ?? TO}` };
  const click = { ipAddress: '192.0.2.1', timestamp: createdAt, userAgent: 'test' };
  if (type === 'email.opened') data['open'] = click;
  if (type === 'email.clicked') data['click'] = { ...click, link: 'https://example.test/link' };
  return { type, created_at: createdAt, data };
}

function base64(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export const SVIX_ID = 'msg_marker_9f0d';

export async function svixSignature(
  id: string,
  timestamp: number,
  body: string,
  key = WEBHOOK_KEY,
): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    new TextEncoder().encode(`${id}.${timestamp}.${body}`),
  );
  return `v1,${base64(signature)}`;
}

export interface SignOptions {
  skewSeconds?: number;
  key?: string;
  omit?: 'svix-id' | 'svix-timestamp' | 'svix-signature';
}

export async function postWebhook(
  t: T,
  payload: Record<string, unknown> | string,
  options: SignOptions = {},
): Promise<Response> {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000) + (options.skewSeconds ?? 0);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'svix-id': SVIX_ID,
    'svix-timestamp': String(timestamp),
    'svix-signature': await svixSignature(SVIX_ID, timestamp, body, options.key),
  };
  if (options.omit) delete headers[options.omit];
  return t.fetch('/resend-webhook', { method: 'POST', headers, body });
}

// Posts a signed event and runs the component's callback queue, so `onEmailEvent` has run.
export async function deliverEvent(t: T, payload: Record<string, unknown>): Promise<Response> {
  const response = await postWebhook(t, payload);
  await runScheduled(t);
  return response;
}
