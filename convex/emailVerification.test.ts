/// <reference types="vite/client" />
// Sending on: AUTH_EMAIL_DISABLED unset. IS_TEST is on unless a test needs the per-IP limit or the
// per-recipient email limits, both of which are off under IS_TEST.
import betterAuthTest from '@convex-dev/better-auth/test';
import resendTest from '@convex-dev/resend/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { components, internal } from './_generated/api';
import { createAuth } from './auth';
import { throttleKey } from './lib/signInThrottle';
import schema from './schema';
import { modules } from './test.setup';

const TIMEOUT = 30_000;
const CHEAP_SCRYPT_N = 2 ** 4;

// Pure-JavaScript scrypt at the app's cost takes about a quarter of a second a hash.
vi.mock('@noble/hashes/scrypt.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noble/hashes/scrypt.js')>();
  return {
    ...actual,
    scryptAsync: (...[password, salt, options]: Parameters<typeof actual.scryptAsync>) =>
      actual.scryptAsync(password, salt, { ...options, N: CHEAP_SCRYPT_N }),
  };
});

const SITE_URL = 'http://localhost:4000';
const EMAIL = 'maya.okafor@example.com';
const OTHER = 'jordan.reyes@example.com';
const PASSWORD = 'sandbar sunset spike 2026';
const OTHER_PASSWORD = 'harbor lights volley 2027';
const START = new Date('2026-12-06T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  resendTest.register(t, 'resend');
  return t;
}
type T = ReturnType<typeof setup>;

interface Answer {
  status: number;
  json: Record<string, unknown>;
  headers: Headers;
}

let addresses = 0;
function freshAddress(): string {
  addresses += 1;
  return `10.${(addresses >> 16) & 255}.${(addresses >> 8) & 255}.${addresses & 255}`;
}

async function answerOf(response: Response): Promise<Answer> {
  const text = await response.text();
  return {
    status: response.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    headers: response.headers,
  };
}

async function post(
  t: T,
  path: string,
  body: unknown,
  { cookie, address = freshAddress() }: { cookie?: string; address?: string } = {},
): Promise<Answer> {
  const response = await t.fetch(`/api/auth/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: SITE_URL,
      'cf-connecting-ip': address,
      ...(cookie === undefined ? {} : { cookie }),
    },
    body: JSON.stringify(body),
  });
  return answerOf(response);
}

async function get(t: T, path: string, cookie?: string): Promise<Answer> {
  const response = await t.fetch(`/api/auth/${path}`, {
    headers: {
      origin: SITE_URL,
      'cf-connecting-ip': freshAddress(),
      ...(cookie === undefined ? {} : { cookie }),
    },
  });
  return answerOf(response);
}

function signUp(
  t: T,
  {
    email = EMAIL,
    password = PASSWORD,
    callbackURL,
    address,
  }: { email?: string; password?: string; callbackURL?: string; address?: string } = {},
): Promise<Answer> {
  return post(
    t,
    'sign-up/email',
    {
      name: 'Maya Okafor',
      email,
      password,
      adultConfirmed: true,
      ...(callbackURL === undefined ? {} : { callbackURL }),
    },
    address === undefined ? {} : { address },
  );
}

const signIn = (t: T, email: string, password: string) =>
  post(t, 'sign-in/email', { email, password });

const resend = (t: T, email: string, options: { cookie?: string; address?: string } = {}) =>
  post(t, 'send-verification-email', { email }, options);

function sessionCookie(headers: Headers): string {
  const raw = `${headers.get('set-cookie') ?? ''}; ${headers.get('set-better-auth-cookie') ?? ''}`;
  const cookie = /better-auth\.session_token=[^;]+/.exec(raw)?.[0];
  if (!cookie) throw new Error('the answer set no session cookie');
  return cookie;
}

function outbox(t: T) {
  return t.run((ctx) => ctx.db.query('testEmailOutbox').collect());
}

async function authUser(t: T, email: string) {
  return t.run(
    async (ctx) =>
      (await ctx.runQuery(components.betterAuth.adapter.findOne, {
        model: 'user',
        where: [{ field: 'email', value: email }],
      })) as { _id: string; emailVerified: boolean } | null,
  );
}

async function sessionCount(t: T): Promise<number> {
  return t.run(async (ctx) => {
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: 'session',
      paginationOpts: { numItems: 100, cursor: null },
    })) as { page: unknown[] };
    return page.length;
  });
}

async function markVerified(t: T, email: string): Promise<void> {
  await t.run((ctx) =>
    ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: 'email', value: email }],
        update: { emailVerified: true },
      },
    }),
  );
}

async function latestToken(t: T, email: string): Promise<string> {
  const rows = (await outbox(t)).filter((row) => row.to === email);
  const latest = rows.at(-1);
  if (!latest) throw new Error(`no email was queued for ${email}`);
  return new URL(latest.url).hash.slice(1);
}

const verify = (t: T, token: string, cookie?: string) =>
  get(t, `verify-email?token=${encodeURIComponent(token)}`, cookie);

function rangeResponse(): Response {
  return new Response('0018A45C4D1DEF81644B54AB7F969B88D65:0', { status: 200 });
}

beforeEach(() => {
  vi.stubEnv('CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('SITE_URL', SITE_URL);
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-only-secret-0123456789abcdef0123456789');
  vi.stubEnv('IS_TEST', 'true');
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', undefined);
  vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(rangeResponse())),
  );
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('sign-up with sending on', () => {
  test(
    'creates an unverified account with no session and queues a verify-email link',
    async () => {
      const t = setup();
      const before = await sessionCount(t);
      const { status, json, headers } = await signUp(t);
      expect(status, JSON.stringify(json)).toBe(200);
      expect(json['token']).toBeNull();
      expect(headers.get('set-cookie') ?? '').not.toContain('session_token');
      expect(headers.get('set-better-auth-cookie') ?? '').not.toContain('session_token');
      expect(await sessionCount(t)).toBe(before);
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: false });

      const rows = await outbox(t);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: 'verify-email', to: EMAIL });
    },
    TIMEOUT,
  );

  test(
    'the link opens the app page with the token in the fragment only',
    async () => {
      const t = setup();
      await signUp(t, { callbackURL: '/invites/accept' });
      const [row] = await outbox(t);
      const link = new URL(row?.url ?? '');
      expect(link.origin).toBe(SITE_URL);
      expect(link.pathname).toBe('/verify-email');
      expect(link.search).toBe('?returnTo=%2Finvites%2Faccept');
      expect(link.hash).toMatch(/^#[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
      expect(row?.url).not.toContain('token=');
      expect(row?.url).not.toContain('127.0.0.1:3211');
    },
    TIMEOUT,
  );

  test(
    'a callbackURL whose parsed path names another host is left out of the link',
    async () => {
      const t = setup();
      const { status } = await signUp(t, { callbackURL: '/..//evil.example' });
      expect(status).toBe(200);
      const [row] = await outbox(t);
      expect(new URL(row?.url ?? '').search).toBe('');
    },
    TIMEOUT,
  );

  test(
    "a protocol-relative callbackURL gets Better Auth's 403 with no account and no email",
    async () => {
      const t = setup();
      const { status, json } = await signUp(t, { callbackURL: '//evil.example' });
      expect(status).toBe(403);
      expect(json['code']).toBe('INVALID_CALLBACK_URL');
      expect(await authUser(t, EMAIL)).toBeNull();
      expect(await outbox(t)).toEqual([]);
    },
    TIMEOUT,
  );

  test.each([
    ['unverified password', false],
    ['verified password', true],
  ])(
    'a sign-up for an existing %s account answers like a new one and queues nothing',
    async (_, verified) => {
      const t = setup();
      const fresh = await signUp(t, { email: OTHER, password: OTHER_PASSWORD });
      await signUp(t);
      if (verified) await markVerified(t, EMAIL);
      const queued = (await outbox(t)).length;

      const duplicate = await signUp(t, { password: 'another phrase entirely here' });
      expect(duplicate.status).toBe(fresh.status);
      expect(Object.keys(duplicate.json).sort()).toEqual(Object.keys(fresh.json).sort());
      expect(Object.keys(duplicate.json['user'] as object).sort()).toEqual(
        Object.keys(fresh.json['user'] as object).sort(),
      );
      expect(duplicate.json['token']).toBeNull();
      expect((await outbox(t)).length).toBe(queued);
    },
    TIMEOUT,
  );

  test(
    'a sign-up for an address held by a Google account answers like a new one and queues nothing',
    async () => {
      const t = setup();
      const fresh = await signUp(t, { email: OTHER, password: OTHER_PASSWORD });
      await t.run(async (ctx) => {
        const now = Date.now();
        const user = (await ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: 'user',
            data: {
              name: 'Maya',
              email: EMAIL,
              emailVerified: true,
              createdAt: now,
              updatedAt: now,
            },
          },
        })) as { _id: string };
        await ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: 'account',
            data: {
              userId: user._id,
              providerId: 'google',
              accountId: 'google-1',
              createdAt: now,
              updatedAt: now,
            },
          },
        });
      });
      const queued = (await outbox(t)).length;
      const duplicate = await signUp(t);
      expect(duplicate.status).toBe(fresh.status);
      expect(Object.keys(duplicate.json['user'] as object).sort()).toEqual(
        Object.keys(fresh.json['user'] as object).sort(),
      );
      expect(duplicate.json['token']).toBeNull();
      expect((await outbox(t)).length).toBe(queued);
    },
    TIMEOUT,
  );
});

describe('sign-in to an unverified account', () => {
  test(
    'the right password gets 403 EMAIL_NOT_VERIFIED, sends nothing, and clears the throttle row',
    async () => {
      const t = setup();
      await signUp(t);
      expect((await signIn(t, EMAIL, 'not the password at all')).status).toBe(401);
      expect(await t.run((ctx) => ctx.db.query('signInFailures').collect())).toHaveLength(1);
      const queued = (await outbox(t)).length;
      const before = await sessionCount(t);

      const { status, json } = await signIn(t, EMAIL, PASSWORD);
      expect(status).toBe(403);
      expect(json['code']).toBe('EMAIL_NOT_VERIFIED');
      expect((await outbox(t)).length).toBe(queued);
      expect(await sessionCount(t)).toBe(before);
      const key = await throttleKey(EMAIL);
      const rows = await t.run((ctx) => ctx.db.query('signInFailures').collect());
      expect(rows.filter((row) => row.email === key)).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    'a wrong password still gets 401 and counts',
    async () => {
      const t = setup();
      await signUp(t);
      expect((await signIn(t, EMAIL, 'not the password at all')).status).toBe(401);
      const rows = await t.run((ctx) => ctx.db.query('signInFailures').collect());
      expect(rows).toEqual([expect.objectContaining({ failures: 1 })]);
    },
    TIMEOUT,
  );
});

describe('GET /verify-email', () => {
  test(
    'verifies the account and creates no session',
    async () => {
      const t = setup();
      await signUp(t);
      const token = await latestToken(t, EMAIL);
      const before = await sessionCount(t);
      const { status, json, headers } = await verify(t, token);
      expect(status, JSON.stringify(json)).toBe(200);
      expect(json['status']).toBe(true);
      expect(headers.get('set-cookie') ?? '').not.toContain('session_token');
      expect(headers.get('set-better-auth-cookie') ?? '').not.toContain('session_token');
      expect(await sessionCount(t)).toBe(before);
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: true });
      expect((await signIn(t, EMAIL, PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'leaves a session the request carries for another account as it was',
    async () => {
      const t = setup();
      await signUp(t, { email: OTHER, password: OTHER_PASSWORD });
      await markVerified(t, OTHER);
      const other = await signIn(t, OTHER, OTHER_PASSWORD);
      const cookie = sessionCookie(other.headers);
      await signUp(t);
      const token = await latestToken(t, EMAIL);

      const { status, headers } = await verify(t, token, cookie);
      expect(status).toBe(200);
      expect(headers.get('set-cookie') ?? '').not.toContain('session_token');
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: true });
      const session = await get(t, 'get-session', cookie);
      expect((session.json['user'] as { email?: string } | undefined)?.email).toBe(OTHER);
    },
    TIMEOUT,
  );

  test(
    'a second use of the same token changes nothing',
    async () => {
      const t = setup();
      await signUp(t);
      const token = await latestToken(t, EMAIL);
      expect((await verify(t, token)).status).toBe(200);
      const before = await sessionCount(t);
      const again = await verify(t, token);
      expect(again.status).toBe(200);
      expect(again.json).toEqual({ status: true, user: null });
      expect(await sessionCount(t)).toBe(before);
    },
    TIMEOUT,
  );

  test(
    'a token over 1 hour old answers TOKEN_EXPIRED',
    async () => {
      const t = setup();
      await signUp(t);
      const token = await latestToken(t, EMAIL);
      vi.setSystemTime(new Date(START.getTime() + HOUR + 1000));
      const { status, json } = await verify(t, token);
      expect(status).toBe(401);
      expect(json['code']).toBe('TOKEN_EXPIRED');
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: false });
    },
    TIMEOUT,
  );

  test(
    'a token just under 1 hour old still verifies',
    async () => {
      const t = setup();
      await signUp(t);
      const token = await latestToken(t, EMAIL);
      vi.setSystemTime(new Date(START.getTime() + HOUR - 5000));
      expect((await verify(t, token)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'a changed token answers INVALID_TOKEN',
    async () => {
      const t = setup();
      await signUp(t);
      const token = await latestToken(t, EMAIL);
      const changed = `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`;
      const { status, json } = await verify(t, changed);
      expect(status).toBe(401);
      expect(json['code']).toBe('INVALID_TOKEN');
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: false });
    },
    TIMEOUT,
  );

  test(
    'a token for a deleted account answers USER_NOT_FOUND',
    async () => {
      const t = setup();
      await signUp(t);
      const token = await latestToken(t, EMAIL);
      await t.run((ctx) =>
        ctx.runMutation(components.betterAuth.adapter.deleteOne, {
          input: { model: 'user', where: [{ field: 'email', value: EMAIL }] },
        }),
      );
      const { status, json } = await verify(t, token);
      expect(status).toBe(401);
      expect(json['code']).toBe('USER_NOT_FOUND');
    },
    TIMEOUT,
  );
});

describe('POST /send-verification-email', () => {
  test(
    'without a session, unverified, verified, and unknown addresses get the same answer; only the unverified one queues',
    async () => {
      const t = setup();
      await signUp(t);
      await signUp(t, { email: OTHER, password: OTHER_PASSWORD });
      await markVerified(t, OTHER);
      const queued = (await outbox(t)).length;

      const answers = [
        await resend(t, EMAIL),
        await resend(t, OTHER),
        await resend(t, 'nobody.here@example.com'),
      ];
      for (const answer of answers) {
        expect(answer.status).toBe(200);
        expect(answer.json).toEqual({ status: true });
      }
      const rows = await outbox(t);
      expect(rows.length).toBe(queued + 1);
      expect(rows.at(-1)).toMatchObject({ kind: 'verify-email', to: EMAIL });
    },
    TIMEOUT,
  );

  test(
    'a signed-in caller gets 400 EMAIL_MISMATCH for another address and 400 EMAIL_ALREADY_VERIFIED for its own',
    async () => {
      const t = setup();
      await signUp(t, { email: OTHER, password: OTHER_PASSWORD });
      await markVerified(t, OTHER);
      const cookie = sessionCookie((await signIn(t, OTHER, OTHER_PASSWORD)).headers);
      await signUp(t);

      const mismatch = await resend(t, EMAIL, { cookie });
      expect(mismatch.status).toBe(400);
      expect(mismatch.json['code']).toBe('EMAIL_MISMATCH');
      const own = await resend(t, OTHER, { cookie });
      expect(own.status).toBe(400);
      expect(own.json['code']).toBe('EMAIL_ALREADY_VERIFIED');
    },
    TIMEOUT,
  );

  test(
    'the per-recipient limits refuse silently with the same answer',
    async () => {
      vi.stubEnv('IS_TEST', undefined);
      vi.stubEnv('RESEND_API_KEY', 're_sentinel_key_5d2a');
      vi.stubEnv('EMAIL_FROM', 'Omni League <no-reply@mail.example.com>');
      const t = setup();
      await signUp(t);
      const answer = await resend(t, EMAIL);
      expect(answer.status).toBe(200);
      expect(answer.json).toEqual({ status: true });
      const statuses = await t.run(async (ctx) =>
        (await ctx.db.query('authEmailSends').collect()).map((row) => row.status),
      );
      expect(statuses).toEqual(['queued', 'skipped_limited']);
    },
    TIMEOUT,
  );
});

describe('per-IP rules with sending on', () => {
  test('list /sign-up/email before /sign-up/* and both before the catch-all', () => {
    const rules = createAuth({} as never).options.rateLimit?.customRules ?? {};
    const keys = Object.keys(rules);
    expect(rules['/sign-up/email']).toEqual({ window: 3600, max: 10 });
    expect(rules['/send-verification-email']).toEqual({ window: 3600, max: 5 });
    expect(keys.indexOf('/sign-up/email')).toBeLessThan(keys.indexOf('/sign-up/*'));
    expect(keys.at(-1)).toBe('/**');
  });

  test('the 11th sign-up from one address within the hour is refused, still 59 minutes after the first', async () => {
    vi.stubEnv('IS_TEST', undefined);
    const t = setup();
    const address = freshAddress();
    for (let i = 0; i < 10; i++) {
      const answer = await signUp(t, { email: `player${i}@example.com`, address });
      expect(answer.status, `sign-up ${i + 1}`).toBe(200);
    }
    expect((await signUp(t, { email: 'player10@example.com', address })).status).toBe(429);
    vi.setSystemTime(new Date(START.getTime() + 59 * MINUTE));
    expect((await signUp(t, { email: 'player11@example.com', address })).status).toBe(429);
    const rows = await t.run((ctx) => ctx.db.query('ipRateLimits').collect());
    expect(rows.some((row) => row.key.includes('/sign-up/email'))).toBe(true);
  }, 60_000);

  test(
    'the 6th resend from one address within the hour is refused',
    async () => {
      vi.stubEnv('IS_TEST', undefined);
      const t = setup();
      const address = freshAddress();
      for (let i = 0; i < 5; i++) {
        expect((await resend(t, `player${i}@example.com`, { address })).status).toBe(200);
      }
      expect((await resend(t, 'player5@example.com', { address })).status).toBe(429);
    },
    TIMEOUT,
  );

  test(
    'a resend 59 minutes after the first is still refused, counted under its own key',
    async () => {
      vi.stubEnv('IS_TEST', undefined);
      const t = setup();
      const address = freshAddress();
      for (let i = 0; i < 5; i++) {
        expect((await resend(t, `player${i}@example.com`, { address })).status).toBe(200);
      }
      vi.setSystemTime(new Date(START.getTime() + 59 * MINUTE));
      const late = await resend(t, 'player5@example.com', { address });
      expect(late.status).toBe(429);
      expect(late.json['code']).toBeUndefined();
      const keys = await t.run(async (ctx) =>
        (await ctx.db.query('ipRateLimits').collect()).map((row) => row.key),
      );
      expect(keys.some((key) => key.includes('/send-verification-email'))).toBe(true);
      expect(keys.some((key) => key.includes('/sign-up'))).toBe(false);
    },
    TIMEOUT,
  );

  test(
    'a sign-up and a resend from one address count apart, so neither spends the other',
    async () => {
      vi.stubEnv('IS_TEST', undefined);
      const t = setup();
      const address = freshAddress();
      for (let i = 0; i < 5; i++) {
        expect((await resend(t, `player${i}@example.com`, { address })).status).toBe(200);
      }
      expect((await resend(t, 'player5@example.com', { address })).status).toBe(429);
      expect((await signUp(t, { email: 'fresh.player@example.com', address })).status).toBe(200);
    },
    TIMEOUT,
  );
});

describe('sending off', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
  });

  test(
    'sign-up signs in at once and queues nothing; sign-in works unverified',
    async () => {
      const t = setup();
      const { status, json } = await signUp(t);
      expect(status).toBe(200);
      expect(json['token']).toEqual(expect.any(String));
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: false });
      expect((await signIn(t, EMAIL, PASSWORD)).status).toBe(200);
      expect(await outbox(t)).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    'a duplicate address still gets 422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
    async () => {
      const t = setup();
      await signUp(t);
      const { status, json } = await signUp(t);
      expect(status).toBe(422);
      expect(json['code']).toBe('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL');
    },
    TIMEOUT,
  );

  test(
    '/send-verification-email answers 400 VERIFICATION_EMAIL_NOT_ENABLED',
    async () => {
      const t = setup();
      await signUp(t);
      const { status, json } = await resend(t, EMAIL);
      expect(status).toBe(400);
      expect(json['code']).toBe('VERIFICATION_EMAIL_NOT_ENABLED');
      expect(await outbox(t)).toEqual([]);
    },
    TIMEOUT,
  );

  test('/sign-up/* keeps 3 per 10 s and no /sign-up/email or resend rule', () => {
    const rules = createAuth({} as never).options.rateLimit?.customRules ?? {};
    expect(rules['/sign-up/*']).toEqual({ window: 10, max: 3 });
    expect(rules['/sign-up/email']).toBeUndefined();
    expect(rules['/send-verification-email']).toBeUndefined();
  });

  test('the mode is read per request', () => {
    expect(createAuth({} as never).options.emailAndPassword?.requireEmailVerification).toBe(false);
    vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
    expect(createAuth({} as never).options.emailAndPassword?.requireEmailVerification).toBe(true);
  });
});

describe('testing:readOutbox', () => {
  test("rows for other addresses written after an address's own still return it", async () => {
    const t = setup();
    await t.run(async (ctx) => {
      await ctx.db.insert('testEmailOutbox', {
        kind: 'verify-email',
        to: EMAIL,
        url: 'http://localhost:4000/verify-email#mine',
        createdAt: Date.now(),
      });
      for (let i = 0; i < 150; i++) {
        await ctx.db.insert('testEmailOutbox', {
          kind: 'verify-email',
          to: `other${i}@example.com`,
          url: `http://localhost:4000/verify-email#other${i}`,
          createdAt: Date.now(),
        });
      }
    });
    const rows = await t.query(internal.testing.readOutbox, { to: EMAIL, kind: 'verify-email' });
    expect(rows.map((row) => row.url)).toEqual(['http://localhost:4000/verify-email#mine']);
  });

  test("reads an address's rows newest first", async () => {
    const t = setup();
    await t.run(async (ctx) => {
      for (const name of ['first', 'second']) {
        await ctx.db.insert('testEmailOutbox', {
          kind: 'verify-email',
          to: EMAIL,
          url: `http://localhost:4000/verify-email#${name}`,
          createdAt: Date.now(),
        });
      }
    });
    const rows = await t.query(internal.testing.readOutbox, { to: EMAIL });
    expect(rows.map((row) => row.url)).toEqual([
      'http://localhost:4000/verify-email#second',
      'http://localhost:4000/verify-email#first',
    ]);
  });
});
