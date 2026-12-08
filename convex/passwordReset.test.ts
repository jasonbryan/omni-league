/// <reference types="vite/client" />
// Sending on: AUTH_EMAIL_DISABLED unset. IS_TEST is on unless a test needs the per-IP limit, the
// per-recipient email limits, or the breached-password check, all of which are off under IS_TEST.
import betterAuthTest from '@convex-dev/better-auth/test';
import resendTest from '@convex-dev/resend/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { components, internal } from './_generated/api';
import { PASSWORD_COMPROMISED_MESSAGE, createAuth } from './auth';
import { recipientHash } from './lib/authEmail';
import { FREE_FAILURES, HARD_LIMIT, throttleKey } from './lib/signInThrottle';
import { UNVERIFIED_ACCOUNT_LIFETIME_MS } from './lib/unverifiedAccounts';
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
const UNKNOWN = 'nobody.here@example.com';
const PASSWORD = 'sandbar sunset spike 2026';
const NEW_PASSWORD = 'harbor lights volley 2027';
const OTHER_PASSWORD = 'another phrase entirely here';
const START = new Date('2026-12-06T12:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MANY_RESET_ROWS = 1000;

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

async function getSession(t: T, cookie: string): Promise<Answer> {
  const response = await t.fetch('/api/auth/get-session', {
    headers: { origin: SITE_URL, 'cf-connecting-ip': freshAddress(), cookie },
  });
  return answerOf(response);
}

const signUp = (t: T, email = EMAIL) =>
  post(t, 'sign-up/email', {
    name: 'Maya Okafor',
    email,
    password: PASSWORD,
    adultConfirmed: true,
  });

const signIn = (t: T, email: string, password: string) =>
  post(t, 'sign-in/email', { email, password });

const requestReset = (
  t: T,
  email: string,
  { redirectTo, address }: { redirectTo?: string; address?: string } = {},
) =>
  post(
    t,
    'request-password-reset',
    { email, ...(redirectTo === undefined ? {} : { redirectTo }) },
    address === undefined ? {} : { address },
  );

const resetPassword = (t: T, token: string, newPassword = NEW_PASSWORD) =>
  post(t, 'reset-password', { token, newPassword });

const resetPasswordFromQuery = (t: T, token: string, { bodyToken }: { bodyToken?: string } = {}) =>
  post(t, `reset-password?token=${encodeURIComponent(token)}`, {
    newPassword: OTHER_PASSWORD,
    ...(bodyToken === undefined ? {} : { token: bodyToken }),
  });

function sessionCookie(headers: Headers): string {
  const raw = `${headers.get('set-cookie') ?? ''}; ${headers.get('set-better-auth-cookie') ?? ''}`;
  const cookie = /better-auth\.session_token=[^;]+/.exec(raw)?.[0];
  if (!cookie) throw new Error('the answer set no session cookie');
  return cookie;
}

function outbox(t: T) {
  return t.run((ctx) => ctx.db.query('testEmailOutbox').collect());
}

async function resetLinks(t: T, email: string): Promise<string[]> {
  return (await outbox(t))
    .filter((row) => row.to === email && row.kind === 'reset-password')
    .map((row) => row.url);
}

async function latestResetToken(t: T, email: string): Promise<string> {
  const latest = (await resetLinks(t, email)).at(-1);
  if (!latest) throw new Error(`no reset link was queued for ${email}`);
  return new URL(latest).hash.slice(1);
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

async function accountsOf(t: T, userId: string): Promise<string[]> {
  return t.run(async (ctx) => {
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: 'account',
      where: [{ field: 'userId', value: userId }],
      paginationOpts: { numItems: 10, cursor: null },
    })) as { page: { providerId: string }[] };
    return page.map((account) => account.providerId).sort();
  });
}

async function sessionsOf(t: T, userId: string): Promise<number> {
  return t.run(async (ctx) => {
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: 'session',
      where: [{ field: 'userId', value: userId }],
      paginationOpts: { numItems: 100, cursor: null },
    })) as { page: unknown[] };
    return page.length;
  });
}

async function setVerified(t: T, email: string, emailVerified: boolean): Promise<void> {
  await t.run((ctx) =>
    ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: 'email', value: email }],
        update: { emailVerified },
      },
    }),
  );
}

const markVerified = (t: T, email: string) => setVerified(t, email, true);

async function insertResetRows(
  t: T,
  { tokenPrefix, authUserId }: { tokenPrefix: string; authUserId: string },
): Promise<void> {
  await t.run(async (ctx) => {
    const now = Date.now();
    for (let n = 0; n < MANY_RESET_ROWS; n += 1) {
      await ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: 'verification',
          data: {
            identifier: `reset-password:${tokenPrefix}${String(n).padStart(4, '0')}`,
            value: authUserId,
            expiresAt: now + HOUR,
            createdAt: now,
            updatedAt: now,
          },
        },
      } as never);
    }
  });
}

async function resetRowIdentifiers(t: T): Promise<string[]> {
  return t.run(async (ctx) => {
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: 'verification',
      where: [
        { field: 'identifier', operator: 'gte', value: 'reset-password:' },
        // ';' follows ':', so the range is exactly the identifiers that start with the prefix.
        { field: 'identifier', operator: 'lt', value: 'reset-password;' },
      ],
      paginationOpts: { numItems: MANY_RESET_ROWS * 3, cursor: null },
    })) as { page: { identifier: string }[] };
    return page.map((row) => row.identifier).sort();
  });
}

async function resetEffects(t: T, userId: string) {
  const [user, sessions] = [await authUser(t, EMAIL), await sessionsOf(t, userId)];
  const key = await throttleKey(EMAIL);
  return t.run(async (ctx) => {
    const credential = (await ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: 'account',
      where: [
        { field: 'userId', value: userId },
        { field: 'providerId', value: 'credential' },
      ],
    })) as { password?: string } | null;
    const throttle = await ctx.db
      .query('signInFailures')
      .withIndex('by_email', (q) => q.eq('email', key))
      .unique();
    const row = await ctx.db
      .query('users')
      .withIndex('by_authUserId', (q) => q.eq('authUserId', userId))
      .unique();
    return {
      password: credential?.password,
      sessions,
      throttle: throttle && { failures: throttle.failures, blockedUntil: throttle.blockedUntil },
      emailVerified: user?.emailVerified,
      changedAt: row?.passwordChangedAt,
    };
  });
}

/** A user and account made directly, so no sign-up email counts toward the address's limits. */
async function createUser(
  t: T,
  {
    email,
    providerId,
    emailVerified,
  }: { email: string; providerId: string; emailVerified: boolean },
): Promise<string> {
  return t.run(async (ctx) => {
    const now = Date.now();
    const user = (await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: 'user',
        data: { name: 'Maya', email, emailVerified, createdAt: now, updatedAt: now },
      },
    })) as { _id: string };
    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: 'account',
        data: {
          userId: user._id,
          providerId,
          accountId: `${providerId}-${user._id}`,
          createdAt: now,
          updatedAt: now,
        },
      },
    });
    return user._id;
  });
}

async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function rangeResponse(lines = '0018A45C4D1DEF81644B54AB7F969B88D65:0'): Response {
  return new Response(lines, { status: 200 });
}

function useSender(): void {
  vi.stubEnv('IS_TEST', undefined);
  vi.stubEnv('RESEND_API_KEY', 're_sentinel_key_5d2a');
  vi.stubEnv('EMAIL_FROM', 'Omni League <no-reply@mail.example.com>');
}

async function sendStatuses(t: T): Promise<string[]> {
  return t.run(async (ctx) =>
    (await ctx.db.query('authEmailSends').collect())
      .filter((row) => row.kind === 'reset-password')
      .map((row) => row.status),
  );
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

describe('POST /request-password-reset with sending on', () => {
  test(
    'known, unverified, Google-only, and unknown addresses get the same status and body; only accounts get a link',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      await signUp(t, OTHER);
      await createUser(t, {
        email: 'google.only@example.com',
        providerId: 'google',
        emailVerified: true,
      });

      const answers = [
        await requestReset(t, EMAIL),
        await requestReset(t, OTHER),
        await requestReset(t, 'google.only@example.com'),
        await requestReset(t, UNKNOWN),
      ];
      for (const answer of answers) {
        expect(answer.status).toBe(200);
        expect(answer.json).toEqual(answers[0]?.json);
      }
      expect(await resetLinks(t, EMAIL)).toHaveLength(1);
      expect(await resetLinks(t, OTHER)).toHaveLength(1);
      expect(await resetLinks(t, 'google.only@example.com')).toHaveLength(1);
      expect(await resetLinks(t, UNKNOWN)).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    'the link opens the app page with returnTo in the query and the token only in the fragment',
    async () => {
      const t = setup();
      await signUp(t);
      await requestReset(t, EMAIL, { redirectTo: '/invites/accept' });
      const [url] = await resetLinks(t, EMAIL);
      const link = new URL(url ?? '');
      expect(link.origin).toBe(SITE_URL);
      expect(link.pathname).toBe('/reset-password');
      expect(link.search).toBe('?returnTo=%2Finvites%2Faccept');
      expect(link.hash).toMatch(/^#[A-Za-z0-9]{24}$/);
      expect(url).not.toContain('token=');
      expect(url).not.toContain('127.0.0.1:3211');
      const identifiers = await t.run(async (ctx) => {
        const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
          model: 'verification',
          paginationOpts: { numItems: 10, cursor: null },
        })) as { page: { identifier: string }[] };
        return page.map((row) => row.identifier);
      });
      expect(identifiers).toContain(`reset-password:${link.hash.slice(1)}`);
    },
    TIMEOUT,
  );

  test(
    'a redirectTo on another origin gets 403 and queues nothing',
    async () => {
      const t = setup();
      await signUp(t);
      const { status } = await requestReset(t, EMAIL, { redirectTo: 'https://evil.example/app' });
      expect(status).toBe(403);
      expect(await resetLinks(t, EMAIL)).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    'a request refused by the per-recipient limit or a suppression gets the same answer and no send',
    async () => {
      useSender();
      const t = setup();
      await createUser(t, { email: EMAIL, providerId: 'credential', emailVerified: true });
      await createUser(t, { email: OTHER, providerId: 'credential', emailVerified: true });
      await t.run(async (ctx) => {
        await ctx.db.insert('authEmailSuppressions', {
          recipientHash: await recipientHash(OTHER),
          reason: 'bounced',
          createdAt: Date.now(),
        });
      });
      const unknown = await requestReset(t, UNKNOWN);

      const first = await requestReset(t, EMAIL);
      const limited = await requestReset(t, EMAIL);
      const suppressed = await requestReset(t, OTHER);
      for (const answer of [first, limited, suppressed]) {
        expect(answer.status).toBe(unknown.status);
        expect(answer.json).toEqual(unknown.json);
      }
      expect(await sendStatuses(t)).toEqual(['queued', 'skipped_limited', 'skipped_suppressed']);
    },
    TIMEOUT,
  );

  test(
    'a sixth request for one address in a day is refused with the same answer',
    async () => {
      useSender();
      const t = setup();
      await createUser(t, { email: EMAIL, providerId: 'credential', emailVerified: true });
      const answers: Answer[] = [];
      for (let i = 0; i < 6; i++) {
        vi.setSystemTime(new Date(START.getTime() + i * 2 * MINUTE));
        answers.push(await requestReset(t, EMAIL));
      }
      for (const answer of answers)
        expect(answer).toMatchObject({ status: 200, json: answers[0]?.json });
      expect(await sendStatuses(t)).toEqual([
        'queued',
        'queued',
        'queued',
        'queued',
        'queued',
        'skipped_limited',
      ]);
    },
    TIMEOUT,
  );
});

describe('per-IP rule for /request-password-reset', () => {
  test('is 5 an hour, before the catch-all', () => {
    const rules = createAuth({} as never).options.rateLimit?.customRules ?? {};
    const keys = Object.keys(rules);
    expect(rules['/request-password-reset']).toEqual({ window: 3600, max: 5 });
    expect(keys.indexOf('/request-password-reset')).toBeLessThan(keys.indexOf('/**'));
    expect(keys.at(-1)).toBe('/**');
  });

  test(
    'the 6th request from one address is refused with a code-less 429, still 59 minutes after the first',
    async () => {
      vi.stubEnv('IS_TEST', undefined);
      const t = setup();
      const address = freshAddress();
      for (let i = 0; i < 5; i++) {
        expect((await requestReset(t, `player${i}@example.com`, { address })).status).toBe(200);
      }
      const refused = await requestReset(t, 'player5@example.com', { address });
      expect(refused.status).toBe(429);
      expect(refused.json['code']).toBeUndefined();
      vi.setSystemTime(new Date(START.getTime() + 59 * MINUTE));
      const late = await requestReset(t, 'player6@example.com', { address });
      expect(late.status).toBe(429);
      const keys = await t.run(async (ctx) =>
        (await ctx.db.query('ipRateLimits').collect()).map((row) => row.key),
      );
      expect(keys.some((key) => key.includes('/request-password-reset'))).toBe(true);
    },
    TIMEOUT,
  );
});

describe('POST /reset-password', () => {
  test(
    'sets the new password once; the same link then answers INVALID_TOKEN',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      await requestReset(t, EMAIL);
      const token = await latestResetToken(t, EMAIL);

      const { status, json } = await resetPassword(t, token);
      expect(status, JSON.stringify(json)).toBe(200);
      expect((await signIn(t, EMAIL, PASSWORD)).status).toBe(401);
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);

      const again = await resetPassword(t, token, 'another phrase entirely here');
      expect(again.status).toBe(400);
      expect(again.json['code']).toBe('INVALID_TOKEN');
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'a link over 1 hour old answers INVALID_TOKEN; one just under still works',
    async () => {
      const t = setup();
      await signUp(t);
      await signUp(t, OTHER);
      await requestReset(t, EMAIL);
      await requestReset(t, OTHER);
      const expired = await latestResetToken(t, EMAIL);
      const fresh = await latestResetToken(t, OTHER);

      vi.setSystemTime(new Date(START.getTime() + HOUR - 5000));
      expect((await resetPassword(t, fresh)).status).toBe(200);
      vi.setSystemTime(new Date(START.getTime() + HOUR + 1000));
      const { status, json } = await resetPassword(t, expired);
      expect(status).toBe(400);
      expect(json['code']).toBe('INVALID_TOKEN');
    },
    TIMEOUT,
  );

  test.each([
    ['14 characters', 'a'.repeat(14), 'PASSWORD_TOO_SHORT'],
    ['129 characters', 'a'.repeat(129), 'PASSWORD_TOO_LONG'],
  ])(
    'a new password of %s is refused and the link still works',
    async (_, password, code) => {
      const t = setup();
      await signUp(t);
      await requestReset(t, EMAIL);
      const token = await latestResetToken(t, EMAIL);
      const { status, json } = await resetPassword(t, token, password);
      expect(status).toBe(400);
      expect(json['code']).toBe(code);
      expect((await resetPassword(t, token)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'a breached password is refused with the sign-up message and the link still works',
    async () => {
      const t = setup();
      await signUp(t);
      await requestReset(t, EMAIL);
      const token = await latestResetToken(t, EMAIL);
      vi.stubEnv('IS_TEST', undefined);
      const breached = 'correct horse battery staple';
      const hash = await sha1Hex(breached);
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(rangeResponse(`${hash.slice(5)}:42`))),
      );

      const { status, json } = await resetPassword(t, token, breached);
      expect(status).toBe(400);
      expect(json['code']).toBe('PASSWORD_COMPROMISED');
      expect(json['message']).toBe(PASSWORD_COMPROMISED_MESSAGE);
      expect((await resetPassword(t, token)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    "clears the address's sign-in throttle, including the hard limit",
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      const key = await throttleKey(EMAIL);
      await t.run((ctx) =>
        ctx.db.insert('signInFailures', {
          email: key,
          failures: HARD_LIMIT,
          blockedUntil: Date.now() + HOUR,
        }),
      );
      const locked = await signIn(t, EMAIL, PASSWORD);
      expect(locked.json['code']).toBe('SIGN_IN_LOCKED');

      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);
      const rows = await t.run((ctx) => ctx.db.query('signInFailures').collect());
      expect(rows.filter((row) => row.email === key)).toEqual([]);
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    "deletes every session of the user, and no other user's",
    async () => {
      const t = setup();
      await signUp(t);
      await signUp(t, OTHER);
      await markVerified(t, EMAIL);
      await markVerified(t, OTHER);
      const cookie = sessionCookie((await signIn(t, EMAIL, PASSWORD)).headers);
      await signIn(t, EMAIL, PASSWORD);
      const otherCookie = sessionCookie((await signIn(t, OTHER, PASSWORD)).headers);
      const user = await authUser(t, EMAIL);
      expect(await sessionsOf(t, user?._id ?? '')).toBe(2);

      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);
      expect(await sessionsOf(t, user?._id ?? '')).toBe(0);
      expect((await getSession(t, cookie)).json).toBeNull();
      const other = await getSession(t, otherCookie);
      expect((other.json['user'] as { email?: string } | undefined)?.email).toBe(OTHER);
    },
    TIMEOUT,
  );

  test(
    'a Google-only account gains a password account and stays verified, and keeps its Google account',
    async () => {
      const t = setup();
      const userId = await createUser(t, {
        email: EMAIL,
        providerId: 'google',
        emailVerified: true,
      });
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(401);

      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);
      expect(await accountsOf(t, userId)).toEqual(['credential', 'google']);
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: true });
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'an unverified password account is marked verified and can then sign in',
    async () => {
      const t = setup();
      await signUp(t);
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: false });
      expect((await signIn(t, EMAIL, PASSWORD)).json['code']).toBe('EMAIL_NOT_VERIFIED');

      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);
      expect(await authUser(t, EMAIL)).toMatchObject({ emailVerified: true });
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test('is configured to revoke sessions and to expire links after 1 hour', () => {
    const options = createAuth({} as never).options.emailAndPassword;
    expect(options?.revokeSessionsOnPasswordReset).toBe(true);
    expect(options?.resetPasswordTokenExpiresIn).toBe(3600);
  });

  test(
    'a token that is not a string goes on to the endpoint, which refuses the body',
    async () => {
      const t = setup();
      const { status, json } = await post(t, 'reset-password', {
        token: 42,
        newPassword: NEW_PASSWORD,
      });
      expect(status).toBe(400);
      expect(json['code']).toBe('VALIDATION_ERROR');
    },
    TIMEOUT,
  );
});

describe('after a completed reset', () => {
  test(
    "the user's earlier link answers as a used link does, with the token in the body, the query, or the query under an empty body token",
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      await requestReset(t, EMAIL);
      const earlier = await latestResetToken(t, EMAIL);
      await requestReset(t, EMAIL);
      const later = await latestResetToken(t, EMAIL);
      expect(later).not.toBe(earlier);

      expect((await resetPassword(t, later)).status).toBe(200);
      const used = await resetPassword(t, later, OTHER_PASSWORD);
      expect(used).toMatchObject({ status: 400, json: { code: 'INVALID_TOKEN' } });
      const answers = [
        await resetPassword(t, earlier, OTHER_PASSWORD),
        await resetPasswordFromQuery(t, earlier),
        await resetPasswordFromQuery(t, earlier, { bodyToken: '' }),
      ];
      for (const answer of answers) {
        expect(answer.status).toBe(used.status);
        expect(answer.json).toEqual(used.json);
      }
      expect((await signIn(t, EMAIL, OTHER_PASSWORD)).status).toBe(401);
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'an earlier link is refused behind 1000 unexpired reset rows of another user that sort first',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      await requestReset(t, EMAIL);
      const earlier = await latestResetToken(t, EMAIL);
      await requestReset(t, EMAIL);
      const later = await latestResetToken(t, EMAIL);
      // Tokens are alphanumeric, so '!' sorts these before both of the user's links.
      await insertResetRows(t, { tokenPrefix: '!', authUserId: 'another-user' });

      expect((await resetPassword(t, later)).status).toBe(200);
      const { status, json } = await resetPassword(t, earlier, OTHER_PASSWORD);
      expect(status).toBe(400);
      expect(json['code']).toBe('INVALID_TOKEN');
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    "with 1000 unexpired reset rows of the user's own, the reset completes, deletes none of them, and the first and last are refused",
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      const userId = (await authUser(t, EMAIL))?._id ?? '';
      await insertResetRows(t, { tokenPrefix: 'own', authUserId: userId });
      await requestReset(t, EMAIL);
      const later = await latestResetToken(t, EMAIL);

      expect((await resetPassword(t, later)).status).toBe(200);
      const own = (await resetRowIdentifiers(t)).filter((id) =>
        id.startsWith('reset-password:own'),
      );
      expect(own).toHaveLength(MANY_RESET_ROWS);
      for (const identifier of [own[0], own.at(-1)]) {
        const token = (identifier ?? '').slice('reset-password:'.length);
        const { status, json } = await resetPassword(t, token, OTHER_PASSWORD);
        expect(status).toBe(400);
        expect(json['code']).toBe('INVALID_TOKEN');
      }
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'a refused link leaves the password, sessions, throttle row, emailVerified, and passwordChangedAt as they were',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      const userId = (await authUser(t, EMAIL))?._id ?? '';
      await requestReset(t, EMAIL);
      const earlier = await latestResetToken(t, EMAIL);
      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);
      await signIn(t, EMAIL, NEW_PASSWORD);
      const key = await throttleKey(EMAIL);
      await t.run((ctx) =>
        ctx.db.insert('signInFailures', { email: key, failures: 2, blockedUntil: 0 }),
      );
      // Unverified again, so a completed reset would show by setting it back.
      await setVerified(t, EMAIL, false);
      const before = await resetEffects(t, userId);
      expect(before.changedAt).toBeGreaterThanOrEqual(START.getTime());
      expect(before.sessions).toBe(1);

      vi.setSystemTime(new Date(START.getTime() + MINUTE));
      const { status, json } = await resetPassword(t, earlier, OTHER_PASSWORD);
      expect(status).toBe(400);
      expect(json['code']).toBe('INVALID_TOKEN');
      expect(await resetEffects(t, userId)).toEqual(before);
    },
    TIMEOUT,
  );

  test(
    'a link the user requests after the reset sets a password',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);

      vi.setSystemTime(new Date(START.getTime() + MINUTE));
      await requestReset(t, EMAIL);
      const after = await latestResetToken(t, EMAIL);
      expect((await resetPassword(t, after, OTHER_PASSWORD)).status).toBe(200);
      expect((await signIn(t, EMAIL, OTHER_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    "another user's link created before the reset still sets that user's password",
    async () => {
      const t = setup();
      await signUp(t);
      await signUp(t, OTHER);
      await requestReset(t, OTHER);
      const theirs = await latestResetToken(t, OTHER);
      vi.setSystemTime(new Date(START.getTime() + MINUTE));
      await requestReset(t, EMAIL);

      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);
      expect((await resetPassword(t, theirs)).status).toBe(200);
      expect((await signIn(t, OTHER, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'a link created a minute before the reset is refused',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      await requestReset(t, EMAIL);
      const earlier = await latestResetToken(t, EMAIL);
      vi.setSystemTime(new Date(START.getTime() + MINUTE));
      await requestReset(t, EMAIL);
      const later = await latestResetToken(t, EMAIL);
      vi.setSystemTime(new Date(START.getTime() + 2 * MINUTE));

      expect((await resetPassword(t, later)).status).toBe(200);
      const { status, json } = await resetPassword(t, earlier, OTHER_PASSWORD);
      expect(status).toBe(400);
      expect(json['code']).toBe('INVALID_TOKEN');
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    "a link created in the reset's millisecond is refused, and one created a millisecond later sets a password",
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      const userId = (await authUser(t, EMAIL))?._id ?? '';
      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);
      const resetAt = await t.query(internal.passwordReset.changedAt, { authUserId: userId });
      if (resetAt === null) throw new Error('the reset recorded no time');

      vi.setSystemTime(new Date(resetAt));
      await requestReset(t, EMAIL);
      const refused = await resetPassword(t, await latestResetToken(t, EMAIL), OTHER_PASSWORD);
      expect(refused).toMatchObject({ status: 400, json: { code: 'INVALID_TOKEN' } });
      vi.setSystemTime(new Date(resetAt + 1));
      await requestReset(t, EMAIL);
      expect(
        (await resetPassword(t, await latestResetToken(t, EMAIL), OTHER_PASSWORD)).status,
      ).toBe(200);
      expect((await signIn(t, EMAIL, OTHER_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test.each([null, 0, false])(
    'a body token of %s beside an earlier link in the query sets no password',
    async (bodyToken) => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      await requestReset(t, EMAIL);
      const earlier = await latestResetToken(t, EMAIL);
      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);

      const { status, json } = await post(
        t,
        `reset-password?token=${encodeURIComponent(earlier)}`,
        { token: bodyToken, newPassword: OTHER_PASSWORD },
      );
      expect(status).toBe(400);
      expect(json['code']).toBe('INVALID_TOKEN');
      expect((await signIn(t, EMAIL, OTHER_PASSWORD)).status).toBe(401);
    },
    TIMEOUT,
  );

  test(
    'a user with no reset yet has no passwordChangedAt and a link sets a password; the reset records its time',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      const userId = (await authUser(t, EMAIL))?._id ?? '';
      const changedAt = () => t.query(internal.passwordReset.changedAt, { authUserId: userId });
      expect(await changedAt()).toBeNull();
      expect(await t.query(internal.passwordReset.changedAt, { authUserId: 'nobody' })).toBeNull();
      await requestReset(t, EMAIL);
      const token = await latestResetToken(t, EMAIL);

      vi.setSystemTime(new Date(START.getTime() + MINUTE));
      expect((await resetPassword(t, token)).status).toBe(200);
      expect(await changedAt()).toBeGreaterThanOrEqual(START.getTime() + MINUTE);
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );
});

describe('sending off', () => {
  beforeEach(() => {
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
  });

  test(
    '/request-password-reset answers 400 RESET_PASSWORD_DISABLED and queues nothing',
    async () => {
      const t = setup();
      await signUp(t);
      const { status, json } = await requestReset(t, EMAIL);
      expect(status).toBe(400);
      expect(json['code']).toBe('RESET_PASSWORD_DISABLED');
      expect(await outbox(t)).toEqual([]);
    },
    TIMEOUT,
  );

  test('has no /request-password-reset per-IP rule', () => {
    const rules = createAuth({} as never).options.rateLimit?.customRules ?? {};
    expect(rules['/request-password-reset']).toBeUndefined();
  });
});

describe('the reset token', () => {
  test(
    'appears in no log line and in no response, through a request, a reset, and a reused link',
    async () => {
      // The real sender path, which logs each queued email; the outbox is written only under IS_TEST.
      useSender();
      const t = setup();
      await createUser(t, { email: EMAIL, providerId: 'credential', emailVerified: true });
      const methods = ['log', 'info', 'warn', 'error', 'debug'] as const;
      const spies = methods.map((method) => vi.spyOn(console, method));

      const requested = await requestReset(t, EMAIL, { redirectTo: '/app' });
      const token = await t.run(async (ctx) => {
        const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
          model: 'verification',
          paginationOpts: { numItems: 10, cursor: null },
        })) as { page: { identifier: string }[] };
        return page[0]?.identifier.replace('reset-password:', '') ?? '';
      });
      expect(token).toMatch(/^[A-Za-z0-9]{24}$/);
      const reset = await resetPassword(t, token);
      const reused = await resetPassword(t, token, 'another phrase entirely here');

      expect(reset.status).toBe(200);
      expect(reused.json['code']).toBe('INVALID_TOKEN');
      for (const answer of [requested, reset, reused]) {
        expect(JSON.stringify(answer.json)).not.toContain(token);
        expect(JSON.stringify([...answer.headers])).not.toContain(token);
      }
      const logged = spies.flatMap((spy) => spy.mock.calls.map((args) => String(args)));
      expect(logged).toContainEqual(
        expect.stringContaining('auth_email_queued kind=reset-password'),
      );
      expect(logged.filter((line) => line.includes(token))).toEqual([]);
    },
    TIMEOUT,
  );

  test(
    'two saves sent at once with the same link change the password once',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      await requestReset(t, EMAIL);
      const token = await latestResetToken(t, EMAIL);

      const answers = await Promise.all([
        resetPassword(t, token, NEW_PASSWORD),
        resetPassword(t, token, 'another phrase entirely here'),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400]);
      const won = answers[0]?.status === 200 ? NEW_PASSWORD : 'another phrase entirely here';
      expect((await signIn(t, EMAIL, won)).status).toBe(200);
    },
    TIMEOUT,
  );
});

describe('the sign-in throttle after a reset', () => {
  test(
    'a row counted from failed sign-ins under another spelling of the address is cleared',
    async () => {
      const t = setup();
      await signUp(t);
      await markVerified(t, EMAIL);
      for (let i = 0; i < FREE_FAILURES; i++) {
        await signIn(t, EMAIL.toUpperCase(), 'not the password at all');
      }
      expect((await signIn(t, EMAIL, PASSWORD)).json['code']).toBe('TOO_MANY_ATTEMPTS');

      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);
      expect(await t.run((ctx) => ctx.db.query('signInFailures').collect())).toEqual([]);
      expect((await signIn(t, EMAIL.toUpperCase(), NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );
});

describe('with the job that removes accounts still unverified after 7 days', () => {
  const REMOVAL_TIME = new Date(START.getTime() + UNVERIFIED_ACCOUNT_LIFETIME_MS);

  // The job deletes nothing under IS_TEST, so it runs with IS_TEST unset.
  async function runRemovalJob(t: T, authUserId: string): Promise<void> {
    vi.stubEnv('IS_TEST', undefined);
    vi.setSystemTime(REMOVAL_TIME);
    await t.mutation(internal.unverifiedAccounts.removeIfUnverified, { authUserId });
    vi.stubEnv('IS_TEST', 'true');
  }

  test(
    'an account reset before the job runs is verified, so the job keeps it',
    async () => {
      const t = setup();
      await signUp(t);
      const id = (await authUser(t, EMAIL))?._id ?? '';
      await requestReset(t, EMAIL);
      expect((await resetPassword(t, await latestResetToken(t, EMAIL))).status).toBe(200);

      await runRemovalJob(t, id);
      expect(await authUser(t, EMAIL)).toMatchObject({ _id: id, emailVerified: true });
      expect((await signIn(t, EMAIL, NEW_PASSWORD)).status).toBe(200);
    },
    TIMEOUT,
  );

  test(
    'a link still in its hour for an account the job removed answers USER_NOT_FOUND and adds no password account',
    async () => {
      const t = setup();
      await signUp(t);
      const id = (await authUser(t, EMAIL))?._id ?? '';
      vi.setSystemTime(new Date(REMOVAL_TIME.getTime() - 10 * MINUTE));
      await requestReset(t, EMAIL);
      const token = await latestResetToken(t, EMAIL);

      await runRemovalJob(t, id);
      expect(await authUser(t, EMAIL)).toBeNull();
      vi.setSystemTime(new Date(REMOVAL_TIME.getTime() + MINUTE));
      const { status, json } = await resetPassword(t, token);
      expect(status).toBe(400);
      expect(json['code']).toBe('USER_NOT_FOUND');
      expect(await accountsOf(t, id)).toEqual([]);
      expect(await authUser(t, EMAIL)).toBeNull();
    },
    TIMEOUT,
  );
});
