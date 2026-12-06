/// <reference types="vite/client" />
import { Resend } from '@convex-dev/resend';
import resendTest from '@convex-dev/resend/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi, type MockInstance } from 'vitest';
import { api, internal } from './_generated/api';
import * as authEmail from './authEmail';
import { AUTH_EMAIL_SENDS_DELETE_BATCH } from './authEmail';
import { recipientHash, utcDay } from './lib/authEmail';
import schema from './schema';
import { modules } from './test.setup';

const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
const TO = 'player@example.com';
const TOKEN = 'tok3n-sentinel-8c1f';
const URL = `https://example.convex.site/api/auth/reset-password/${TOKEN}?callbackURL=%2Freset`;
const API_KEY = 're_sentinel_key_5d2a';
const FROM = 'Omni League <no-reply@mail.example.com>';
const REPLY_TO = 'support@example.com';

function setup() {
  const t = convexTest(schema, modules);
  resendTest.register(t, 'resend');
  return t;
}

type T = ReturnType<typeof setup>;

let fetchMock: MockInstance<typeof fetch>;
let sendSpy: MockInstance<Resend['sendEmail']>;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubEnv('IS_TEST', undefined);
  vi.stubEnv('RESEND_API_KEY', API_KEY);
  vi.stubEnv('EMAIL_FROM', FROM);
  vi.stubEnv('EMAIL_REPLY_TO', REPLY_TO);
  vi.stubEnv('EMAIL_DAILY_LIMIT', undefined);
  vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
  fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(
      new Response(JSON.stringify({ data: [{ id: 'resend-id-1' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  sendSpy = vi.spyOn(Resend.prototype, 'sendEmail');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface SentOptions {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string[];
}

function sentOptions(): SentOptions {
  return sendSpy.mock.calls[0]?.[1] as unknown as SentOptions;
}

function enqueue(
  t: T,
  args: Partial<{ kind: 'verify-email' | 'reset-password'; to: string; url: string }> = {},
) {
  return t.mutation(internal.authEmail.enqueue, {
    kind: 'reset-password',
    to: TO,
    url: URL,
    ...args,
  });
}

async function statuses(t: T): Promise<string[]> {
  const rows = await t.run((ctx) => ctx.db.query('authEmailSends').collect());
  return rows.map((row) => row.status);
}

function todayCount(t: T): Promise<number> {
  return t.run(async (ctx) => {
    const row = await ctx.db
      .query('authEmailDailyCounts')
      .withIndex('by_utcDate', (q) => q.eq('utcDate', utcDay(Date.now())))
      .unique();
    return row?.count ?? 0;
  });
}

function setTodayCount(t: T, count: number): Promise<unknown> {
  return t.run(async (ctx) => {
    const utcDate = utcDay(Date.now());
    const row = await ctx.db
      .query('authEmailDailyCounts')
      .withIndex('by_utcDate', (q) => q.eq('utcDate', utcDate))
      .unique();
    if (row) await ctx.db.patch('authEmailDailyCounts', row._id, { count });
    else await ctx.db.insert('authEmailDailyCounts', { utcDate, count });
  });
}

function outbox(t: T) {
  return t.run((ctx) => ctx.db.query('testEmailOutbox').collect());
}

function captureLogs(): string[] {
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

function expectNoPersonalData(lines: readonly string[]): void {
  for (const line of lines) {
    for (const secret of [TO, URL, TOKEN, API_KEY]) {
      expect(line.toLowerCase()).not.toContain(secret.toLowerCase());
    }
  }
}

describe('the sender', () => {
  test('is created with testMode off: a send to player@example.com reaches fetch once the scheduled work runs', async () => {
    const t = setup();
    await enqueue(t);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      'https://api.resend.com/emails/batch',
      expect.objectContaining({ method: 'POST' }),
    );
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as { to: string[] }[];
    expect(body.map((email) => email.to)).toEqual([[TO]]);
  });
});

describe('enqueue under IS_TEST', () => {
  test.each([
    ['with no sender key', undefined],
    ['with a sender key', API_KEY],
  ])('writes the outbox row and never calls the component (%s)', async (_, key) => {
    vi.stubEnv('IS_TEST', 'true');
    vi.stubEnv('RESEND_API_KEY', key);
    const t = setup();
    await expect(enqueue(t, { kind: 'verify-email' })).resolves.toBeNull();
    expect(await outbox(t)).toEqual([
      expect.objectContaining({ kind: 'verify-email', to: TO, url: URL, createdAt: NOW }),
    ]);
    expect(sendSpy).not.toHaveBeenCalled();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await statuses(t)).toEqual([]);
    expect(await todayCount(t)).toBe(0);
  });
});

describe('enqueue with IS_TEST unset', () => {
  test.each(['verify-email', 'reset-password'] as const)(
    'hands a %s email to the component with the sender, reply-to, recipient, and content',
    async (kind) => {
      const t = setup();
      await enqueue(t, { kind });
      expect(await outbox(t)).toEqual([]);
      expect(sendSpy).toHaveBeenCalledOnce();
      const options = sentOptions();
      expect(options).toMatchObject({ from: FROM, to: TO, replyTo: [REPLY_TO] });
      const { subject, text, html } = options;
      expect(subject).not.toBe('');
      expect(text.split(URL)).toHaveLength(2);
      expect(html).toContain('href="');
      expect(await statuses(t)).toEqual(['queued']);
      expect(await todayCount(t)).toBe(1);
    },
  );

  test("the HTML escapes & and ' in the URL, and the plain text keeps it unchanged", async () => {
    const t = setup();
    const url = "https://example.convex.site/api/auth/verify-email?token=abc&callbackURL=/o'k";
    await enqueue(t, { kind: 'verify-email', url });
    const { text, html } = sentOptions();
    const escaped =
      'https://example.convex.site/api/auth/verify-email?token=abc&amp;callbackURL=/o&#39;k';
    expect(html).toContain(`href="${escaped}"`);
    expect(html).toContain(`>${escaped}</a>`);
    expect(text).toContain(url);
  });

  test('omits reply-to when EMAIL_REPLY_TO is unset', async () => {
    vi.stubEnv('EMAIL_REPLY_TO', undefined);
    const t = setup();
    await enqueue(t);
    expect(sentOptions()).not.toHaveProperty('replyTo');
    expect(await statuses(t)).toEqual(['queued']);
  });

  test('stores the address hash, the kind, and the component email id, never the address or URL', async () => {
    const t = setup();
    await enqueue(t);
    const [row] = await t.run((ctx) => ctx.db.query('authEmailSends').collect());
    expect(row).toMatchObject({
      kind: 'reset-password',
      recipientHash: await recipientHash(TO),
      status: 'queued',
      countsTowardLimits: true,
      createdAt: NOW,
    });
    expect(typeof row?.emailId).toBe('string');
    const stored = JSON.stringify(row);
    for (const secret of [TO, URL, TOKEN]) expect(stored).not.toContain(secret);
  });
});

describe('per-address limits', () => {
  test('a second send within 60 s is skipped_limited; at 60 s it goes', async () => {
    const t = setup();
    await enqueue(t);
    vi.setSystemTime(NOW + MINUTE - 1);
    await enqueue(t, { kind: 'verify-email' });
    vi.setSystemTime(NOW + MINUTE);
    await enqueue(t, { kind: 'verify-email' });
    expect(await statuses(t)).toEqual(['queued', 'skipped_limited', 'queued']);
    expect(sendSpy).toHaveBeenCalledTimes(2);
  });

  test('keys on the trimmed, lower-cased address, and another address is not limited', async () => {
    const t = setup();
    await enqueue(t);
    await enqueue(t, { to: '  Player@Example.COM ' });
    await enqueue(t, { to: 'other@example.com' });
    expect(await statuses(t)).toEqual(['queued', 'skipped_limited', 'queued']);
  });

  test('a sixth send within 24 h across both kinds is skipped_limited; it goes once the first is 24 h old', async () => {
    const t = setup();
    for (let index = 0; index < 5; index += 1) {
      vi.setSystemTime(NOW + index * MINUTE);
      await enqueue(t, { kind: index % 2 === 0 ? 'verify-email' : 'reset-password' });
    }
    vi.setSystemTime(NOW + 5 * MINUTE);
    await enqueue(t);
    vi.setSystemTime(NOW + DAY - 1);
    await enqueue(t);
    vi.setSystemTime(NOW + DAY);
    await enqueue(t);
    expect(await statuses(t)).toEqual([
      ...Array<string>(5).fill('queued'),
      'skipped_limited',
      'skipped_limited',
      'queued',
    ]);
  });

  test('repeated skipped_limited requests leave the daily counter unchanged and do not push back the next send', async () => {
    const t = setup();
    await enqueue(t);
    for (let index = 1; index <= 10; index += 1) {
      vi.setSystemTime(NOW + index * 5 * SECOND);
      await enqueue(t);
    }
    expect(await todayCount(t)).toBe(1);
    vi.setSystemTime(NOW + MINUTE);
    await enqueue(t);
    const result = await statuses(t);
    expect(result.filter((status) => status === 'skipped_limited')).toHaveLength(10);
    expect(result.at(-1)).toBe('queued');
    expect(await todayCount(t)).toBe(2);
  });

  test('failed_config, skipped_suppressed, and skipped_capped rows count toward no limit', async () => {
    const t = setup();
    vi.stubEnv('RESEND_API_KEY', undefined);
    for (let index = 0; index < 5; index += 1) await enqueue(t);
    vi.stubEnv('RESEND_API_KEY', API_KEY);
    vi.stubEnv('EMAIL_DAILY_LIMIT', '1');
    await setTodayCount(t, 1);
    for (let index = 0; index < 5; index += 1) await enqueue(t);
    const hash = await recipientHash(TO);
    const suppression = await t.run((ctx) =>
      ctx.db.insert('authEmailSuppressions', {
        recipientHash: hash,
        reason: 'bounced',
        createdAt: NOW,
      }),
    );
    for (let index = 0; index < 5; index += 1) await enqueue(t);
    await t.run((ctx) => ctx.db.delete('authEmailSuppressions', suppression));
    vi.stubEnv('EMAIL_DAILY_LIMIT', undefined);
    await enqueue(t);
    expect(await statuses(t)).toEqual([
      ...Array<string>(5).fill('failed_config'),
      ...Array<string>(5).fill('skipped_capped'),
      ...Array<string>(5).fill('skipped_suppressed'),
      'queued',
    ]);
    expect(await todayCount(t)).toBe(2);
  });
});

describe('daily budget', () => {
  test('with EMAIL_DAILY_LIMIT reached, a send is skipped_capped and nothing is sent', async () => {
    vi.stubEnv('EMAIL_DAILY_LIMIT', '3');
    const t = setup();
    for (const to of ['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com']) {
      await enqueue(t, { to });
    }
    expect(await statuses(t)).toEqual(['queued', 'queued', 'queued', 'skipped_capped']);
    expect(sendSpy).toHaveBeenCalledTimes(3);
    expect(await todayCount(t)).toBe(3);
  });

  test('defaults to 95 when unset: send 95 goes, send 96 is skipped_capped', async () => {
    const t = setup();
    await setTodayCount(t, 94);
    await enqueue(t, { to: 'a@example.com' });
    await enqueue(t, { to: 'b@example.com' });
    expect(await statuses(t)).toEqual(['queued', 'skipped_capped']);
    expect(await todayCount(t)).toBe(95);
  });

  test('the counter restarts at 00:00 UTC', async () => {
    const lastMoment = Date.UTC(2026, 11, 6, 23, 59, 59, 999);
    vi.setSystemTime(lastMoment);
    const t = setup();
    await setTodayCount(t, 95);
    await enqueue(t, { to: 'a@example.com' });
    vi.setSystemTime(lastMoment + 1);
    await enqueue(t, { to: 'b@example.com' });
    expect(await statuses(t)).toEqual(['skipped_capped', 'queued']);
    expect(await todayCount(t)).toBe(1);
  });

  test.each(['abc', '0', '-5', '9.5'])(
    'EMAIL_DAILY_LIMIT=%j uses 95 and logs one line naming the variable but not its value',
    async (value) => {
      vi.stubEnv('EMAIL_DAILY_LIMIT', value);
      const t = setup();
      await setTodayCount(t, 94);
      const lines = captureLogs();
      await enqueue(t, { to: 'a@example.com' });
      const named = lines.filter((line) => line.includes('EMAIL_DAILY_LIMIT'));
      expect(named).toHaveLength(1);
      expect(named[0]).not.toContain(value);
      await enqueue(t, { to: 'b@example.com' });
      expect(await statuses(t)).toEqual(['queued', 'skipped_capped']);
    },
  );
});

describe('check order', () => {
  async function suppress(t: T, to = TO) {
    const hash = await recipientHash(to);
    await t.run((ctx) =>
      ctx.db.insert('authEmailSuppressions', {
        recipientHash: hash,
        reason: 'bounced',
        createdAt: NOW,
      }),
    );
  }

  test('configuration comes before suppression', async () => {
    vi.stubEnv('EMAIL_FROM', undefined);
    const t = setup();
    await suppress(t);
    await enqueue(t);
    expect(await statuses(t)).toEqual(['failed_config']);
  });

  test('suppression comes before the per-address limits and the budget', async () => {
    const t = setup();
    await enqueue(t);
    await suppress(t);
    await setTodayCount(t, 95);
    await enqueue(t);
    expect(await statuses(t)).toEqual(['queued', 'skipped_suppressed']);
  });

  test('the per-address limits come before the budget', async () => {
    vi.stubEnv('EMAIL_DAILY_LIMIT', '1');
    const t = setup();
    await enqueue(t);
    await enqueue(t);
    expect(await statuses(t)).toEqual(['queued', 'skipped_limited']);
  });
});

describe('suppression', () => {
  test('a suppressed address is skipped_suppressed and nothing is sent', async () => {
    const t = setup();
    const hash = await recipientHash(TO);
    await t.run((ctx) =>
      ctx.db.insert('authEmailSuppressions', {
        recipientHash: hash,
        reason: 'complained',
        createdAt: NOW,
      }),
    );
    await enqueue(t, { to: 'PLAYER@example.com' });
    expect(await statuses(t)).toEqual(['skipped_suppressed']);
    expect(sendSpy).not.toHaveBeenCalled();
    expect(await todayCount(t)).toBe(0);
  });
});

describe('missing configuration', () => {
  test.each(['RESEND_API_KEY', 'EMAIL_FROM'])(
    'with %s missing, records failed_config, logs auth_email_config_missing, and does not throw',
    async (name) => {
      for (const value of [undefined, '']) {
        vi.stubEnv(name, value);
        const t = setup();
        const lines = captureLogs();
        await expect(enqueue(t)).resolves.toBeNull();
        expect(await statuses(t)).toEqual(['failed_config']);
        expect(lines.some((line) => line.includes('auth_email_config_missing'))).toBe(true);
        expect(sendSpy).not.toHaveBeenCalled();
        vi.restoreAllMocks();
        sendSpy = vi.spyOn(Resend.prototype, 'sendEmail');
      }
    },
  );
});

describe('enqueue never throws and never logs the address, URL, or token', () => {
  test('across every path', async () => {
    const lines = captureLogs();
    const t = setup();

    vi.stubEnv('IS_TEST', 'true');
    await expect(enqueue(t)).resolves.toBeNull();
    vi.stubEnv('IS_TEST', undefined);

    await expect(enqueue(t)).resolves.toBeNull();
    await expect(enqueue(t)).resolves.toBeNull();

    vi.stubEnv('RESEND_API_KEY', undefined);
    await expect(enqueue(t, { to: 'b@example.com' })).resolves.toBeNull();
    vi.stubEnv('RESEND_API_KEY', API_KEY);

    const hash = await recipientHash('c@example.com');
    await t.run((ctx) =>
      ctx.db.insert('authEmailSuppressions', {
        recipientHash: hash,
        reason: 'bounced',
        createdAt: NOW,
      }),
    );
    await expect(enqueue(t, { to: 'c@example.com' })).resolves.toBeNull();

    sendSpy.mockRejectedValueOnce(new Error(`component refused ${TO} ${URL}`));
    await expect(enqueue(t, { to: 'd@example.com' })).resolves.toBeNull();

    vi.stubEnv('EMAIL_DAILY_LIMIT', 'abc');
    await setTodayCount(t, 1000);
    await expect(enqueue(t, { to: 'e@example.com' })).resolves.toBeNull();

    expect(await statuses(t)).toEqual([
      'queued',
      'skipped_limited',
      'failed_config',
      'skipped_suppressed',
      'failed',
      'skipped_capped',
    ]);
    expect(lines.length).toBeGreaterThan(0);
    expectNoPersonalData(lines);
  });

  test('a send the component refuses is recorded failed and counts toward no limit', async () => {
    const t = setup();
    sendSpy.mockRejectedValueOnce(new Error('refused'));
    await expect(enqueue(t)).resolves.toBeNull();
    await expect(enqueue(t)).resolves.toBeNull();
    expect(await statuses(t)).toEqual(['failed', 'queued']);
    expect(await todayCount(t)).toBe(1);
  });
});

describe('authEmail.sendingStatus', () => {
  const ENABLED = { enabled: true, paused: false, resumesAt: null };

  async function callers(t: T) {
    const userId = await t.run((ctx) =>
      ctx.db.insert('users', {
        authUserId: 'other-league-user',
        name: 'Dana',
        adultConfirmedAt: NOW,
      }),
    );
    const anonymous = await t.query(api.authEmail.sendingStatus, {});
    const signedIn = await t
      .withIdentity({ subject: 'other-league-user', name: String(userId) })
      .query(api.authEmail.sendingStatus, {});
    return { anonymous, signedIn };
  }

  test('is enabled and not paused by default, for an unauthenticated and a signed-in caller alike', async () => {
    const { anonymous, signedIn } = await callers(setup());
    expect(anonymous).toEqual(ENABLED);
    expect(signedIn).toEqual(anonymous);
  });

  test.each(['true', 'yes', 'TRUE'])(
    'is not enabled with AUTH_EMAIL_DISABLED=%j',
    async (value) => {
      vi.stubEnv('AUTH_EMAIL_DISABLED', value);
      const { anonymous, signedIn } = await callers(setup());
      expect(anonymous).toEqual({ enabled: false, paused: false, resumesAt: null });
      expect(signedIn).toEqual(anonymous);
    },
  );

  test('is paused until the next 00:00 UTC once the daily budget is reached', async () => {
    const t = setup();
    await setTodayCount(t, 95);
    const { anonymous, signedIn } = await callers(t);
    expect(anonymous).toEqual({ enabled: true, paused: true, resumesAt: Date.UTC(2026, 11, 7) });
    expect(signedIn).toEqual(anonymous);
    vi.setSystemTime(Date.UTC(2026, 11, 7));
    expect(await t.query(api.authEmail.sendingStatus, {})).toEqual(ENABLED);
  });

  test('is not paused one send below the budget', async () => {
    vi.stubEnv('EMAIL_DAILY_LIMIT', '3');
    const t = setup();
    await setTodayCount(t, 2);
    expect(await t.query(api.authEmail.sendingStatus, {})).toEqual(ENABLED);
  });

  test('pauses at the EMAIL_DAILY_LIMIT that enqueue enforces', async () => {
    vi.stubEnv('EMAIL_DAILY_LIMIT', '3');
    const t = setup();
    await setTodayCount(t, 3);
    expect(await t.query(api.authEmail.sendingStatus, {})).toEqual({
      enabled: true,
      paused: true,
      resumesAt: Date.UTC(2026, 11, 7),
    });
  });

  test.each(['abc', '0', '-5', '9.5'])(
    'with EMAIL_DAILY_LIMIT=%j, pauses at 95 as enqueue does',
    async (value) => {
      vi.stubEnv('EMAIL_DAILY_LIMIT', value);
      const t = setup();
      await setTodayCount(t, 94);
      expect(await t.query(api.authEmail.sendingStatus, {})).toEqual(ENABLED);
      await setTodayCount(t, 95);
      expect((await t.query(api.authEmail.sendingStatus, {})).paused).toBe(true);
    },
  );

  test('returns only enabled, paused, and resumesAt', async () => {
    const t = setup();
    await setTodayCount(t, 95);
    const status = await t.query(api.authEmail.sendingStatus, {});
    expect(Object.keys(status).sort()).toEqual(['enabled', 'paused', 'resumesAt']);
  });
});

type Registered = Partial<
  Record<'isQuery' | 'isMutation' | 'isAction' | 'isInternal' | 'isPublic', boolean>
>;

describe('access', () => {
  test('sendingStatus is the only public authEmail function, and enqueue is an internal mutation', () => {
    const registered = Object.entries(authEmail).filter(
      ([, value]) => typeof value === 'function' && ('isPublic' in value || 'isInternal' in value),
    ) as [string, Registered][];
    expect(registered.filter(([, fn]) => fn.isPublic).map(([name]) => name)).toEqual([
      'sendingStatus',
    ]);
    const markers = (fn: unknown) => {
      const { isQuery, isMutation, isPublic, isInternal } = fn as Registered;
      return { isQuery, isMutation, isPublic, isInternal };
    };
    expect(markers(authEmail.sendingStatus)).toMatchObject({ isQuery: true, isPublic: true });
    expect(markers(authEmail.enqueue)).toMatchObject({ isMutation: true, isInternal: true });
  });

  const sources = import.meta.glob<string>(
    ['./**/*.ts', '!./**/*.test.ts', '!./**/*.setup.ts', '!./_generated/**'],
    { query: '?raw', import: 'default', eager: true },
  );

  test.each([
    'authEmailSends',
    'authEmailSuppressions',
    'authEmailDailyCounts',
    'testEmailOutbox',
    'components.resend',
  ])('only the send path, the schema, and the test helpers name %s', (name) => {
    const readers = Object.entries(sources)
      .filter(([, source]) => source.includes(name))
      .map(([path]) => path)
      .sort();
    const allowed = ['./authEmail.ts', './schema.ts', './testing.ts', './lib/authEmail.ts'];
    expect(readers.every((path) => allowed.includes(path))).toBe(true);
    expect(readers).toContain('./authEmail.ts');
  });
});

describe('account deletion', () => {
  async function insertSends(t: T, to: string, count: number) {
    const hash = await recipientHash(to);
    await t.run(async (ctx) => {
      for (let index = 0; index < count; index += 1) {
        await ctx.db.insert('authEmailSends', {
          kind: 'verify-email',
          recipientHash: hash,
          status: 'skipped_limited',
          countsTowardLimits: false,
          createdAt: NOW + index,
        });
      }
    });
  }

  async function countFor(t: T, to: string): Promise<number> {
    const hash = await recipientHash(to);
    const rows = await t.run((ctx) =>
      ctx.db
        .query('authEmailSends')
        .withIndex('by_recipientHash_and_countsTowardLimits_and_createdAt', (q) =>
          q.eq('recipientHash', hash),
        )
        .collect(),
    );
    return rows.length;
  }

  function deleteAccount(t: T, email: string) {
    return t.mutation(internal.auth.onDelete, {
      model: 'user',
      doc: { _id: 'auth-user-1', email, name: 'Player', emailVerified: true },
    });
  }

  test('deletes the account address’s rows and keeps another address’s', async () => {
    const t = setup();
    await insertSends(t, TO, 3);
    await insertSends(t, 'other@example.com', 2);
    await deleteAccount(t, 'Player@Example.com');
    expect(await countFor(t, TO)).toBe(0);
    expect(await countFor(t, 'other@example.com')).toBe(2);
  });

  test('deletes more rows than one batch through a scheduled continuation', async () => {
    const t = setup();
    await insertSends(t, TO, AUTH_EMAIL_SENDS_DELETE_BATCH * 2 + 5);
    await insertSends(t, 'other@example.com', 1);
    await deleteAccount(t, TO);
    expect(await countFor(t, TO)).toBe(AUTH_EMAIL_SENDS_DELETE_BATCH + 5);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await countFor(t, TO)).toBe(0);
    expect(await countFor(t, 'other@example.com')).toBe(1);
  });
});
