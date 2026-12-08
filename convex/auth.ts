import { type AuthFunctions, createClient, type GenericCtx } from '@convex-dev/better-auth';
import type { GenericActionCtx } from 'convex/server';
import { convex, crossDomain } from '@convex-dev/better-auth/plugins';
import type { BetterAuthOptions } from 'better-auth';
import {
  APIError,
  addOAuthServerContext,
  createAuthMiddleware,
  getOAuthState,
  isAPIError,
} from 'better-auth/api';
import { betterAuth } from 'better-auth/minimal';
import { haveIBeenPwned } from 'better-auth/plugins/haveibeenpwned';
import { components, internal } from './_generated/api';
import type { DataModel } from './_generated/dataModel';
import { env, query } from './_generated/server';
import authConfig from './auth.config';
import { deleteAuthEmailSends } from './authEmail';
import { trustedOrigins } from './lib/authOrigins';
import { authEmailMode } from './lib/authEmail';
import { IP_LIMIT_MAX, IP_LIMIT_WINDOW_SECONDS } from './lib/ipRateLimit';
import { hashPassword, verifyPassword } from './lib/password';
import { resetPasswordLink, verificationLink } from './lib/returnTo';
import { throttleKey, tooManyAttemptsMessage } from './lib/signInThrottle';
import { UNVERIFIED_ACCOUNT_LIFETIME_MS } from './lib/unverifiedAccounts';
import { checkUserName, nameForNewAccount } from './lib/userName';
import { deleteUserRecord, insertUserRecord, renameUserRecord } from './lib/users';
import { v } from 'convex/values';

export const ADULT_CONFIRMATION_FIELD = 'adultConfirmed';

export const ADULT_CONFIRMATION_REQUIRED = {
  code: 'ADULT_CONFIRMATION_REQUIRED',
  message: 'Confirm that you are 18 or older to create an account.',
} as const;

export const GOOGLE_EMAIL_NOT_VERIFIED = {
  code: 'GOOGLE_EMAIL_NOT_VERIFIED',
  message: 'Google has not verified this email address.',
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
        // The trigger cannot see the provider, so an unverified Google user is scheduled too, and
        // the job spares it.
        if (!authUser.emailVerified && authEmailMode(env.AUTH_EMAIL_DISABLED) === 'enabled') {
          await ctx.scheduler.runAfter(
            UNVERIFIED_ACCOUNT_LIFETIME_MS,
            internal.unverifiedAccounts.removeIfUnverified,
            { authUserId: authUser._id },
          );
        }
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

const HOUR_SECONDS = 60 * 60;

export const SIGN_UP_HOURLY_RULE = { window: HOUR_SECONDS, max: 10 };

export const RESEND_HOURLY_RULE = { window: HOUR_SECONDS, max: 5 };

export const RESET_REQUEST_HOURLY_RULE = { window: HOUR_SECONDS, max: 5 };

export const VERIFICATION_LINK_SECONDS = HOUR_SECONDS;

export const RESET_LINK_SECONDS = HOUR_SECONDS;

// The first matching key wins, so every other auth path is exempt: a shared address must never make
// a signed-in user look signed out. `/sign-up/email` comes before `/sign-up/*` for the same reason.
type RateLimitRules = NonNullable<NonNullable<BetterAuthOptions['rateLimit']>['customRules']>;

function ipLimitRules(sendingOn: boolean): RateLimitRules {
  if (!sendingOn) {
    return { '/sign-in/*': IP_LIMIT_RULE, '/sign-up/*': IP_LIMIT_RULE, '/**': false };
  }
  return {
    '/sign-in/*': IP_LIMIT_RULE,
    '/sign-up/email': SIGN_UP_HOURLY_RULE,
    '/sign-up/*': IP_LIMIT_RULE,
    '/send-verification-email': RESEND_HOURLY_RULE,
    '/request-password-reset': RESET_REQUEST_HOURLY_RULE,
    '/**': false,
  };
}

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

function googleCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = env.GOOGLE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

// eslint-disable-next-line @convex-dev/require-access-control -- deliberately public: signed-out sign-in and sign-up pages read it, and it returns one boolean about the deployment.
export const googleSignInEnabled = query({
  args: {},
  returns: v.boolean(),
  handler: () => Promise.resolve(googleCredentials() !== null),
});

function hasAdultConfirmation(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as Record<string, unknown>)[ADULT_CONFIRMATION_FIELD] === true
  );
}

/**
 * `additionalData` is the client's; only the before hook may write the server context, which the
 * state carries through Google to the callback that creates the user.
 */
async function confirmAdultForSocialSignUp(fields: Record<string, unknown>): Promise<void> {
  if (fields['requestSignUp'] !== true) return;
  if (!hasAdultConfirmation(fields['additionalData'])) {
    throw APIError.from('BAD_REQUEST', ADULT_CONFIRMATION_REQUIRED);
  }
  await addOAuthServerContext({ [ADULT_CONFIRMATION_FIELD]: true });
}

/**
 * Every request path but email sign-up, whose request guard checks the body, creates a user only
 * through Google, so the flow must carry the before hook's confirmation and a verified address.
 * An unverified Google address would hold the address with no password and no removal.
 */
async function checkUserCreation(
  user: { emailVerified: boolean },
  path: string | undefined,
): Promise<void> {
  if (path === undefined || path === '/sign-up/email') return;
  const state = await getOAuthState();
  if (!hasAdultConfirmation(state?.serverContext)) {
    throw APIError.from('BAD_REQUEST', ADULT_CONFIRMATION_REQUIRED);
  }
  if (!user.emailVerified) throw APIError.from('BAD_REQUEST', GOOGLE_EMAIL_NOT_VERIFIED);
}

// Better Auth's own answer for a used or expired link, so a refused link reads the same.
const INVALID_TOKEN = { code: 'INVALID_TOKEN', message: 'Invalid token' } as const;

// The reset is served by an HTTP action, which can run a query; the check may not be skipped.
function queryRunner(ctx: GenericCtx<DataModel>): GenericActionCtx<DataModel> {
  if (!('runQuery' in ctx)) {
    throw new Error('A password reset needs a context with runQuery');
  }
  return ctx as GenericActionCtx<DataModel>;
}

function fieldOf(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

type GuardContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/** Better Auth 1.7 consumes only the link used, so links sent before a reset are refused here. */
async function refuseResetLinkFromBeforeReset(
  fnCtx: GenericCtx<DataModel>,
  ctx: GuardContext,
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- the endpoint's own expression: an empty body token falls through to the query there too.
  const token = fieldOf(ctx.body, 'token') || fieldOf(ctx.query, 'token');
  if (typeof token !== 'string' || token === '') return;
  const link = await ctx.context.internalAdapter.findVerificationValue(`reset-password:${token}`);
  if (link === null) return;
  const changedAt = await queryRunner(fnCtx).runQuery(internal.passwordReset.changedAt, {
    authUserId: link.value,
  });
  // Typed as a Date, but the component's adapter returns the stored number.
  if (changedAt !== null && new Date(link.createdAt).getTime() <= changedAt) {
    throw APIError.from('BAD_REQUEST', INVALID_TOKEN);
  }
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
    if (ctx.path === '/reset-password') return refuseResetLinkFromBeforeReset(fnCtx, ctx);
    const body: unknown = ctx.body;
    const fields =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    if (ctx.path === '/update-user') {
      if ('name' in fields && !checkUserName(nameField(fields)).ok) {
        return Promise.reject(APIError.from('BAD_REQUEST', NAME_INVALID));
      }
      return Promise.resolve();
    }
    if (ctx.path === '/sign-in/social') return confirmAdultForSocialSignUp(fields);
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

// Better Auth checks the password before it refuses an unverified account.
function passwordWasRight(returned: unknown): boolean {
  if (isAPIError(returned)) return returned.body?.code === 'EMAIL_NOT_VERIFIED';
  return typeof returned === 'object' && returned !== null && !(returned instanceof Error);
}

function afterSignIn(fnCtx: GenericCtx<DataModel>) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path !== '/sign-in/email') return;
    if (!passwordWasRight(ctx.context.returned)) return;
    const email = emailOf(ctx.body);
    if (email === null) return;
    try {
      const key = await throttleKey(email);
      await mutationRunner(fnCtx).runMutation(internal.signInThrottle.clear, { key });
    } catch {
      // A stale count only makes the next failures count from where they were.
      console.error('The sign-in throttle could not clear a failure row');
    }
  });
}

/**
 * A link alone never verifies or signs in: the app page sends the token only after the account's
 * password gets `EMAIL_NOT_VERIFIED`, and the session then comes from a second sign-in.
 */
function emailVerification(fnCtx: GenericCtx<DataModel>, siteUrl: string) {
  return {
    sendOnSignUp: true,
    sendOnSignIn: false,
    autoSignInAfterVerification: false,
    expiresIn: VERIFICATION_LINK_SECONDS,
    sendVerificationEmail: async (
      { user, token, url }: { user: { email: string }; token: string; url: string },
      request?: Request,
    ) => {
      // Only the seeds sign up from server code, with no request, and they mark the user verified.
      if (request === undefined) return;
      if (siteUrl === '') {
        console.error('SITE_URL is not set, so no verification link can be built');
        return;
      }
      await mutationRunner(fnCtx).runMutation(internal.authEmail.enqueue, {
        kind: 'verify-email',
        to: user.email,
        url: verificationLink({ siteUrl, token, url }),
      });
    },
  };
}

async function sendResetPassword(
  fnCtx: GenericCtx<DataModel>,
  siteUrl: string,
  { user, token, url }: { user: { email: string }; token: string; url: string },
): Promise<void> {
  if (siteUrl === '') {
    console.error('SITE_URL is not set, so no reset link can be built');
    return;
  }
  await mutationRunner(fnCtx).runMutation(internal.authEmail.enqueue, {
    kind: 'reset-password',
    to: user.email,
    url: resetPasswordLink({ siteUrl, token, url }),
  });
}

async function onPasswordReset(
  fnCtx: GenericCtx<DataModel>,
  { user }: { user: { id: string; email: string } },
): Promise<void> {
  await mutationRunner(fnCtx).runMutation(internal.passwordReset.completed, {
    authUserId: user.id,
    throttleKey: await throttleKey(user.email),
  });
}

// `registerRoutes` also calls this once at module load with an empty context, to read the static
// options.
export function createAuth(ctx: GenericCtx<DataModel>) {
  const siteUrl = env.SITE_URL ?? '';
  const secret = env.BETTER_AUTH_SECRET;
  const configured = secret !== undefined && secret !== '';
  const isTest = env.IS_TEST === 'true';
  // An invalid value is refused per request by the request guard, so it never reaches a route.
  const sendingOn = authEmailMode(env.AUTH_EMAIL_DISABLED) === 'enabled';
  const google = googleCredentials();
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
      requireEmailVerification: sendingOn,
      password: { hash: hashPassword, verify: verifyPassword },
      resetPasswordTokenExpiresIn: RESET_LINK_SECONDS,
      revokeSessionsOnPasswordReset: true,
      // Without it, `/request-password-reset` answers `400 RESET_PASSWORD_DISABLED`.
      ...(sendingOn
        ? {
            sendResetPassword: (data: { user: { email: string }; token: string; url: string }) =>
              sendResetPassword(ctx, siteUrl, data),
          }
        : {}),
      onPasswordReset: (data) => onPasswordReset(ctx, data),
    },
    ...(sendingOn ? { emailVerification: emailVerification(ctx, siteUrl) } : {}),
    account: { accountLinking: { enabled: true, trustedProviders: [] } },
    ...(google
      ? {
          socialProviders: {
            google: {
              ...google,
              disableImplicitSignUp: true,
              // The ID-token branch never reads the OAuth state that holds the 18+ confirmation.
              disableIdTokenSignIn: true,
            },
          },
        }
      : {}),
    user: { deleteUser: { enabled: true } },
    rateLimit: {
      // Off under IS_TEST, because local e2e has no client address.
      enabled: !isTest,
      customStorage: ipLimitStorage(ctx),
      customRules: ipLimitRules(sendingOn),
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
          // Better Auth answers a duplicate sign-up with a made-up user whose optional fields are
          // `null`; storing them as `null` gives a new sign-up's answer the same keys.
          before: async (user, context) => {
            await checkUserCreation(user, context?.path);
            const name = nameForNewAccount(user.name, user.email);
            return { data: { ...user, name, image: user.image ?? null, userId: null } };
          },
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
