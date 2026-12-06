import { type AuthFunctions, createClient, type GenericCtx } from '@convex-dev/better-auth';
import type { GenericActionCtx } from 'convex/server';
import { convex, crossDomain } from '@convex-dev/better-auth/plugins';
import type { BetterAuthOptions } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import { haveIBeenPwned } from 'better-auth/plugins/haveibeenpwned';
import { components, internal } from './_generated/api';
import type { DataModel } from './_generated/dataModel';
import { env } from './_generated/server';
import authConfig from './auth.config';
import { deleteAuthEmailSends } from './authEmail';
import { trustedOrigins } from './lib/authOrigins';
import { authEmailMode } from './lib/authEmail';
import { IP_LIMIT_MAX, IP_LIMIT_WINDOW_SECONDS } from './lib/ipRateLimit';
import { hashPassword, verifyPassword } from './lib/password';
import { throttleKey, tooManyAttemptsMessage } from './lib/signInThrottle';
import { checkUserName } from './lib/userName';
import { deleteUserRecord, insertUserRecord, renameUserRecord } from './lib/users';

export const ADULT_CONFIRMATION_FIELD = 'adultConfirmed';

export const ADULT_CONFIRMATION_REQUIRED = {
  code: 'ADULT_CONFIRMATION_REQUIRED',
  message: 'Confirm that you are 18 or older to create an account.',
} as const;

export const PASSWORD_COMPROMISED_MESSAGE =
  'This password has appeared in a data breach, so it is not safe to use. Choose a different one.';

const DAY_SECONDS = 60 * 60 * 24;

const authFunctions: AuthFunctions = internal.auth;

export const authComponent = createClient<DataModel>(components.betterAuth, {
  authFunctions,
  triggers: {
    user: {
      // Runs inside the component's create mutation, so a throw here also undoes the auth user.
      onCreate: async (ctx, authUser) => {
        await insertUserRecord(ctx, { authUserId: authUser._id, name: authUser.name });
      },
      // Runs inside the component's update mutation, so the two names change together.
      onUpdate: async (ctx, newUser, oldUser) => {
        if (newUser.name === oldUser.name) return;
        await renameUserRecord(ctx, { authUserId: newUser._id, name: newUser.name });
      },
      onDelete: async (ctx, authUser) => {
        await deleteUserRecord(ctx, authUser._id);
        await deleteAuthEmailSends(ctx, authUser.email);
      },
    },
  },
});

export const { onCreate, onUpdate, onDelete } = authComponent.triggersApi();

export const NAME_INVALID = {
  code: 'NAME_INVALID',
  message: 'Enter a name of 1 to 100 characters.',
} as const;

export const AUTH_NOT_CONFIGURED = {
  code: 'AUTH_NOT_CONFIGURED',
  message: 'Authentication is not available.',
} as const;

export const TOO_MANY_ATTEMPTS_CODE = 'TOO_MANY_ATTEMPTS';

export const SIGN_IN_LOCKED = {
  code: 'SIGN_IN_LOCKED',
  message: 'Password sign-in is locked for this email address.',
} as const;

// Better Auth would otherwise sign with its public default secret. The request guard refuses every
// request while the secret is unset, so nothing is signed with this value.
function placeholderSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function emailOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const email = (body as Record<string, unknown>)['email'];
  return typeof email === 'string' ? email : null;
}

// Sign-in and sign-up are served by an HTTP action, whose context can run a mutation. A query
// context cannot, and neither the throttle nor the per-IP limit may be skipped.
function mutationRunner(ctx: GenericCtx<DataModel>): GenericActionCtx<DataModel> {
  if (!('runMutation' in ctx)) {
    throw new Error('Sign-in and sign-up need a context with runMutation');
  }
  return ctx as GenericActionCtx<DataModel>;
}

type RateLimitStorage = NonNullable<NonNullable<BetterAuthOptions['rateLimit']>['customStorage']>;

const IP_LIMIT_RULE = { window: IP_LIMIT_WINDOW_SECONDS, max: IP_LIMIT_MAX };

function ipLimitStorage(ctx: GenericCtx<DataModel>): RateLimitStorage {
  return {
    consume: async (key, rule) => {
      try {
        return await mutationRunner(ctx).runMutation(internal.ipRateLimits.consume, {
          key,
          ...rule,
        });
      } catch (error) {
        // Fails closed, and as a 429 Response, which keeps the CORS headers a thrown error loses.
        console.error('The per-IP limit could not be counted, so the request is refused', error);
        return { allowed: false, retryAfter: rule.window };
      }
    },
  };
}

async function beginSignIn(ctx: GenericCtx<DataModel>, body: unknown): Promise<void> {
  const email = emailOf(body);
  if (email === null) return;
  const key = await throttleKey(email);
  const result = await mutationRunner(ctx).runMutation(internal.signInThrottle.begin, { key });
  if (result.status === 'locked') {
    throw APIError.from('TOO_MANY_REQUESTS', SIGN_IN_LOCKED);
  }
  if (result.status === 'throttled') {
    const { retryAfterSeconds } = result;
    throw new APIError(
      'TOO_MANY_REQUESTS',
      {
        code: TOO_MANY_ATTEMPTS_CODE,
        message: tooManyAttemptsMessage(retryAfterSeconds),
        retryAfterSeconds,
      },
      { 'Retry-After': String(retryAfterSeconds) },
    );
  }
}

function nameField(fields: Record<string, unknown>): string {
  const name = fields['name'];
  return typeof name === 'string' ? name : '';
}

function requestGuard(configured: boolean, fnCtx: GenericCtx<DataModel>) {
  return createAuthMiddleware((ctx) => {
    if (!configured) {
      // The response does not name the variable; only the log does.
      console.error('BETTER_AUTH_SECRET is not set');
      return Promise.reject(APIError.from('SERVICE_UNAVAILABLE', AUTH_NOT_CONFIGURED));
    }
    // Read here, per request: `registerRoutes` calls `createAuth` at module load, where a throw
    // would take down every HTTP route.
    if (authEmailMode(env.AUTH_EMAIL_DISABLED) === 'invalid') {
      console.error('AUTH_EMAIL_DISABLED must be unset or exactly "true"');
      return Promise.reject(APIError.from('SERVICE_UNAVAILABLE', AUTH_NOT_CONFIGURED));
    }
    if (ctx.path === '/sign-in/email') return beginSignIn(fnCtx, ctx.body);
    const body: unknown = ctx.body;
    const fields =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    if (ctx.path === '/update-user') {
      if ('name' in fields && !checkUserName(nameField(fields)).ok) {
        return Promise.reject(APIError.from('BAD_REQUEST', NAME_INVALID));
      }
      return Promise.resolve();
    }
    if (ctx.path !== '/sign-up/email') return Promise.resolve();
    if (!checkUserName(nameField(fields)).ok) {
      return Promise.reject(APIError.from('BAD_REQUEST', NAME_INVALID));
    }
    // Better Auth ignores this field itself.
    if (fields[ADULT_CONFIRMATION_FIELD] !== true) {
      return Promise.reject(APIError.from('BAD_REQUEST', ADULT_CONFIRMATION_REQUIRED));
    }
    return Promise.resolve();
  });
}

function afterSignIn(fnCtx: GenericCtx<DataModel>) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path !== '/sign-in/email') return;
    const returned: unknown = ctx.context.returned;
    if (typeof returned !== 'object' || returned === null || returned instanceof Error) return;
    const email = emailOf(ctx.body);
    if (email === null) return;
    try {
      const key = await throttleKey(email);
      await mutationRunner(fnCtx).runMutation(internal.signInThrottle.clear, { key });
    } catch {
      // The session exists, and a stale count only makes the next failures count from where they were.
      console.error('The sign-in throttle could not clear a failure row');
    }
  });
}

// `registerRoutes` also calls this once at module load with an empty context, to read the static
// options.
export function createAuth(ctx: GenericCtx<DataModel>) {
  const siteUrl = env.SITE_URL ?? '';
  const secret = env.BETTER_AUTH_SECRET;
  const configured = secret !== undefined && secret !== '';
  const isTest = env.IS_TEST === 'true';
  return betterAuth({
    baseURL: env.CONVEX_SITE_URL,
    secret: configured ? secret : placeholderSecret(),
    database: authComponent.adapter(ctx),
    trustedOrigins: (request) =>
      trustedOrigins(request, {
        SITE_URL: env.SITE_URL,
        PREVIEW_ORIGIN_PATTERN: env.PREVIEW_ORIGIN_PATTERN,
      }),
    session: { expiresIn: 7 * DAY_SECONDS, updateAge: DAY_SECONDS },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 15,
      maxPasswordLength: 128,
      requireEmailVerification: false,
      password: { hash: hashPassword, verify: verifyPassword },
    },
    account: { accountLinking: { enabled: true, trustedProviders: [] } },
    user: { deleteUser: { enabled: true } },
    rateLimit: {
      // Off under IS_TEST, because local e2e has no client address.
      enabled: !isTest,
      customStorage: ipLimitStorage(ctx),
      // The first matching key wins, so every other auth path is exempt: a shared address must
      // never make a signed-in user look signed out.
      customRules: { '/sign-in/*': IP_LIMIT_RULE, '/sign-up/*': IP_LIMIT_RULE, '/**': false },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
      // Explicit, because Better Auth skips the origin check by default whenever NODE_ENV is
      // "test" or TEST is set; no environment variable may turn it off on a deployment.
      disableOriginCheck: false,
    },
    hooks: { before: requestGuard(configured, ctx), after: afterSignIn(ctx) },
    databaseHooks: {
      user: {
        // A before hook cannot change the body (the plugins' before hooks return the original
        // context), so the name is trimmed here, before the `user.onCreate` trigger copies it.
        create: {
          before: (user) => Promise.resolve({ data: { ...user, name: user.name.trim() } }),
        },
        // `/update-user` passes `name: undefined` when the body has no name key, so `undefined` is
        // absent here and `'name' in data` would refuse every image-only update.
        update: {
          before: (data) => {
            if (data.name === undefined) return Promise.resolve({ data });
            const checked = checkUserName(typeof data.name === 'string' ? data.name : '');
            if (!checked.ok) return Promise.reject(APIError.from('BAD_REQUEST', NAME_INVALID));
            return Promise.resolve({ data: { ...data, name: checked.name } });
          },
        },
      },
    },
    plugins: [
      // Fails closed: an unreachable API refuses the sign-up. Off under IS_TEST, so e2e makes no
      // outside call.
      haveIBeenPwned({
        enabled: !isTest,
        customPasswordCompromisedMessage: PASSWORD_COMPROMISED_MESSAGE,
      }),
      crossDomain({ siteUrl }),
      convex({ authConfig }),
    ],
  });
}
