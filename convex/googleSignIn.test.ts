/// <reference types="vite/client" />
// Google is a test double: `fetch` answers Google's token endpoint with an ID token this file
// builds, so no Google account or client is needed. The breached-password API answers "not found".
import betterAuthTest from '@convex-dev/better-auth/test';
import resendTest from '@convex-dev/resend/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, components, internal } from './_generated/api';
import { ADULT_CONFIRMATION_REQUIRED, createAuth } from './auth';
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
const CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
const CLIENT_SECRET = 'test-client-secret';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const EMAIL = 'maya.okafor@example.com';
const PASSWORD = 'sandbar sunset spike 2026';
const NEW_PASSWORD = 'harbor lights volley 2027';
const SIGN_IN_ERROR_URL = '/sign-in?returnTo=%2Fleagues%2Fsunset%2Fregister';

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

async function post(t: T, path: string, body: unknown): Promise<Answer> {
  const response = await t.fetch(`/api/auth/${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: SITE_URL,
      'cf-connecting-ip': freshAddress(),
      // The app's client always sends it, so the crossDomain plugin answers with the session in
      // `Set-Better-Auth-Cookie`.
      'better-auth-cookie': '',
    },
    body: JSON.stringify(body),
  });
  return answerOf(response);
}

interface GoogleProfile {
  sub: string;
  email: string;
  name?: string;
  email_verified?: boolean;
}

const MAYA: GoogleProfile = {
  sub: 'google-sub-maya',
  email: EMAIL,
  name: 'Maya Okafor',
  email_verified: true,
};

function base64Url(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

/** Better Auth reads the profile from the token endpoint's ID token without checking its signature. */
function idTokenFor(profile: GoogleProfile): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, iat: now, exp: now + 3600 };
  return `${base64Url({ alg: 'RS256', typ: 'JWT' })}.${base64Url({ ...claims, ...profile })}.c2ln`;
}

let googleProfile: GoogleProfile = MAYA;
let tokenRequests = 0;

function fetchDouble(input: RequestInfo | URL): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith(TOKEN_ENDPOINT)) {
    tokenRequests += 1;
    return Promise.resolve(
      Response.json({
        access_token: 'google-access-token',
        id_token: idTokenFor(googleProfile),
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'openid email profile',
      }),
    );
  }
  // The breached-password range API: no suffix matches.
  return Promise.resolve(new Response('0018A45C4D1DEF81644B54AB7F969B88D65:0', { status: 200 }));
}

interface Start {
  callbackURL?: string;
  errorCallbackURL?: string;
  requestSignUp?: boolean;
  additionalData?: Record<string, unknown>;
  idToken?: { token: string };
}

function startGoogle(t: T, body: Start = {}): Promise<Answer> {
  return post(t, 'sign-in/social', {
    provider: 'google',
    callbackURL: '/leagues/sunset/register',
    errorCallbackURL: SIGN_IN_ERROR_URL,
    ...body,
  });
}

const startGoogleSignUp = (t: T) =>
  startGoogle(t, { requestSignUp: true, additionalData: { adultConfirmed: true } });

function stateOf(answer: Answer): string {
  const url = answer.json['url'];
  if (typeof url !== 'string') throw new Error(`no authorization URL: ${JSON.stringify(answer)}`);
  const state = new URL(url).searchParams.get('state');
  if (!state) throw new Error('the authorization URL has no state');
  return state;
}

/** Google sends the browser back with a code; the answer is Better Auth's redirect. */
async function googleReturns(t: T, state: string, profile: GoogleProfile = MAYA): Promise<URL> {
  googleProfile = profile;
  const response = await t.fetch(
    `/api/auth/callback/google?code=code-from-google&state=${encodeURIComponent(state)}`,
    { method: 'GET', headers: { 'cf-connecting-ip': freshAddress() } },
  );
  const location = response.headers.get('location');
  if (response.status !== 302 || location === null) {
    throw new Error(`expected a redirect, got ${response.status}: ${await response.text()}`);
  }
  return new URL(location);
}

async function signUpWithGoogle(t: T, profile: GoogleProfile = MAYA): Promise<URL> {
  return googleReturns(t, stateOf(await startGoogleSignUp(t)), profile);
}

async function signInWithGoogle(t: T, profile: GoogleProfile = MAYA): Promise<URL> {
  return googleReturns(t, stateOf(await startGoogle(t)), profile);
}

/** Exchanges the return's one-time token as the app does, and returns the signed-in user's email. */
async function exchange(t: T, landing: URL): Promise<string | null> {
  const token = landing.searchParams.get('ott');
  if (token === null) return null;
  const answer = await post(t, 'cross-domain/one-time-token/verify', { token });
  if (answer.status !== 200) return null;
  return (answer.json['user'] as { email?: string } | undefined)?.email ?? null;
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

async function providersOf(t: T, email: string): Promise<string[]> {
  const { authUsers, accounts } = await stored(t);
  const user = authUsers.find((row) => row['email'] === email);
  if (!user) return [];
  return accounts
    .filter((account) => account['userId'] === user['_id'])
    .map((account) => String(account['providerId']))
    .sort();
}

const signUpWithPassword = (t: T, email = EMAIL) =>
  post(t, 'sign-up/email', {
    name: 'Maya Okafor',
    email,
    password: PASSWORD,
    adultConfirmed: true,
  });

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

/** Drops the server's own record of the 18+ confirmation from a started flow's stored state. */
async function forgetAdultConfirmation(t: T, state: string): Promise<void> {
  await t.run(async (ctx) => {
    const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
      model: 'verification',
      paginationOpts: { numItems: 100, cursor: null },
    })) as { page: { _id: string; identifier: string; value: string }[] };
    const row = page.find((entry) => entry.value.includes(`"oauthState":"${state}"`));
    if (!row) throw new Error('no stored state for the flow');
    const stored = JSON.parse(row.value) as Record<string, unknown>;
    delete stored['serverContext'];
    await ctx.runMutation(components.betterAuth.adapter.updateOne, {
      input: {
        model: 'verification',
        where: [{ field: 'identifier', value: row.identifier }],
        update: { value: JSON.stringify({ ...stored, requestSignUp: true }) },
      },
    });
  });
}

function useGoogle(): void {
  vi.stubEnv('GOOGLE_CLIENT_ID', CLIENT_ID);
  vi.stubEnv('GOOGLE_CLIENT_SECRET', CLIENT_SECRET);
}

beforeEach(() => {
  vi.stubEnv('CONVEX_SITE_URL', 'http://127.0.0.1:3211');
  vi.stubEnv('SITE_URL', SITE_URL);
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-only-secret-0123456789abcdef0123456789');
  vi.stubEnv('IS_TEST', 'true');
  vi.stubEnv('PREVIEW_ORIGIN_PATTERN', undefined);
  // Sending off, as on a developer's dev deployment; the reset tests turn it on.
  vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
  vi.stubEnv('GOOGLE_CLIENT_ID', undefined);
  vi.stubEnv('GOOGLE_CLIENT_SECRET', undefined);
  googleProfile = MAYA;
  tokenRequests = 0;
  vi.stubGlobal('fetch', vi.fn(fetchDouble));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('auth.googleSignInEnabled', () => {
  test.each([
    { id: undefined, secret: undefined, enabled: false },
    { id: CLIENT_ID, secret: undefined, enabled: false },
    { id: undefined, secret: CLIENT_SECRET, enabled: false },
    { id: CLIENT_ID, secret: '', enabled: false },
    { id: '', secret: CLIENT_SECRET, enabled: false },
    { id: CLIENT_ID, secret: CLIENT_SECRET, enabled: true },
  ])(
    'is $enabled with client id $id and secret $secret, for a signed-out and a signed-in caller alike',
    async ({ id, secret, enabled }) => {
      vi.stubEnv('GOOGLE_CLIENT_ID', id);
      vi.stubEnv('GOOGLE_CLIENT_SECRET', secret);
      const t = setup();
      expect(await t.query(api.auth.googleSignInEnabled, {})).toBe(enabled);
      const signedIn = t.withIdentity({ subject: 'auth-user-1' });
      expect(await signedIn.query(api.auth.googleSignInEnabled, {})).toBe(enabled);
    },
  );
});

describe('the Google provider', () => {
  test('is configured only when both the client id and the secret are set', () => {
    expect(createAuth({} as never).options.socialProviders?.google).toBeUndefined();
    vi.stubEnv('GOOGLE_CLIENT_ID', CLIENT_ID);
    expect(createAuth({} as never).options.socialProviders?.google).toBeUndefined();
    vi.stubEnv('GOOGLE_CLIENT_SECRET', CLIENT_SECRET);
    expect(createAuth({} as never).options.socialProviders?.google).toMatchObject({
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      disableImplicitSignUp: true,
      disableIdTokenSignIn: true,
    });
  });

  test(
    'is not found while unset, so no flow starts',
    async () => {
      const t = setup();
      const answer = await startGoogle(t);
      expect(answer.status).toBe(404);
      expect(answer.json['code']).toBe('PROVIDER_NOT_FOUND');
    },
    TIMEOUT,
  );

  test(
    'refuses a sign-in with an ID token and creates no user or session',
    async () => {
      useGoogle();
      const t = setup();
      const answer = await startGoogle(t, {
        requestSignUp: true,
        additionalData: { adultConfirmed: true },
        idToken: { token: idTokenFor(MAYA) },
      });
      // Better Auth 1.7 answers a disabled ID-token branch before it reads the token.
      expect(answer.status).toBe(404);
      expect(answer.json['code']).toBe('ID_TOKEN_NOT_SUPPORTED');
      const { authUsers, sessions, users } = await stored(t);
      expect([authUsers, sessions, users]).toEqual([[], [], []]);
      expect(tokenRequests).toBe(0);
    },
    TIMEOUT,
  );
});

describe('Google from the sign-in page', () => {
  test(
    'a new email creates no account and returns to the error URL with signup_disabled',
    async () => {
      useGoogle();
      const t = setup();
      const landing = await signInWithGoogle(t);
      expect(`${landing.origin}${landing.pathname}`).toBe(`${SITE_URL}/sign-in`);
      expect(landing.searchParams.get('returnTo')).toBe('/leagues/sunset/register');
      expect(landing.searchParams.get('error')).toBe('signup_disabled');
      expect(landing.searchParams.has('ott')).toBe(false);
      const { authUsers, accounts, sessions, users } = await stored(t);
      expect([authUsers, accounts, sessions, users]).toEqual([[], [], [], []]);
    },
    TIMEOUT,
  );

  test(
    'an existing Google account signs in and lands on the callback URL with a one-time token',
    async () => {
      useGoogle();
      const t = setup();
      await signUpWithGoogle(t);
      const landing = await signInWithGoogle(t);
      expect(`${landing.origin}${landing.pathname}`).toBe(`${SITE_URL}/leagues/sunset/register`);
      expect(await exchange(t, landing)).toBe(EMAIL);
      expect((await stored(t)).authUsers).toHaveLength(1);
    },
    TIMEOUT,
  );
});

describe('Google from the sign-up page', () => {
  test.each([
    { additionalData: undefined },
    { additionalData: {} },
    { additionalData: { adultConfirmed: 'true' } },
    { additionalData: { adultConfirmed: false } },
  ])(
    'refuses requestSignUp with additionalData $additionalData',
    async ({ additionalData }) => {
      useGoogle();
      const t = setup();
      const answer = await startGoogle(t, {
        requestSignUp: true,
        ...(additionalData === undefined ? {} : { additionalData }),
      });
      expect(answer.status).toBe(400);
      expect(answer.json['code']).toBe(ADULT_CONFIRMATION_REQUIRED.code);
      expect(answer.json['url']).toBeUndefined();
    },
    TIMEOUT,
  );

  test(
    'a client cannot supply the server record of the confirmation',
    async () => {
      useGoogle();
      const t = setup();
      const answer = await startGoogle(t, {
        requestSignUp: true,
        additionalData: { serverContext: { adultConfirmed: true } },
      });
      expect(answer.status).toBe(400);
      expect(answer.json['code']).toBe(ADULT_CONFIRMATION_REQUIRED.code);
    },
    TIMEOUT,
  );

  test(
    'a server record sent in additionalData is replaced by the one the server wrote',
    async () => {
      useGoogle();
      const t = setup();
      const state = stateOf(
        await startGoogle(t, {
          requestSignUp: true,
          additionalData: {
            adultConfirmed: true,
            serverContext: { adultConfirmed: true, fromClient: true },
          },
        }),
      );
      const value = await t.run(async (ctx) => {
        const { page } = (await ctx.runQuery(components.betterAuth.adapter.findMany, {
          model: 'verification',
          paginationOpts: { numItems: 100, cursor: null },
        })) as { page: { value: string }[] };
        return page.find((entry) => entry.value.includes(`"oauthState":"${state}"`))?.value;
      });
      expect((JSON.parse(value ?? '{}') as { serverContext?: unknown }).serverContext).toEqual({
        adultConfirmed: true,
      });
    },
    TIMEOUT,
  );

  test(
    'a callback whose state lacks the confirmation creates no user',
    async () => {
      useGoogle();
      const t = setup();
      const state = stateOf(await startGoogleSignUp(t));
      await forgetAdultConfirmation(t, state);
      const landing = await googleReturns(t, state);
      expect(landing.pathname).toBe('/sign-in');
      expect(landing.searchParams.get('error')).toBe(ADULT_CONFIRMATION_REQUIRED.code);
      expect(landing.searchParams.has('ott')).toBe(false);
      const { authUsers, accounts, sessions, users } = await stored(t);
      expect([authUsers, accounts, sessions, users]).toEqual([[], [], [], []]);
    },
    TIMEOUT,
  );

  test(
    'with the confirmation, creates a verified account with its users row and signs in',
    async () => {
      useGoogle();
      const t = setup();
      const before = Date.now();
      const landing = await signUpWithGoogle(t, { ...MAYA, name: '  Maya Okafor  ' });
      expect(`${landing.origin}${landing.pathname}`).toBe(`${SITE_URL}/leagues/sunset/register`);
      expect(await exchange(t, landing)).toBe(EMAIL);

      const { authUsers, users } = await stored(t);
      expect(authUsers).toEqual([
        expect.objectContaining({ email: EMAIL, emailVerified: true, name: 'Maya Okafor' }),
      ]);
      expect(users).toEqual([
        expect.objectContaining({ authUserId: authUsers[0]?.['_id'], name: 'Maya Okafor' }),
      ]);
      expect(users[0]?.adultConfirmedAt).toBeGreaterThanOrEqual(before);
      expect(await providersOf(t, EMAIL)).toEqual(['google']);
    },
    TIMEOUT,
  );

  test(
    'a name over 100 characters is stored cut to 100',
    async () => {
      useGoogle();
      const t = setup();
      await signUpWithGoogle(t, { ...MAYA, name: `${'A'.repeat(99)} Okafor` });
      const { authUsers, users } = await stored(t);
      expect(authUsers[0]?.['name']).toBe('A'.repeat(99));
      expect(users[0]?.name).toBe('A'.repeat(99));
    },
    TIMEOUT,
  );

  test(
    'a cut that would split an emoji leaves the whole emoji out',
    async () => {
      useGoogle();
      const t = setup();
      await signUpWithGoogle(t, { ...MAYA, name: `${'A'.repeat(99)}🏐 volley` });
      expect((await stored(t)).users[0]?.name).toBe('A'.repeat(99));
    },
    TIMEOUT,
  );

  test.each([{ name: '' }, { name: '   ' }, { name: undefined }])(
    'a blank Google name ($name) is stored as the part of the address before @',
    async ({ name }) => {
      useGoogle();
      const t = setup();
      const profile: GoogleProfile = {
        sub: 'google-sub-blank',
        email: 'maya.o@example.com',
        email_verified: true,
      };
      await signUpWithGoogle(t, name === undefined ? profile : { ...profile, name });
      const { authUsers, users } = await stored(t);
      expect(authUsers[0]?.['name']).toBe('maya.o');
      expect(users[0]?.name).toBe('maya.o');
    },
    TIMEOUT,
  );

  test(
    'a blank name with an address part over 100 characters is stored cut to 100',
    async () => {
      useGoogle();
      const t = setup();
      const local = 'm'.repeat(120);
      await signUpWithGoogle(t, {
        sub: 'google-sub-long',
        email: `${local}@example.com`,
        name: '',
        email_verified: true,
      });
      expect((await stored(t)).users[0]?.name).toBe('m'.repeat(100));
    },
    TIMEOUT,
  );

  test(
    'a Google address that Google has not verified creates no account',
    async () => {
      useGoogle();
      const t = setup();
      const landing = await signUpWithGoogle(t, { ...MAYA, email_verified: false });
      expect(landing.pathname).toBe('/sign-in');
      expect(landing.searchParams.get('error')).toBe('GOOGLE_EMAIL_NOT_VERIFIED');
      const { authUsers, users } = await stored(t);
      expect([authUsers, users]).toEqual([[], []]);
    },
    TIMEOUT,
  );
});

describe('Google and an existing password account', () => {
  test(
    'a verified account gets Google linked and is signed in',
    async () => {
      useGoogle();
      const t = setup();
      expect((await signUpWithPassword(t)).status).toBe(200);
      await markVerified(t, EMAIL);
      const landing = await signInWithGoogle(t);
      expect(landing.pathname).toBe('/leagues/sunset/register');
      expect(await exchange(t, landing)).toBe(EMAIL);
      expect(await providersOf(t, EMAIL)).toEqual(['credential', 'google']);
      const { authUsers, users } = await stored(t);
      expect([authUsers.length, users.length]).toEqual([1, 1]);
    },
    TIMEOUT,
  );

  test(
    'an unverified account is neither linked nor duplicated, and the return says account_not_linked',
    async () => {
      useGoogle();
      const t = setup();
      expect((await signUpWithPassword(t)).status).toBe(200);
      for (const start of [startGoogle, startGoogleSignUp]) {
        const landing = await googleReturns(t, stateOf(await start(t)));
        expect(landing.pathname).toBe('/sign-in');
        expect(landing.searchParams.get('returnTo')).toBe('/leagues/sunset/register');
        expect(landing.searchParams.get('error')).toBe('account_not_linked');
        expect(landing.searchParams.has('ott')).toBe(false);
      }
      expect(await providersOf(t, EMAIL)).toEqual(['credential']);
      const { authUsers, users } = await stored(t);
      expect([authUsers.length, users.length]).toEqual([1, 1]);
    },
    TIMEOUT,
  );
});

describe('a Google account that gained a password through a reset', () => {
  test(
    'still signs in with Google, and with the password',
    async () => {
      useGoogle();
      vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
      const t = setup();
      await signUpWithGoogle(t);
      expect((await post(t, 'request-password-reset', { email: EMAIL })).status).toBe(200);
      const link = await t.run(async (ctx) =>
        (await ctx.db.query('testEmailOutbox').collect()).find(
          (row) => row.to === EMAIL && row.kind === 'reset-password',
        ),
      );
      if (!link) throw new Error('no reset link was queued');
      const token = new URL(link.url).hash.slice(1);
      expect((await post(t, 'reset-password', { token, newPassword: NEW_PASSWORD })).status).toBe(
        200,
      );
      expect(await providersOf(t, EMAIL)).toEqual(['credential', 'google']);

      const landing = await signInWithGoogle(t);
      expect(landing.pathname).toBe('/leagues/sunset/register');
      expect(await exchange(t, landing)).toBe(EMAIL);
      expect(
        (await post(t, 'sign-in/email', { email: EMAIL, password: NEW_PASSWORD })).status,
      ).toBe(200);
      expect((await stored(t)).authUsers).toHaveLength(1);
    },
    TIMEOUT,
  );
});

describe('the one-time token', () => {
  test(
    'works once',
    async () => {
      useGoogle();
      const t = setup();
      const landing = await signUpWithGoogle(t);
      expect(await exchange(t, landing)).toBe(EMAIL);
      expect(await exchange(t, landing)).toBeNull();
    },
    TIMEOUT,
  );

  test(
    'the return keeps the callbackURL’s query and fragment, which Google never sees, and its token replaces one the callbackURL named',
    async () => {
      useGoogle();
      const t = setup();
      await signUpWithGoogle(t);
      const nonce = '7b0f1c1e-58a4-4f6d-9d0a-3c2b6c1f4e11';
      const started = await startGoogle(t, {
        callbackURL: `/leagues/sunset/register?season=fall&ott=planted&googleSignIn=${nonce}#teams`,
      });
      expect(started.json['url']).not.toContain(nonce);
      const landing = await googleReturns(t, stateOf(started));
      expect(`${landing.origin}${landing.pathname}`).toBe(`${SITE_URL}/leagues/sunset/register`);
      expect(landing.searchParams.get('season')).toBe('fall');
      expect(landing.searchParams.getAll('googleSignIn')).toEqual([nonce]);
      expect(landing.hash).toBe('#teams');
      const tokens = landing.searchParams.getAll('ott');
      expect(tokens).toHaveLength(1);
      expect(tokens[0]).not.toBe('planted');
      expect(await exchange(t, landing)).toBe(EMAIL);
    },
    TIMEOUT,
  );
});

describe('Google beyond the main paths', () => {
  test(
    'an ID token without requestSignUp signs no existing Google account in',
    async () => {
      useGoogle();
      const t = setup();
      await signUpWithGoogle(t);
      const before = await stored(t);
      const requests = tokenRequests;
      const answer = await startGoogle(t, { idToken: { token: idTokenFor(MAYA) } });
      expect(answer.status).toBe(404);
      expect(answer.json['code']).toBe('ID_TOKEN_NOT_SUPPORTED');
      expect(answer.headers.get('set-better-auth-cookie')).toBeNull();
      expect((await stored(t)).sessions).toHaveLength(before.sessions.length);
      expect(tokenRequests).toBe(requests);
    },
    TIMEOUT,
  );

  test(
    'the 18+ confirmation without requestSignUp still creates no account',
    async () => {
      useGoogle();
      const t = setup();
      const state = stateOf(await startGoogle(t, { additionalData: { adultConfirmed: true } }));
      const landing = await googleReturns(t, state);
      expect(landing.pathname).toBe('/sign-in');
      expect(landing.searchParams.get('error')).toBe('signup_disabled');
      const { authUsers, accounts, sessions, users } = await stored(t);
      expect([authUsers, accounts, sessions, users]).toEqual([[], [], [], []]);
    },
    TIMEOUT,
  );

  test(
    'a state that has come back once signs no one in a second time',
    async () => {
      useGoogle();
      const t = setup();
      const state = stateOf(await startGoogleSignUp(t));
      expect((await googleReturns(t, state)).searchParams.has('ott')).toBe(true);
      const sessions = (await stored(t)).sessions.length;
      const replay = await googleReturns(t, state);
      expect(replay.searchParams.has('ott')).toBe(false);
      expect(replay.searchParams.get('error')).toBe('state_mismatch');
      expect((await stored(t)).sessions).toHaveLength(sessions);
    },
    TIMEOUT,
  );

  test(
    'a verified password account is not linked to a Google address Google has not verified',
    async () => {
      useGoogle();
      const t = setup();
      expect((await signUpWithPassword(t)).status).toBe(200);
      await markVerified(t, EMAIL);
      const sessions = (await stored(t)).sessions.length;
      const landing = await signInWithGoogle(t, { ...MAYA, email_verified: false });
      expect(landing.pathname).toBe('/sign-in');
      expect(landing.searchParams.get('error')).toBe('account_not_linked');
      expect(landing.searchParams.has('ott')).toBe(false);
      expect(await providersOf(t, EMAIL)).toEqual(['credential']);
      expect((await stored(t)).sessions).toHaveLength(sessions);
    },
    TIMEOUT,
  );

  test(
    'Google from the sign-up page for an existing Google account signs in without a second account',
    async () => {
      useGoogle();
      const t = setup();
      await signUpWithGoogle(t);
      const landing = await signUpWithGoogle(t);
      expect(landing.pathname).toBe('/leagues/sunset/register');
      expect(await exchange(t, landing)).toBe(EMAIL);
      const { authUsers, users } = await stored(t);
      expect([authUsers.length, users.length]).toEqual([1, 1]);
    },
    TIMEOUT,
  );

  test(
    'two sign-ups for one new address that return together leave one account',
    async () => {
      useGoogle();
      const t = setup();
      const states = [stateOf(await startGoogleSignUp(t)), stateOf(await startGoogleSignUp(t))];
      await Promise.all(states.map((state) => googleReturns(t, state)));
      const { authUsers, users } = await stored(t);
      expect([authUsers.length, users.length]).toEqual([1, 1]);
      expect(await providersOf(t, EMAIL)).toEqual(['google']);
    },
    TIMEOUT,
  );
});

describe('Google and the 7-day removal of unverified accounts', () => {
  async function runRemoval(t: T, email: string): Promise<void> {
    const authUserId = String(
      (await stored(t)).authUsers.find((row) => row['email'] === email)?.['_id'],
    );
    // The job removes nothing while sending is off or under IS_TEST.
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('AUTH_EMAIL_DISABLED', undefined);
    await t.mutation(internal.unverifiedAccounts.removeIfUnverified, { authUserId });
    vi.stubEnv('IS_TEST', 'true');
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
  }

  test(
    'once an unverified password account is removed, Google sign-up can take the address',
    async () => {
      useGoogle();
      const t = setup();
      expect((await signUpWithPassword(t)).status).toBe(200);
      await runRemoval(t, EMAIL);
      expect((await stored(t)).authUsers).toEqual([]);
      const landing = await signUpWithGoogle(t);
      expect(landing.pathname).toBe('/leagues/sunset/register');
      expect(await exchange(t, landing)).toBe(EMAIL);
      expect(await providersOf(t, EMAIL)).toEqual(['google']);
    },
    TIMEOUT,
  );

  test(
    'a Google account is never removed',
    async () => {
      useGoogle();
      const t = setup();
      await signUpWithGoogle(t);
      await runRemoval(t, EMAIL);
      const { authUsers, users } = await stored(t);
      expect([authUsers.length, users.length]).toEqual([1, 1]);
    },
    TIMEOUT,
  );
});
