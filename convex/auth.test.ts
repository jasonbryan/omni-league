/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, components } from './_generated/api';
import type { GenericCtx } from '@convex-dev/better-auth';
import type { DataModel } from './_generated/dataModel';
import {
  ADULT_CONFIRMATION_REQUIRED,
  NAME_INVALID,
  PASSWORD_COMPROMISED_MESSAGE,
  createAuth,
} from './auth';
import { ORGANIZATIONS_PER_USER } from './lib/organizationLimits';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import schema from './schema';
import { modules } from './test.setup';

const failures = vi.hoisted(() => ({ userRecord: false }));
vi.mock('./lib/users', async (importOriginal) => {
  const original = await importOriginal<typeof import('./lib/users')>();
  return {
    ...original,
    insertUserRecord: async (...args: Parameters<typeof original.insertUserRecord>) => {
      if (failures.userRecord) throw new Error('users row write failed (test)');
      return original.insertUserRecord(...args);
    },
  };
});

const TIMEOUT = 15_000;

const scryptCalls = vi.hoisted(() => ({ count: 0 }));

const CHEAP_SCRYPT_N = 2 ** 4;

// Pure-JavaScript scrypt at the app's cost takes about a quarter of a second a hash, and a test that
// times out cannot cancel the hashing it started, so the cost is cut here; password.test.ts keeps the real one.
vi.mock('@noble/hashes/scrypt.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@noble/hashes/scrypt.js')>();
  return {
    ...actual,
    scryptAsync: (...[password, salt, options]: Parameters<typeof actual.scryptAsync>) => {
      scryptCalls.count += 1;
      return actual.scryptAsync(password, salt, { ...options, N: CHEAP_SCRYPT_N });
    },
  };
});

const SITE_URL = 'http://localhost:4000';
const PREVIEW = 'https://deploy-preview-62--charming-longma-28c00d.netlify.app';
const PASSWORD = 'sandbar sunset spike 2026';

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  return t;
}

type T = ReturnType<typeof setup>;

interface SignUpBody {
  name?: string;
  email?: string;
  password?: string;
  adultConfirmed?: unknown;
}

let addresses = 0;

// The per-IP limit is on here (IS_TEST unset), so each sign-up comes from its own address unless a
// test says otherwise.
function freshAddress(): string {
  addresses += 1;
  return `10.${(addresses >> 16) & 255}.${(addresses >> 8) & 255}.${addresses & 255}`;
}

async function signUp(
  t: T,
  body: SignUpBody,
  {
    origin = SITE_URL,
    address = freshAddress(),
  }: { origin?: string | null; address?: string } = {},
): Promise<{ status: number; json: Record<string, unknown>; headers: Headers }> {
  const response = await t.fetch('/api/auth/sign-up/email', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': address,
      ...(origin === null ? {} : { origin }),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    headers: response.headers,
  };
}

const valid = (email = 'maya.okafor@example.com'): SignUpBody => ({
  name: 'Maya Okafor',
  email,
  password: PASSWORD,
  adultConfirmed: true,
});

function sessionCookieOf(headers: Headers): string {
  const cookie = /better-auth\.session_token=[^;]+/.exec(headers.get('set-cookie') ?? '')?.[0];
  expect(cookie).toBeDefined();
  return cookie ?? '';
}

async function stored(t: T) {
  return t.run(async (ctx) => {
    const all = async (model: 'user' | 'account' | 'session') =>
      (
        (await ctx.runQuery(components.betterAuth.adapter.findMany, {
          model,
          paginationOpts: { numItems: 100, cursor: null },
        })) as { page: Record<string, unknown>[] }
      ).page;
    return {
      authUsers: await all('user'),
      accounts: await all('account'),
      sessions: await all('session'),
      users: await ctx.db.query('users').collect(),
    };
  });
}

async function sha1Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function rangeResponse(breachedSuffix?: string): Response {
  const lines = ['0018A45C4D1DEF81644B54AB7F969B88D65:0', '00D4F6E8FA6EECAD2A3AA415EEC418D38EC:2'];
  if (breachedSuffix) lines.push(`${breachedSuffix}:3730471`);
  return new Response(lines.join('\r\n'), { status: 200 });
}

let pwned: ReturnType<typeof vi.fn<(input: RequestInfo | URL) => Promise<Response>>>;

beforeEach(() => {
  vi.stubEnv('CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('SITE_URL', SITE_URL);
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-only-secret-0123456789abcdef0123456789');
  vi.stubEnv('IS_TEST', undefined);
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', undefined);
  // Sending off: a sign-up signs in at once. emailVerification.test.ts covers sending on.
  vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
  pwned = vi.fn(() => Promise.resolve(rangeResponse()));
  vi.stubGlobal('fetch', pwned);
  failures.userRecord = false;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('sign-up', () => {
  test(
    'creates the auth user and a users row with adultConfirmedAt',
    async () => {
      const t = setup();
      const before = Date.now();
      const { status, json } = await signUp(t, valid());
      expect(status, JSON.stringify(json)).toBe(200);
      expect(json['token']).toEqual(expect.any(String));

      const { authUsers, accounts, users } = await stored(t);
      expect(authUsers).toHaveLength(1);
      const [authUser] = authUsers;
      expect(authUser).toMatchObject({ email: 'maya.okafor@example.com', name: 'Maya Okafor' });
      expect(accounts).toHaveLength(1);
      expect(accounts[0]).toMatchObject({ providerId: 'credential', userId: authUser?.['_id'] });
      expect(accounts[0]?.['password']).toMatch(/^scrypt\$15\$8\$3\$[0-9a-f]{32}\$[0-9a-f]{64}$/);

      expect(users).toHaveLength(1);
      expect(users[0]).toMatchObject({ authUserId: authUser?.['_id'], name: 'Maya Okafor' });
      expect(users[0]?.adultConfirmedAt).toBeGreaterThanOrEqual(before);
      expect(users[0]?.adultConfirmedAt).toBeLessThanOrEqual(Date.now());
    },
    TIMEOUT,
  );

  test.each([
    ['missing', undefined],
    ['false', false],
    ['the string "true"', 'true'],
    ['1', 1],
    ['null', null],
  ])(
    'without the 18+ confirmation (%s), a direct POST is refused and creates nothing',
    async (_, adultConfirmed) => {
      const t = setup();
      const body = { ...valid(), adultConfirmed };
      if (adultConfirmed === undefined) delete body.adultConfirmed;
      const { status, json } = await signUp(t, body);
      expect(status).toBe(400);
      expect(json).toMatchObject(ADULT_CONFIRMATION_REQUIRED);
      expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
      expect(pwned).not.toHaveBeenCalled();
    },
  );

  test(
    'when the user.onCreate trigger throws, no auth user remains',
    async () => {
      const t = setup();
      failures.userRecord = true;
      const { status } = await signUp(t, valid());
      expect(status).toBeGreaterThanOrEqual(400);
      expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });

      failures.userRecord = false;
      expect((await signUp(t, valid())).status).toBe(200);
      expect((await stored(t)).users).toHaveLength(1);
    },
    TIMEOUT,
  );

  test(
    'an existing email gets 422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
    async () => {
      const t = setup();
      expect((await signUp(t, valid())).status).toBe(200);
      const { status, json } = await signUp(t, {
        ...valid('Maya.Okafor@Example.com'),
        password: 'a different long passphrase',
      });
      expect(status).toBe(422);
      expect(json['code']).toBe('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL');
      const { authUsers, users } = await stored(t);
      expect(authUsers).toHaveLength(1);
      expect(users).toHaveLength(1);
    },
    TIMEOUT,
  );

  test.each([
    ['14 characters', 'a'.repeat(14), 'PASSWORD_TOO_SHORT'],
    ['129 characters', 'a'.repeat(129), 'PASSWORD_TOO_LONG'],
  ])('a password of %s is refused (%s)', async (_, password, code) => {
    const t = setup();
    const { status, json } = await signUp(t, { ...valid(), password });
    expect(status).toBe(400);
    expect(json['code']).toBe(code);
    expect((await stored(t)).authUsers).toEqual([]);
  });
});

describe('password hash cost', () => {
  test(
    'sign-up and sign-in hash through the cheap scrypt wrapper',
    async () => {
      const t = setup();
      const beforeSignUp = scryptCalls.count;
      const { status, json } = await signUp(t, valid());
      expect(status, JSON.stringify(json)).toBe(200);
      const afterSignUp = scryptCalls.count;
      expect(afterSignUp).toBeGreaterThan(beforeSignUp);
      const signIn = await t.fetch('/api/auth/sign-in/email', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: SITE_URL,
          'cf-connecting-ip': freshAddress(),
        },
        body: JSON.stringify({ email: 'maya.okafor@example.com', password: PASSWORD }),
      });
      expect(signIn.status).toBe(200);
      expect(scryptCalls.count).toBeGreaterThan(afterSignUp);
    },
    TIMEOUT,
  );
});

describe('trusted origins over HTTP', () => {
  test('without PREVIEW_ORIGIN_PATTERN (production), a preview origin is refused', async () => {
    const t = setup();
    const { status, json } = await signUp(t, valid(), { origin: PREVIEW });
    expect(status).toBe(403);
    expect(json['code']).toBe('INVALID_ORIGIN');
    expect((await stored(t)).authUsers).toEqual([]);
  });

  test(
    'with PREVIEW_ORIGIN_PATTERN set to the constant, a preview origin signs up',
    async () => {
      vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
      const t = setup();
      const { status, headers } = await signUp(t, valid(), { origin: PREVIEW });
      expect(status).toBe(200);
      expect(headers.get('access-control-allow-origin')).toBe(PREVIEW);
      expect((await stored(t)).users).toHaveLength(1);
    },
    TIMEOUT,
  );

  test('with PREVIEW_ORIGIN_PATTERN set, a non-matching origin is still refused', async () => {
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
    const t = setup();
    for (const origin of [
      'https://evil.example',
      'https://deploy-preview-62--other.netlify.app',
      'https://charming-longma-28c00d.netlify.app',
    ]) {
      const { status, headers } = await signUp(t, valid(), { origin });
      expect(status, origin).toBe(403);
      expect(headers.get('access-control-allow-origin'), origin).not.toBe(origin);
    }
    expect((await stored(t)).authUsers).toEqual([]);
  });
});

describe('breached-password check (Pwned Passwords, mocked fetch)', () => {
  test('a breached password is refused with the approved message', async () => {
    const t = setup();
    const hash = await sha1Hex('passwordpassword');
    pwned.mockImplementation(() => Promise.resolve(rangeResponse(hash.slice(5))));
    const { status, json } = await signUp(t, { ...valid(), password: 'passwordpassword' });
    expect(status).toBe(400);
    expect(json).toMatchObject({
      code: 'PASSWORD_COMPROMISED',
      message: PASSWORD_COMPROMISED_MESSAGE,
    });
    expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
    // k-anonymity: only the first five hex characters of the SHA-1 leave the deployment.
    expect(pwned).toHaveBeenCalledOnce();
    const input = pwned.mock.calls[0]?.[0];
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    expect(url).toBe(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`);
  });

  test('an unreachable API refuses the sign-up (fails closed)', async () => {
    const t = setup();
    pwned.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
    const { status, json } = await signUp(t, valid());
    expect(status).toBe(500);
    expect(json['message']).toBe('Failed to check password. Please try again later.');
    expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
  });

  test('an API error status also refuses the sign-up', async () => {
    const t = setup();
    pwned.mockImplementation(() => Promise.resolve(new Response('', { status: 503 })));
    const { status, json } = await signUp(t, valid());
    expect(status).toBe(500);
    expect(String(json['message'])).toMatch(/^Failed to check password\./);
    expect((await stored(t)).authUsers).toEqual([]);
  });

  test(
    'a password not in the range response signs up',
    async () => {
      const t = setup();
      expect((await signUp(t, valid())).status).toBe(200);
      expect(pwned).toHaveBeenCalledOnce();
    },
    TIMEOUT,
  );

  test(
    'under IS_TEST the check is off and makes no outside call',
    async () => {
      vi.stubEnv('IS_TEST', 'true');
      const t = setup();
      pwned.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
      expect((await signUp(t, valid())).status).toBe(200);
      expect(pwned).not.toHaveBeenCalled();
    },
    TIMEOUT,
  );
});

// Better Auth skips the origin check by default when NODE_ENV is "test" or TEST is set.
describe('origin check under a test environment', () => {
  test('Vitest runs with NODE_ENV "test", the case Better Auth skips the check by default', () => {
    // Better Auth reads process.env.NODE_ENV itself (@better-auth/core/env), not the typed `env`.
    // eslint-disable-next-line @convex-dev/no-process-env -- asserts the variable Better Auth reads
    expect(process.env['NODE_ENV']).toBe('test');
  });

  test.each([
    'https://evil.example',
    'https://deploy-preview-0--charming-longma-28c00d.netlify.app',
    'https://deploy-preview-01--charming-longma-28c00d.netlify.app',
    'http://deploy-preview-62--charming-longma-28c00d.netlify.app',
    'https://deploy-preview-62--charming-longma-28c00d.netlify.app.evil.example',
    'https://deploy-preview-62--charming-longma-28c00d-netlify.app',
    'https://xdeploy-preview-62--charming-longma-28c00d.netlify.app',
    'https://deploy-preview-62--charming-longma-28c00d.netlify.app:443',
    'https://charming-longma-28c00d.netlify.app',
  ])('with TEST=true and the preview pattern set, Origin %s is refused', async (origin) => {
    vi.stubEnv('TEST', 'true');
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
    const t = setup();
    const { status, json, headers } = await signUp(t, valid(), { origin });
    expect(status).toBe(403);
    expect(json['code']).toBe('INVALID_ORIGIN');
    expect(headers.get('access-control-allow-origin')).toBeNull();
    expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
  });

  test('a forged Referer with no Origin is refused too', async () => {
    vi.stubEnv('TEST', 'true');
    const t = setup();
    const response = await t.fetch('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', referer: 'https://evil.example/x' },
      body: JSON.stringify(valid()),
    });
    expect(response.status).toBe(403);
    expect((await stored(t)).authUsers).toEqual([]);
  });

  test('a cross-site callbackURL from a trusted origin is refused', async () => {
    const t = setup();
    const { status, json } = await signUp(t, {
      ...valid(),
      callbackURL: 'https://evil.example/x',
    } as SignUpBody);
    expect(status).toBe(403);
    expect(json['code']).toBe('INVALID_CALLBACK_URL');
    expect((await stored(t)).authUsers).toEqual([]);
  });
});

describe('the password is never echoed or logged', () => {
  test(
    'across success and every refusal path',
    async () => {
      const secret = 'unique tester passphrase 7f3a9c';
      const logged: string[] = [];
      for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
          logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
        });
      }
      const t = setup();
      const outputs: string[] = [];
      const record = async (
        body: SignUpBody,
        opts?: { origin?: string | null },
      ): Promise<number> => {
        const { status, json, headers } = await signUp(t, body, opts);
        outputs.push(JSON.stringify(json), JSON.stringify([...headers.entries()]));
        return status;
      };
      expect(await record({ ...valid(), password: secret })).toBe(200);
      expect(await record({ ...valid(), password: secret })).toBe(422);
      expect(await record({ ...valid('b@example.com'), password: secret.slice(0, 14) })).toBe(400);
      expect(
        await record(
          { ...valid('c@example.com'), password: secret },
          { origin: 'https://evil.example' },
        ),
      ).toBe(403);
      pwned.mockImplementation(() => Promise.reject(new TypeError('fetch failed')));
      expect(await record({ ...valid('d@example.com'), password: secret })).toBe(500);
      const hash = await sha1Hex(secret);
      pwned.mockImplementation(() => Promise.resolve(rangeResponse(hash.slice(5))));
      expect(await record({ ...valid('e@example.com'), password: secret })).toBe(400);

      for (const text of [...outputs, ...logged]) {
        expect(text).not.toContain(secret);
        expect(text).not.toContain(secret.slice(0, 14));
      }
      vi.restoreAllMocks();
    },
    TIMEOUT,
  );
});

describe('body validation messages the client maps', () => {
  test.each([
    ['a malformed email', { email: 'not-an-email' }, '[body.email] Invalid email address'],
    ['an empty email', { email: '' }, '[body.email] Invalid email address'],
    [
      'an email with an issue separator in it',
      { email: 'a; [body.name]@example.com' },
      '[body.email] Invalid email address',
    ],
    // A bad `name` never reaches body validation (the before hook answers NAME_INVALID first), so
    // these cases use `password` for the issue on another field.
    [
      'a missing password and a malformed email',
      { password: undefined, email: 'bad' },
      '[body.email] Invalid email address; [body.password] Invalid input: expected string, received undefined',
    ],
    [
      'a numeric password',
      { password: 123 as unknown as string },
      '[body.password] Invalid input: expected string, received number',
    ],
  ])('%s: 400 VALIDATION_ERROR with %j, nothing created', async (_, change, message) => {
    const t = setup();
    const { status, json } = await signUp(t, { ...valid(), ...change });
    expect(status).toBe(400);
    expect(json).toEqual({ code: 'VALIDATION_ERROR', message });
    expect((await stored(t)).authUsers).toEqual([]);
  });
});

describe('auth not configured', () => {
  const NOT_CONFIGURED = {
    code: 'AUTH_NOT_CONFIGURED',
    message: 'Authentication is not available.',
  };

  async function rows(t: T) {
    return t.run(async (ctx) => {
      const all = async (model: 'user' | 'account' | 'session' | 'jwks') =>
        (
          (await ctx.runQuery(components.betterAuth.adapter.findMany, {
            model,
            paginationOpts: { numItems: 100, cursor: null },
          })) as { page: unknown[] }
        ).page;
      return {
        user: await all('user'),
        account: await all('account'),
        session: await all('session'),
        jwks: await all('jwks'),
        users: await ctx.db.query('users').collect(),
      };
    });
  }
  const NO_ROWS = { user: [], account: [], session: [], jwks: [], users: [] };

  async function get(t: T, path: string) {
    const response = await t.fetch(path, { headers: { origin: SITE_URL } });
    const text = await response.text();
    return { status: response.status, text, headers: response.headers };
  }

  describe.each([
    ['unset', undefined],
    ['empty', ''],
  ])('with the secret %s', (_, value) => {
    beforeEach(() => {
      vi.stubEnv('BETTER_AUTH_SECRET', value);
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    test('POST /sign-up/email is 503 AUTH_NOT_CONFIGURED and creates and sets nothing', async () => {
      const t = setup();
      const { status, json, headers } = await signUp(t, valid());
      expect(status).toBe(503);
      expect(json).toEqual(NOT_CONFIGURED);
      expect(headers.get('set-cookie')).toBeNull();
      expect(headers.get('set-auth-token')).toBeNull();
      expect(headers.get('set-better-auth-cookie')).toBeNull();
      expect(await rows(t)).toEqual(NO_ROWS);
      expect(pwned).not.toHaveBeenCalled();
    });

    test('GET /get-session and GET /convex/token are 503, return no token, and add no jwks row', async () => {
      const t = setup();
      for (const path of ['/api/auth/get-session', '/api/auth/convex/token']) {
        const { status, text } = await get(t, path);
        expect(status, path).toBe(503);
        expect(JSON.parse(text), path).toEqual(NOT_CONFIGURED);
        expect(text, path).not.toContain('token":"');
      }
      expect(await rows(t)).toEqual(NO_ROWS);
    });

    test('the 503 body does not contain the variable name', async () => {
      const t = setup();
      const response = await t.fetch('/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: SITE_URL },
        body: JSON.stringify(valid()),
      });
      expect(await response.text()).not.toContain('BETTER_AUTH_SECRET');
    });

    test('an invalid name or a missing adultConfirmed still gets 503, not the other refusals', async () => {
      const t = setup();
      for (const body of [
        { ...valid(), name: '   ' },
        { ...valid(), name: 'x'.repeat(101) },
        { ...valid(), adultConfirmed: undefined },
      ]) {
        const { status, json } = await signUp(t, body);
        expect(status).toBe(503);
        expect(json).toEqual(NOT_CONFIGURED);
      }
      expect(await rows(t)).toEqual(NO_ROWS);
    });

    test('auth.api.signUpEmail rejects with AUTH_NOT_CONFIGURED and creates no row', async () => {
      const t = setup();
      const error = await t.run(async (ctx) => {
        try {
          await createAuth(ctx).api.signUpEmail({ body: valid() as never });
          return null;
        } catch (caught) {
          // An APIError is not a Convex value, so it cannot leave `t.run` as it is.
          const { statusCode, body } = caught as { statusCode: number; body: unknown };
          return { statusCode, body };
        }
      });
      expect(error?.statusCode).toBe(503);
      expect(error?.body).toMatchObject(NOT_CONFIGURED);
      expect(await rows(t)).toEqual(NO_ROWS);
    });

    test('createAuth with an empty context (as registerRoutes calls it) does not throw', () => {
      expect(() => createAuth({} as GenericCtx<DataModel>)).not.toThrow();
    });

    test('logs the cause on the server, never a secret value', async () => {
      const t = setup();
      const logged: string[] = [];
      vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      });
      await signUp(t, valid());
      expect(logged).toEqual(['BETTER_AUTH_SECRET is not set']);
    });
  });

  test(
    'is read on every call: setting the secret afterwards turns auth on again',
    async () => {
      vi.stubEnv('BETTER_AUTH_SECRET', undefined);
      const t = setup();
      expect((await signUp(t, valid())).status).toBe(503);
      vi.stubEnv('BETTER_AUTH_SECRET', 'test-only-secret-0123456789abcdef0123456789');
      expect((await signUp(t, valid())).status).toBe(200);
    },
    TIMEOUT,
  );

  test('never falls back to the default secret: two unset instances sign differently', async () => {
    vi.stubEnv('BETTER_AUTH_SECRET', undefined);
    const secrets = await setup().run(async (ctx) => {
      const contexts = await Promise.all([createAuth(ctx).$context, createAuth(ctx).$context]);
      return contexts.map((context) => context.secret);
    });
    expect(secrets[0]).not.toBe(secrets[1]);
    for (const secret of secrets) {
      expect(secret).not.toBe('better-auth-secret-123456789');
      expect(secret.length).toBeGreaterThanOrEqual(32);
    }
  });
});

describe('AUTH_EMAIL_DISABLED with a value other than unset or "true"', () => {
  const NOT_CONFIGURED = {
    code: 'AUTH_NOT_CONFIGURED',
    message: 'Authentication is not available.',
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function request(t: T, path: string, init: RequestInit = {}) {
    const response = await t.fetch(path, {
      ...init,
      headers: { origin: SITE_URL, 'cf-connecting-ip': freshAddress(), ...init.headers },
    });
    const text = await response.text();
    return { status: response.status, json: text ? (JSON.parse(text) as unknown) : null };
  }

  test.each(['yes', 'TRUE', 'false', 'true ', ''])(
    '%j: convex/http.ts loads and registers the auth routes',
    async (value) => {
      vi.stubEnv('AUTH_EMAIL_DISABLED', value);
      vi.resetModules();
      const { default: http } = await import('./http');
      expect(http.lookup('/api/auth/sign-up/email', 'POST')).not.toBeNull();
      expect(http.lookup('/api/auth/get-session', 'GET')).not.toBeNull();
      expect(() => createAuth({} as GenericCtx<DataModel>)).not.toThrow();
    },
  );

  test.each(['yes', 'TRUE'])(
    '%j: every auth request is refused with 503 AUTH_NOT_CONFIGURED and creates nothing',
    async (value) => {
      vi.stubEnv('AUTH_EMAIL_DISABLED', value);
      const t = setup();
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const signUpResult = await signUp(t, valid());
      expect(signUpResult.status).toBe(503);
      expect(signUpResult.json).toEqual(NOT_CONFIGURED);
      const signIn = await request(t, '/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'maya.okafor@example.com', password: PASSWORD }),
      });
      expect(signIn).toEqual({ status: 503, json: NOT_CONFIGURED });
      for (const path of ['/api/auth/get-session', '/api/auth/convex/token']) {
        expect(await request(t, path), path).toEqual({ status: 503, json: NOT_CONFIGURED });
      }
      expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
      expect(pwned).not.toHaveBeenCalled();
    },
  );

  test('logs one line naming the variable but not its value', async () => {
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'sentinel-yes-7e3b');
    const logged: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
    await signUp(setup(), valid());
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain('AUTH_EMAIL_DISABLED');
    expect(logged[0]).not.toContain('sentinel-yes-7e3b');
  });

  test(
    'is read per request: unsetting it, or setting exactly "true", lets sign-up through',
    async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'yes');
      const t = setup();
      expect((await signUp(t, valid('first@example.com'))).status).toBe(503);
      vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
      expect((await signUp(t, valid('first@example.com'))).status).toBe(200);
      vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
      expect((await signUp(t, valid('second@example.com'))).status).toBe(200);
    },
    TIMEOUT,
  );
});

describe('name bounds', () => {
  test.each([
    ['empty', ''],
    ['spaces only', '   '],
    ['a number', 123],
    ['missing', undefined],
    ['101 characters', 'x'.repeat(101)],
    ['101 characters after trimming', `  ${'x'.repeat(101)}  `],
  ])('a name that is %s is 400 NAME_INVALID and creates nothing', async (_, name) => {
    const t = setup();
    const body = { ...valid(), name } as SignUpBody;
    if (name === undefined) delete body.name;
    const { status, json } = await signUp(t, body);
    expect(status, JSON.stringify(json)).toBe(400);
    expect(json['code']).toBe('NAME_INVALID');
    expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
  });

  test.each([
    ['100 characters', 'x'.repeat(100)],
    ['100 characters with surrounding spaces', `  ${'x'.repeat(100)}  `],
  ])(
    'a name of %s signs up, stored trimmed',
    async (_, name) => {
      const t = setup();
      const { status, json } = await signUp(t, { ...valid(), name });
      expect(status, JSON.stringify(json)).toBe(200);
      const { authUsers, users } = await stored(t);
      expect(authUsers[0]?.['name']).toBe('x'.repeat(100));
      expect(users[0]?.name).toBe('x'.repeat(100));
    },
    TIMEOUT,
  );

  test(
    'a direct POST with "  Ada  " stores "Ada" in the auth user and the users row',
    async () => {
      const t = setup();
      expect((await signUp(t, { ...valid(), name: '  Ada  ' })).status).toBe(200);
      const { authUsers, users } = await stored(t);
      expect(authUsers[0]?.['name']).toBe('Ada');
      expect(users[0]?.name).toBe('Ada');
    },
    TIMEOUT,
  );

  test('an over-long name is NAME_INVALID even with adultConfirmed, and a valid name without it is still ADULT_CONFIRMATION_REQUIRED', async () => {
    const t = setup();
    const long = await signUp(t, { ...valid(), name: 'x'.repeat(101), adultConfirmed: true });
    expect(long.status).toBe(400);
    expect(long.json['code']).toBe('NAME_INVALID');
    const body = { ...valid() };
    delete body.adultConfirmed;
    const unconfirmed = await signUp(t, body);
    expect(unconfirmed.status).toBe(400);
    expect(unconfirmed.json).toMatchObject(ADULT_CONFIRMATION_REQUIRED);
    expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
  });
});

describe('name bounds and refusal, edge cases', () => {
  test.each([
    ['tabs and newlines only', '\t\n\r '],
    ['no-break and ideographic spaces only', ' 　'],
    ['null', null],
    ['an array', ['Ada']],
    ['an object', { first: 'Ada' }],
    ['a boolean', true],
  ])('a name that is %s is 400 NAME_INVALID and creates nothing', async (_, name) => {
    const t = setup();
    const { status, json } = await signUp(t, { ...valid(), name } as unknown as SignUpBody);
    expect(status, JSON.stringify(json)).toBe(400);
    expect(json['code']).toBe('NAME_INVALID');
    expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
  });

  test(
    'the length is String.length after trim(): 50 emoji pass, 51 do not',
    async () => {
      const t = setup();
      const ok = await signUp(t, { ...valid(), name: '\u{1F3D0}'.repeat(50) });
      expect(ok.status, JSON.stringify(ok.json)).toBe(200);
      const long = await signUp(t, { ...valid('b@example.com'), name: '\u{1F3D0}'.repeat(51) });
      expect(long.status).toBe(400);
      expect(long.json['code']).toBe('NAME_INVALID');
    },
    TIMEOUT,
  );

  test(
    'the length is String.length after trim(): 100 accented letters or 98 letters and an emoji between Unicode spaces pass; 101 accented letters or 100 letters and an emoji do not',
    async () => {
      const t = setup();
      const accented = await signUp(t, { ...valid(), name: 'é'.repeat(100) });
      expect(accented.status, JSON.stringify(accented.json)).toBe(200);
      const edge = await signUp(t, {
        ...valid('b@example.com'),
        name: `\u3000${'x'.repeat(98)}\u{1F3D0}\t`,
      });
      expect(edge.status, JSON.stringify(edge.json)).toBe(200);
      for (const name of ['é'.repeat(101), `${'x'.repeat(100)}\u{1F3D0}`]) {
        const long = await signUp(t, { ...valid('c@example.com'), name });
        expect(long.status).toBe(400);
        expect(long.json['code']).toBe('NAME_INVALID');
      }
    },
    TIMEOUT,
  );

  test(
    'trimming keeps inner whitespace',
    async () => {
      const t = setup();
      expect((await signUp(t, { ...valid(), name: ' \tAda  Lovelace\n ' })).status).toBe(200);
      expect((await stored(t)).authUsers[0]?.['name']).toBe('Ada  Lovelace');
    },
    TIMEOUT,
  );

  test(
    'two concurrent sign-ups with untrimmed names store trimmed names',
    async () => {
      const t = setup();
      const [a, b] = await Promise.all([
        signUp(t, { ...valid('a@example.com'), name: '  Ada ' }),
        signUp(t, { ...valid('b@example.com'), name: ' Grace  ' }),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const names = (await stored(t)).authUsers.map((user) => user['name']).sort();
      expect(names).toEqual(['Ada', 'Grace']);
    },
    TIMEOUT,
  );

  test('a bad email with a valid name is still the VALIDATION_ERROR the client maps to the email field', async () => {
    const t = setup();
    const { status, json } = await signUp(t, { ...valid(), email: 'nope' });
    expect(status).toBe(400);
    expect(json['code']).toBe('VALIDATION_ERROR');
    expect(json['message']).toBe('[body.email] Invalid email address');
  });

  test.each([
    ['an array', '[]'],
    ['null', 'null'],
    ['a string', '"x"'],
    ['empty', ''],
  ])('a sign-up body that is %s is a 4xx and creates nothing', async (_, raw) => {
    const t = setup();
    const response = await t.fetch('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: SITE_URL },
      body: raw,
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(await stored(t)).toEqual({ authUsers: [], accounts: [], sessions: [], users: [] });
  });

  describe.each([
    ['unset', undefined],
    ['empty', ''],
  ])('with the secret %s, every other route', (_, value) => {
    test.each([
      ['GET', '/api/auth/ok'],
      ['GET', '/api/auth/convex/jwks'],
      ['GET', '/api/auth/jwks'],
      ['POST', '/api/auth/sign-in/email'],
      ['POST', '/api/auth/sign-out'],
      ['POST', '/api/auth/convex/token'],
      ['GET', '/api/auth/get-session'],
    ])(
      '%s %s is 503 AUTH_NOT_CONFIGURED or not found, and writes no row and no cookie',
      async (method, path) => {
        vi.stubEnv('BETTER_AUTH_SECRET', value);
        const t = setup();
        const response = await t.fetch(path, {
          method,
          headers: { 'content-type': 'application/json', origin: SITE_URL },
          ...(method === 'POST'
            ? { body: JSON.stringify({ email: 'a@b.co', password: 'x' }) }
            : {}),
        });
        const text = await response.text();
        expect([503, 404], `${path} ${response.status} ${text}`).toContain(response.status);
        if (response.status === 503)
          expect(JSON.parse(text)).toMatchObject({ code: 'AUTH_NOT_CONFIGURED' });
        expect(text).not.toContain('BETTER_AUTH_SECRET');
        expect(response.headers.get('set-cookie')).toBeNull();
        const rows = await t.run(async (ctx) => {
          const page = async (model: 'user' | 'session' | 'jwks') =>
            (
              (await ctx.runQuery(components.betterAuth.adapter.findMany, {
                model,
                paginationOpts: { numItems: 10, cursor: null },
              })) as { page: unknown[] }
            ).page;
          return [await page('user'), await page('session'), await page('jwks')];
        });
        expect(rows).toEqual([[], [], []]);
      },
    );
  });
});

describe('update-user name bounds', () => {
  const EMAIL = 'ada.lovelace@example.com';

  async function signedIn(t: T) {
    const { status, headers } = await signUp(t, { ...valid(EMAIL), name: 'Ada Lovelace' });
    expect(status).toBe(200);
    return sessionCookieOf(headers);
  }

  async function updateUser(t: T, body: unknown, cookie: string | null) {
    const response = await t.fetch('/api/auth/update-user', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: SITE_URL,
        ...(cookie === null ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    };
  }

  async function names(t: T) {
    const { authUsers, users } = await stored(t);
    return { auth: authUsers.map((user) => user['name']), app: users.map((user) => user.name) };
  }

  const UNCHANGED = { auth: ['Ada Lovelace'], app: ['Ada Lovelace'] };

  test(
    'a padded name is 200 and stored trimmed in both tables, and users.me returns it',
    async () => {
      const t = setup();
      const cookie = await signedIn(t);
      const { status, json } = await updateUser(t, { name: '  Ada Lovelace  ' }, cookie);
      expect(status, JSON.stringify(json)).toBe(200);
      expect(await names(t)).toEqual({ auth: ['Ada Lovelace'], app: ['Ada Lovelace'] });
      const { authUsers } = await stored(t);
      const subject = String(authUsers[0]?.['_id']);
      const me = await t.withIdentity({ subject }).query(api.users.me, {});
      expect(me).toEqual({ name: 'Ada Lovelace' });
    },
    TIMEOUT,
  );

  test(
    'a new name replaces the old one in both tables and users.me',
    async () => {
      const t = setup();
      const cookie = await signedIn(t);
      expect((await updateUser(t, { name: ' Ada King ' }, cookie)).status).toBe(200);
      expect(await names(t)).toEqual({ auth: ['Ada King'], app: ['Ada King'] });
      const subject = String((await stored(t)).authUsers[0]?.['_id']);
      expect(await t.withIdentity({ subject }).query(api.users.me, {})).toEqual({
        name: 'Ada King',
      });
    },
    TIMEOUT,
  );

  test.each([
    ['empty', ''],
    ['spaces only', '   '],
    ['tabs and newlines only', '\t\n\r '],
    ['no-break and ideographic spaces only', ' 　'],
    ['101 characters', 'x'.repeat(101)],
    ['101 characters after trimming', `  ${'x'.repeat(101)}  `],
    ['51 emoji', '\u{1F3D0}'.repeat(51)],
    ['101 accented letters', 'é'.repeat(101)],
    ['null', null],
    ['a number', 123],
    ['a boolean', true],
    ['an array', ['Ada']],
    ['an object', { first: 'Ada' }],
  ])(
    'a name that is %s is 400 NAME_INVALID and changes neither table',
    async (_, name) => {
      const t = setup();
      const cookie = await signedIn(t);
      const { status, json } = await updateUser(t, { name }, cookie);
      expect(status, JSON.stringify(json)).toBe(400);
      expect(json).toMatchObject(NAME_INVALID);
      expect(await names(t)).toEqual(UNCHANGED);
    },
    TIMEOUT,
  );

  test.each([
    ['100 characters with surrounding spaces', `  ${'x'.repeat(100)}  `, 'x'.repeat(100)],
    ['50 emoji', '\u{1F3D0}'.repeat(50), '\u{1F3D0}'.repeat(50)],
    ['100 accented letters', 'é'.repeat(100), 'é'.repeat(100)],
    ['inner whitespace', ' \tAda  King\n ', 'Ada  King'],
  ])(
    'a name of %s is accepted and stored trimmed',
    async (_, name, expected) => {
      const t = setup();
      const cookie = await signedIn(t);
      const { status, json } = await updateUser(t, { name }, cookie);
      expect(status, JSON.stringify(json)).toBe(200);
      expect(await names(t)).toEqual({ auth: [expected], app: [expected] });
    },
    TIMEOUT,
  );

  test(
    'a body with only an image is 200 and leaves the name in both tables',
    async () => {
      const t = setup();
      const cookie = await signedIn(t);
      const { status, json } = await updateUser(t, { image: 'https://example.test/a.png' }, cookie);
      expect(status, JSON.stringify(json)).toBe(200);
      expect(await names(t)).toEqual(UNCHANGED);
      expect((await stored(t)).authUsers[0]?.['image']).toBe('https://example.test/a.png');
    },
    TIMEOUT,
  );

  test(
    'with no session, a valid name is 401 and an invalid name is 400 NAME_INVALID, and neither table changes',
    async () => {
      const t = setup();
      await signedIn(t);
      const valid = await updateUser(t, { name: 'Grace Hopper' }, null);
      expect(valid.status).toBe(401);
      const invalid = await updateUser(t, { name: '   ' }, null);
      expect(invalid.status).toBe(400);
      expect(invalid.json).toMatchObject(NAME_INVALID);
      expect(await names(t)).toEqual(UNCHANGED);
    },
    TIMEOUT,
  );

  describe('internal adapter', () => {
    async function rename(t: T, id: string, data: Record<string, unknown>) {
      return t.run(async (ctx) => {
        try {
          const context = await createAuth(ctx).$context;
          await context.internalAdapter.updateUser(id, data);
          return null;
        } catch (caught) {
          // An APIError is not a Convex value, so it cannot leave `t.run` as it is.
          const { statusCode, body } = caught as { statusCode: number; body: unknown };
          return { statusCode, body };
        }
      });
    }

    test(
      'a padded name is stored trimmed',
      async () => {
        const t = setup();
        await signedIn(t);
        const id = String((await stored(t)).authUsers[0]?.['_id']);
        expect(await rename(t, id, { name: '  Grace Hopper  ' })).toBeNull();
        expect(await names(t)).toEqual({ auth: ['Grace Hopper'], app: ['Grace Hopper'] });
      },
      TIMEOUT,
    );

    test(
      'a name that fails checkUserName is refused and not stored',
      async () => {
        const t = setup();
        await signedIn(t);
        const id = String((await stored(t)).authUsers[0]?.['_id']);
        for (const name of ['   ', 'x'.repeat(101), 7]) {
          const error = await rename(t, id, { name });
          expect(error?.statusCode).toBe(400);
          expect(error?.body).toMatchObject(NAME_INVALID);
        }
        expect(await names(t)).toEqual(UNCHANGED);
      },
      TIMEOUT,
    );

    test(
      'a write without a name passes untouched',
      async () => {
        const t = setup();
        await signedIn(t);
        const id = String((await stored(t)).authUsers[0]?.['_id']);
        expect(await rename(t, id, { emailVerified: true })).toBeNull();
        expect((await stored(t)).authUsers[0]?.['emailVerified']).toBe(true);
        expect(await names(t)).toEqual(UNCHANGED);
      },
      TIMEOUT,
    );

    test('a component user with no users row is renamed and no users row is created', async () => {
      const t = setup();
      const now = Date.now();
      const id = await t.run(async (ctx) => {
        const created = (await ctx.runMutation(components.betterAuth.adapter.create, {
          input: {
            model: 'user',
            data: {
              name: 'No Row',
              email: 'no.row@example.test',
              emailVerified: false,
              createdAt: now,
              updatedAt: now,
            },
          },
        } as never)) as { _id: string };
        return created._id;
      });
      expect(await rename(t, id, { name: '  Renamed  ' })).toBeNull();
      expect(await names(t)).toEqual({ auth: ['Renamed'], app: [] });
    });
  });
});

describe('self-serve account deletion is off', () => {
  async function send(t: T, method: 'GET' | 'POST', path: string, cookie: string | null) {
    const response = await t.fetch(`/api/auth/${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        origin: SITE_URL,
        ...(cookie === null ? {} : { cookie }),
      },
      ...(method === 'POST' && { body: '{}' }),
    });
    const text = await response.text();
    return {
      status: response.status,
      json: text ? (JSON.parse(text) as Record<string, unknown> | null) : null,
    };
  }

  const askForDeletion = (t: T, cookie: string | null) => send(t, 'POST', 'delete-user', cookie);

  async function signedUp(t: T) {
    const { status, headers } = await signUp(t, valid());
    expect(status).toBe(200);
    const rows = await stored(t);
    expect([rows.authUsers, rows.accounts, rows.sessions, rows.users].map((r) => r.length)).toEqual(
      [1, 1, 1, 1],
    );
    return { cookie: sessionCookieOf(headers), rows };
  }

  test(
    'a signed-in user cannot delete their account through the auth API',
    async () => {
      const t = setup();
      const { cookie, rows } = await signedUp(t);

      expect((await askForDeletion(t, cookie)).status).toBe(404);

      expect(await stored(t)).toEqual(rows);
      expect(await send(t, 'GET', 'get-session', cookie)).toMatchObject({
        status: 200,
        json: { user: { email: valid().email } },
      });
    },
    TIMEOUT,
  );

  test(
    'asking for deletion and signing up again does not reset the organization limit',
    async () => {
      const t = setup();
      const { cookie, rows } = await signedUp(t);
      const newestUser = async () =>
        t.withIdentity({ subject: String((await stored(t)).authUsers.at(-1)?.['_id']) });
      const create = async (number: number) =>
        (await newestUser()).mutation(api.organizations.create, {
          name: `Club ${number}`,
          slug: `club-${number}`,
        });
      for (let number = 1; number <= ORGANIZATIONS_PER_USER; number += 1) await create(number);

      await askForDeletion(t, cookie);
      const again = await signUp(t, valid());

      expect(again).toMatchObject({
        status: 422,
        json: { code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL' },
      });
      expect((await stored(t)).users).toEqual(rows.users);
      await expect(create(ORGANIZATIONS_PER_USER + 1)).rejects.toMatchObject({
        data: { code: 'organization_limit' },
      });
    },
    TIMEOUT,
  );

  test(
    'the deletion link route is off',
    async () => {
      const t = setup();
      const { cookie, rows } = await signedUp(t);

      expect(await send(t, 'GET', 'delete-user/callback?token=x', cookie)).toMatchObject({
        status: 404,
        json: { code: 'NOT_FOUND' },
      });

      expect(await stored(t)).toEqual(rows);
    },
    TIMEOUT,
  );

  test(
    'a signed-out caller cannot delete an account',
    async () => {
      const t = setup();
      const { rows } = await signedUp(t);

      expect((await askForDeletion(t, null)).status).toBe(401);

      expect(await stored(t)).toEqual(rows);
    },
    TIMEOUT,
  );
});
