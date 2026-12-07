import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  API_KEY,
  SVIX_ID,
  TO,
  WEBHOOK_SECRET,
  captureLogs,
  deliverEvent,
  emailEvent,
  postWebhook,
  restoreStubs,
  sendAuthEmail,
  sends,
  setup,
  stubSender,
  svixSignature,
  type Stubs,
} from './authEmailTracking.setup';

let stubs: Stubs;

beforeEach(() => {
  stubs = stubSender();
});

afterEach(restoreStubs);

function expectNoSecrets(lines: readonly string[]): void {
  for (const line of lines) {
    for (const secret of [TO, WEBHOOK_SECRET, API_KEY, SVIX_ID]) {
      expect(line).not.toContain(secret);
    }
  }
}

describe('POST /resend-webhook', () => {
  test('answers 404 and logs nothing while RESEND_WEBHOOK_SECRET is unset, reading it per request', async () => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    vi.stubEnv('RESEND_WEBHOOK_SECRET', undefined);
    const lines = captureLogs();
    const unset = await postWebhook(t, emailEvent('email.delivered', resendId));
    expect(unset.status).toBe(404);
    expect(lines).toEqual([]);

    vi.stubEnv('RESEND_WEBHOOK_SECRET', WEBHOOK_SECRET);
    const set = await postWebhook(t, emailEvent('email.delivered', resendId));
    expect(set.status).toBe(201);
  });

  test.each([
    ['a missing signature', { omit: 'svix-signature' as const }],
    ['a missing id', { omit: 'svix-id' as const }],
    ['a missing timestamp', { omit: 'svix-timestamp' as const }],
    ['a signature made with another key', { key: 'another-webhook-key-32-bytes-ok!' }],
    ['a timestamp 301 s old', { skewSeconds: -301 }],
    ['a timestamp 301 s ahead', { skewSeconds: 301 }],
  ])('answers 401, changes nothing, and logs nothing for %s', async (_, options) => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    const lines = captureLogs();
    const response = await postWebhook(t, emailEvent('email.delivered', resendId), options);
    expect(response.status).toBe(401);
    expect(lines).toEqual([]);
    expect((await sends(t)).map((row) => row.status)).toEqual(['queued']);
  });

  test('answers 401, changes nothing, and logs nothing for a body changed after signing', async () => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    const signed = JSON.stringify(emailEvent('email.delivered', resendId));
    const timestamp = Math.floor(Date.now() / 1000);
    const lines = captureLogs();
    const response = await t.fetch('/resend-webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'svix-id': SVIX_ID,
        'svix-timestamp': String(timestamp),
        'svix-signature': await svixSignature(SVIX_ID, timestamp, signed),
      },
      body: JSON.stringify(emailEvent('email.complained', resendId)),
    });
    expect(response.status).toBe(401);
    expect(lines).toEqual([]);
    expect((await sends(t)).map((row) => row.status)).toEqual(['queued']);
  });

  test('answers 500 and logs one line with the error name only when a validly signed body then fails', async () => {
    const t = setup();
    await sendAuthEmail(t, stubs);
    const lines = captureLogs();
    const response = await postWebhook(t, `{"type":"email.delivered","to":"${TO}"`);
    expect(response.status).toBe(500);
    expect(lines).toEqual(['auth_email_webhook_failed error=SyntaxError']);
  });

  test.each([
    ['email.sent', 'sent'],
    ['email.delivered', 'delivered'],
    ['email.delivery_delayed', 'delivery_delayed'],
    ['email.bounced', 'bounced'],
    ['email.complained', 'complained'],
    ['email.failed', 'failed'],
  ] as const)('answers 201 for a signed %s, and the row becomes %s', async (type, status) => {
    const t = setup();
    const { resendId } = await sendAuthEmail(t, stubs);
    const lines = captureLogs();
    const response = await deliverEvent(t, emailEvent(type, resendId));
    expect(response.status).toBe(201);
    expect((await sends(t)).map((row) => row.status)).toEqual([status]);
    expectNoSecrets(lines);
  });
});
