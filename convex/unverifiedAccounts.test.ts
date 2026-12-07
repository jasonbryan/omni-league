/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import resendTest from '@convex-dev/resend/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { components, internal } from './_generated/api';
import { createAuth } from './auth';
import { recipientHash } from './lib/authEmail';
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
// A marker value: a test fails if it shows up in a log line.
const EMAIL = 'marker-squatted-5b1e@example.com';
const OTHER_EMAIL = 'theo.lindqvist@example.com';
const PASSWORD = 'sandbar sunset spike 2026';
const START = Date.parse('2026-12-07T12:00:00Z');

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  resendTest.register(t, 'resend');
  return t;
}
type T = ReturnType<typeof setup>;

type Provider = 'credential' | 'google';

/** Creates the account through Better Auth's adapter, so the component's triggers run. */
async function createAccount(
  t: T,
  { emailVerified, provider }: { emailVerified: boolean; provider: Provider },
): Promise<string> {
  return t.run(async (ctx) => {
    const { internalAdapter } = await createAuth(ctx).$context;
    const user = { name: 'Maya Okafor', email: EMAIL, emailVerified };
    if (provider === 'google') {
      const created = await internalAdapter.createOAuthUser(user, {
        providerId: 'google',
        accountId: 'google-sub-1',
      });
      return created.user.id;
    }
    const created = await internalAdapter.createUser(user, { method: 'email-password' });
    await internalAdapter.createAccount({
      userId: created.id,
      providerId: 'credential',
      accountId: created.id,
      password: 'not-a-real-hash',
    });
    return created.id;
  });
}

async function addGoogleAccount(t: T, authUserId: string): Promise<void> {
  await t.run(async (ctx) => {
    const { internalAdapter } = await createAuth(ctx).$context;
    await internalAdapter.createAccount({
      userId: authUserId,
      providerId: 'google',
      accountId: 'google-sub-2',
    });
  });
}

async function addSessionAndSends(t: T, authUserId: string): Promise<void> {
  await t.run(async (ctx) => {
    const now = Date.now();
    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: 'session',
        data: {
          userId: authUserId,
          token: 'session-token-1',
          expiresAt: now + 60_000,
          createdAt: now,
          updatedAt: now,
        },
      },
    });
    const hash = await recipientHash(EMAIL);
    for (const status of ['queued', 'delivered'] as const) {
      await ctx.db.insert('authEmailSends', {
        kind: 'verify-email',
        recipientHash: hash,
        status,
        countsTowardLimits: true,
        createdAt: now,
      });
    }
  });
}

async function markVerified(t: T, authUserId: string): Promise<void> {
  await t.run((ctx) =>
    ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'user',
        where: [{ field: '_id', value: authUserId }],
        update: { emailVerified: true },
      },
    }),
  );
}

async function addVerificationRow(t: T, authUserId: string): Promise<void> {
  await t.run(async (ctx) => {
    const now = Date.now();
    await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: 'verification',
        data: {
          identifier: 'reset-password:reset-token-1',
          value: authUserId,
          expiresAt: now + 60 * 60 * 1000,
          createdAt: now,
          updatedAt: now,
        },
      },
    });
  });
}

async function countRows(
  t: T,
  model: 'user' | 'session' | 'account' | 'verification',
): Promise<number> {
  return t.run(async (ctx) => {
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model,
      paginationOpts: { numItems: 100, cursor: null },
    })) as { page: unknown[] };
    return page.length;
  });
}

async function stored(t: T) {
  return {
    authUsers: await countRows(t, 'user'),
    sessions: await countRows(t, 'session'),
    accounts: await countRows(t, 'account'),
    users: await t.run(async (ctx) => (await ctx.db.query('users').collect()).length),
    sends: await t.run(async (ctx) => (await ctx.db.query('authEmailSends').collect()).length),
  };
}

const NOTHING_STORED = { authUsers: 0, sessions: 0, accounts: 0, users: 0, sends: 0 };

function removalJobs(t: T) {
  return t.run(async (ctx) =>
    (await ctx.db.system.query('_scheduled_functions').collect()).filter((job) =>
      job.name.includes('removeIfUnverified'),
    ),
  );
}

function runJob(t: T, authUserId: string) {
  return t.mutation(internal.unverifiedAccounts.removeIfUnverified, { authUserId });
}

beforeEach(() => {
  vi.stubEnv('CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('SITE_URL', SITE_URL);
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-only-secret-0123456789abcdef0123456789');
  vi.stubEnv('IS_TEST', undefined);
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', undefined);
  vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('scheduling on create', () => {
  test('an unverified password account gets one removal job 7 days later', async () => {
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    const jobs = await removalJobs(t);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.scheduledTime).toBe(START + UNVERIFIED_ACCOUNT_LIFETIME_MS);
    expect(jobs[0]?.args).toEqual([{ authUserId }]);
  });

  test('a Google account created verified gets no job', async () => {
    const t = setup();
    await createAccount(t, { emailVerified: true, provider: 'google' });
    expect(await removalJobs(t)).toEqual([]);
  });

  test('a Google account created unverified gets a job, since the trigger cannot see the provider', async () => {
    const t = setup();
    await createAccount(t, { emailVerified: false, provider: 'google' });
    expect(await removalJobs(t)).toHaveLength(1);
  });

  test.each([
    ['off', 'true'],
    ['invalid', 'false'],
  ])('sending %s schedules nothing', async (_, value) => {
    vi.stubEnv('AUTH_EMAIL_DISABLED', value);
    const t = setup();
    await createAccount(t, { emailVerified: false, provider: 'credential' });
    expect(await removalJobs(t)).toEqual([]);
  });

  test('a paused day still schedules, since only the mode is read', async () => {
    vi.stubEnv('EMAIL_DAILY_LIMIT', '1');
    const t = setup();
    await t.run((ctx) =>
      ctx.db.insert('authEmailDailyCounts', { utcDate: '2026-12-07', count: 1 }),
    );
    await createAccount(t, { emailVerified: false, provider: 'credential' });
    expect(await removalJobs(t)).toHaveLength(1);
  });
});

describe('the removal job', () => {
  test('removes a still-unverified password account with its sessions, accounts, users row, and sends', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    await addSessionAndSends(t, authUserId);
    expect(await stored(t)).toEqual({ authUsers: 1, sessions: 1, accounts: 1, users: 1, sends: 2 });

    vi.advanceTimersByTime(UNVERIFIED_ACCOUNT_LIFETIME_MS - 1);
    await t.finishInProgressScheduledFunctions();
    expect((await stored(t)).authUsers).toBe(1);

    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    expect(await stored(t)).toEqual(NOTHING_STORED);
    expect((await removalJobs(t))[0]?.state.kind).toBe('success');
  });

  test('leaves the verification rows of a removed account', async () => {
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    await addVerificationRow(t, authUserId);
    await runJob(t, authUserId);
    expect((await stored(t)).authUsers).toBe(0);
    expect(await countRows(t, 'verification')).toBe(1);
  });

  test('spares an account verified a moment before the scheduled job runs', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    vi.advanceTimersByTime(UNVERIFIED_ACCOUNT_LIFETIME_MS - 1);
    await markVerified(t, authUserId);
    const before = await stored(t);

    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    expect(await stored(t)).toEqual(before);
    expect((await removalJobs(t))[0]?.state.kind).toBe('success');
  });

  test("removes only its own account, leaving another user's rows and sends", async () => {
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    const other = await t.run(async (ctx) => {
      const { internalAdapter } = await createAuth(ctx).$context;
      const created = await internalAdapter.createUser(
        { name: 'Theo Lindqvist', email: OTHER_EMAIL, emailVerified: false },
        { method: 'email-password' },
      );
      await internalAdapter.createAccount({
        userId: created.id,
        providerId: 'credential',
        accountId: created.id,
        password: 'not-a-real-hash',
      });
      await ctx.db.insert('authEmailSends', {
        kind: 'verify-email',
        recipientHash: await recipientHash(OTHER_EMAIL),
        status: 'queued',
        countsTowardLimits: true,
        createdAt: Date.now(),
      });
      return created.id;
    });
    await addSessionAndSends(t, authUserId);

    await runJob(t, authUserId);
    expect(await stored(t)).toEqual({ authUsers: 1, sessions: 0, accounts: 1, users: 1, sends: 1 });
    const users = await t.run((ctx) => ctx.db.query('users').collect());
    expect(users.map((user) => user.authUserId)).toEqual([other]);
  });

  test('logs one line with no address or id', async () => {
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    const log = vi.spyOn(console, 'log');
    await runJob(t, authUserId);
    expect(log).toHaveBeenCalledExactlyOnceWith('unverified_account_removed');
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain(EMAIL);
    expect(logged).not.toContain(authUserId);
  });

  test('spares an account verified before it runs, and does not throw', async () => {
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    await markVerified(t, authUserId);
    const before = await stored(t);
    await expect(runJob(t, authUserId)).resolves.toBeNull();
    expect(await stored(t)).toEqual(before);
  });

  test.each([
    ['a Google account only', 'google'],
    ['a password and a Google account', 'credential'],
  ] as const)('spares an unverified user with %s', async (_, provider) => {
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider });
    if (provider === 'credential') await addGoogleAccount(t, authUserId);
    const before = await stored(t);
    await runJob(t, authUserId);
    expect(await stored(t)).toEqual(before);
  });

  test('does nothing and does not throw when the account is already gone', async () => {
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    await t.run(async (ctx) => {
      const { internalAdapter } = await createAuth(ctx).$context;
      await internalAdapter.deleteUser(authUserId);
    });
    const log = vi.spyOn(console, 'log');
    await expect(runJob(t, authUserId)).resolves.toBeNull();
    expect(log).not.toHaveBeenCalledWith('unverified_account_removed');
  });

  test.each([
    ['sending is off', 'AUTH_EMAIL_DISABLED', 'true'],
    ['sending is invalid', 'AUTH_EMAIL_DISABLED', 'false'],
    ['IS_TEST is set', 'IS_TEST', 'true'],
  ])('deletes nothing when %s at run time', async (_, name, value) => {
    const t = setup();
    const authUserId = await createAccount(t, { emailVerified: false, provider: 'credential' });
    const before = await stored(t);
    vi.stubEnv(name, value);
    await expect(runJob(t, authUserId)).resolves.toBeNull();
    expect(await stored(t)).toEqual(before);
  });
});

async function post(t: T, path: string, body: unknown, address: string) {
  const response = await t.fetch(`/api/auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: SITE_URL, 'cf-connecting-ip': address },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    json: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
  };
}

const signUp = (t: T, address: string) =>
  post(
    t,
    'sign-up/email',
    { name: 'Maya Okafor', email: EMAIL, password: PASSWORD, adultConfirmed: true },
    address,
  );

async function authUserId(t: T): Promise<string | null> {
  const user = (await t.run((ctx) =>
    ctx.runQuery(components.betterAuth.adapter.findOne, {
      model: 'user',
      where: [{ field: 'email', value: EMAIL }],
    }),
  )) as { _id: string } | null;
  return user?._id ?? null;
}

const outbox = (t: T) => t.run((ctx) => ctx.db.query('testEmailOutbox').collect());

describe('sign-up through Better Auth', () => {
  beforeEach(() => {
    vi.stubEnv('IS_TEST', 'true');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('0018A45C4D1DEF81644B54AB7F969B88D65:0'))),
    );
  });

  test(
    'a password sign-up schedules the job, and an account verified by its link survives it',
    async () => {
      const t = setup();
      expect((await signUp(t, '10.0.0.1')).status).toBe(200);
      const id = await authUserId(t);
      expect(await removalJobs(t)).toEqual([
        expect.objectContaining({ args: [{ authUserId: id }] }),
      ]);

      const token = new URL((await outbox(t))[0]?.url ?? '').hash.slice(1);
      const verified = await t.fetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`, {
        headers: { origin: SITE_URL, 'cf-connecting-ip': '10.0.0.2' },
      });
      expect(verified.status).toBe(200);

      vi.stubEnv('IS_TEST', undefined);
      vi.setSystemTime(START + UNVERIFIED_ACCOUNT_LIFETIME_MS);
      await runJob(t, id ?? '');
      expect(await authUserId(t)).toBe(id);
    },
    TIMEOUT,
  );

  test(
    'a sign-up for a freed address creates a new account and queues a verification email',
    async () => {
      const t = setup();
      expect((await signUp(t, '10.0.0.3')).status).toBe(200);
      const first = await authUserId(t);

      vi.stubEnv('IS_TEST', undefined);
      vi.setSystemTime(START + UNVERIFIED_ACCOUNT_LIFETIME_MS);
      await runJob(t, first ?? '');
      expect(await authUserId(t)).toBeNull();
      vi.stubEnv('IS_TEST', 'true');

      const again = await signUp(t, '10.0.0.4');
      expect(again.status).toBe(200);
      const second = await authUserId(t);
      expect(second).not.toBeNull();
      expect(second).not.toBe(first);
      expect((again.json['user'] as { id?: string } | undefined)?.id).toBe(second);
      expect((await outbox(t)).filter((row) => row.to === EMAIL)).toHaveLength(2);
      const users = await t.run((ctx) => ctx.db.query('users').collect());
      expect(users.map((user) => user.authUserId)).toEqual([second]);
    },
    TIMEOUT,
  );
});
