import { ConvexError, type Infer, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import {
  action,
  env,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
} from './_generated/server';
import { requireOrgAdminOrForbidden } from './lib/access';
import { authEmailOf } from './lib/authUsers';
import {
  connectedAccountByStripeId,
  connectedAccountOf,
  connectedAccountView,
  connectedAccountViewValidator,
  isChecking,
} from './lib/connectedAccounts';
import { createdNowBy } from './lib/createdBy';
import { forbidden } from './lib/forbidden';
import { assertMayConnectAccount } from './lib/organizationLimits';
import { paymentsPath } from './lib/paymentsPath';
import { gatewayFailureReason, stripeGateway, type StripeAccountStatus } from './stripe/gateway';

const CHECK_INTERVAL_MS = 10_000;
/** Longer than Stripe's client waits for one answer (80 seconds). */
const CHECK_WINDOW_MS = 120_000;

const organizationArgs = { organizationId: v.id('organizations') };
const connectedAccountArgs = { connectedAccountId: v.id('connectedAccounts') };

export const status = query({
  args: organizationArgs,
  returns: connectedAccountViewValidator,
  handler: async (ctx, { organizationId }) => {
    await requireOrgAdminOrForbidden(ctx, organizationId, 'viewPayments');
    return connectedAccountView(await connectedAccountOf(ctx, organizationId));
  },
});

const onboardingAdminValidator = v.object({
  organizationName: v.string(),
  organizationSlug: v.string(),
  email: v.string(),
});

export const onboardingAdmin = internalQuery({
  args: organizationArgs,
  returns: onboardingAdminValidator,
  handler: async (ctx, { organizationId }) => {
    const { user } = await requireOrgAdminOrForbidden(ctx, organizationId, 'connectStripe');
    const organization = await ctx.db.get('organizations', organizationId);
    const email = await authEmailOf(ctx, user.authUserId);
    if (organization === null || email === null) throw forbidden();
    return {
      organizationName: organization.name,
      organizationSlug: organization.slug,
      email,
    };
  },
});

const FIRST_ACCOUNT = 1;

const accountNumberOf = ({ accountNumber = FIRST_ACCOUNT }: Doc<'connectedAccounts'>): number =>
  accountNumber;

/** Stripe answers a repeated key with the account it made first, which may be disconnected by now. */
const accountCreateKey = (organizationId: Id<'organizations'>, accountNumber: number): string =>
  accountNumber === FIRST_ACCOUNT
    ? `account-create:${organizationId}`
    : `account-create:${organizationId}:${accountNumber}`;

/** The email of whoever started onboarding first stays on the row: Stripe refuses a reused key whose parameters changed. */
export const ensureRow = internalMutation({
  args: { ...organizationArgs, contactEmail: v.string() },
  returns: v.object({
    connectedAccountId: v.id('connectedAccounts'),
    contactEmail: v.string(),
    stripeAccountId: v.union(v.null(), v.string()),
    accountNumber: v.number(),
  }),
  handler: async (ctx, { organizationId, contactEmail }) => {
    const { user } = await requireOrgAdminOrForbidden(ctx, organizationId, 'connectStripe');
    const row = await connectedAccountOf(ctx, organizationId);
    if (row !== null && row.status !== 'disconnected') {
      return {
        connectedAccountId: row._id,
        contactEmail: row.contactEmail,
        stripeAccountId: row.stripeAccountId ?? null,
        accountNumber: accountNumberOf(row),
      };
    }
    const accountNumber = row === null ? FIRST_ACCOUNT : accountNumberOf(row) + 1;
    await assertMayConnectAccount(ctx, user._id);
    const connectedAccountId = await ctx.db.insert('connectedAccounts', {
      organizationId,
      ...(accountNumber !== FIRST_ACCOUNT && { accountNumber }),
      contactEmail,
      status: 'creating',
      requirementsDue: [],
      linkAttempts: 0,
      checkFailed: false,
      updatedAt: Date.now(),
      ...createdNowBy(user._id),
    });
    return { connectedAccountId, contactEmail, stripeAccountId: null, accountNumber };
  },
});

export const storeAccountId = internalMutation({
  args: { ...connectedAccountArgs, stripeAccountId: v.string() },
  returns: v.null(),
  handler: async (ctx, { connectedAccountId, stripeAccountId }) => {
    const row = await ctx.db.get('connectedAccounts', connectedAccountId);
    if (row === null) throw new Error('The connected account row is gone');
    if (row.stripeAccountId === stripeAccountId) return null;
    if (row.stripeAccountId !== undefined) {
      throw new Error('The organization already has another Stripe account');
    }
    if ((await connectedAccountByStripeId(ctx, stripeAccountId)) !== null) {
      throw new Error('Another organization already has this Stripe account');
    }
    await ctx.db.patch('connectedAccounts', connectedAccountId, {
      stripeAccountId,
      status: 'onboarding',
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const nextLinkAttempt = internalMutation({
  args: connectedAccountArgs,
  returns: v.number(),
  handler: async (ctx, { connectedAccountId }) => {
    const row = await ctx.db.get('connectedAccounts', connectedAccountId);
    if (row === null) throw new Error('The connected account row is gone');
    const linkAttempts = row.linkAttempts + 1;
    await ctx.db.patch('connectedAccounts', connectedAccountId, {
      linkAttempts,
      updatedAt: Date.now(),
    });
    return linkAttempts;
  },
});

function requireOnboardingAdmin(
  ctx: ActionCtx,
  organizationId: Id<'organizations'>,
): Promise<Infer<typeof onboardingAdminValidator>> {
  return ctx.runQuery(internal.stripeConnect.onboardingAdmin, { organizationId });
}

export const startOnboarding = action({
  args: organizationArgs,
  returns: v.object({ url: v.string() }),
  handler: async (ctx, { organizationId }): Promise<{ url: string }> => {
    const admin = await requireOnboardingAdmin(ctx, organizationId);
    if (!env.SITE_URL) throw new ConvexError({ code: 'site_url_unset' });
    const page = new URL(paymentsPath(admin.organizationSlug), env.SITE_URL);
    const pageAfter = (outcome: 'return' | 'refresh') => `${page.href}?stripe=${outcome}`;

    const gateway = stripeGateway(ctx);
    const row: {
      connectedAccountId: Id<'connectedAccounts'>;
      contactEmail: string;
      stripeAccountId: string | null;
      accountNumber: number;
    } = await ctx.runMutation(internal.stripeConnect.ensureRow, {
      organizationId,
      contactEmail: admin.email,
    });
    const { connectedAccountId, contactEmail, accountNumber } = row;

    let account = row.stripeAccountId;
    if (account === null) {
      const created = await gateway.accounts.create(
        { displayName: admin.organizationName, contactEmail },
        { idempotencyKey: accountCreateKey(organizationId, accountNumber) },
      );
      account = created.id;
      await ctx.runMutation(internal.stripeConnect.storeAccountId, {
        connectedAccountId,
        stripeAccountId: account,
      });
    }

    const attempt: number = await ctx.runMutation(internal.stripeConnect.nextLinkAttempt, {
      connectedAccountId,
    });
    const link = await gateway.accountLinks.create(
      { account, returnUrl: pageAfter('return'), refreshUrl: pageAfter('refresh') },
      { idempotencyKey: `account-link:${connectedAccountId}:${attempt}` },
    );
    return { url: link.url };
  },
});

export const checkStatus = mutation({
  args: organizationArgs,
  returns: v.null(),
  handler: async (ctx, { organizationId }) => {
    await requireOrgAdminOrForbidden(ctx, organizationId, 'viewPayments');
    const row = await connectedAccountOf(ctx, organizationId);
    if (row?.stripeAccountId === undefined || row.status === 'disconnected') return null;
    const now = Date.now();
    const askedRecently =
      row.checkRequestedAt !== undefined && now - row.checkRequestedAt < CHECK_INTERVAL_MS;
    if (askedRecently && !row.checkFailed) return null;
    await ctx.db.patch('connectedAccounts', row._id, {
      checkRequestedAt: now,
      checkFailed: false,
      updatedAt: now,
    });
    await ctx.scheduler.runAfter(0, internal.stripeConnect.syncAccount, {
      connectedAccountId: row._id,
    });
    await ctx.scheduler.runAfter(CHECK_WINDOW_MS, internal.stripeConnect.expireCheck, {
      connectedAccountId: row._id,
      requestedAt: now,
    });
    return null;
  },
});

/** A scheduled action that stops early is never run again, so it cannot report its own failure. */
export const expireCheck = internalMutation({
  args: { ...connectedAccountArgs, requestedAt: v.number() },
  returns: v.null(),
  handler: async (ctx, { connectedAccountId, requestedAt }) => {
    const row = await ctx.db.get('connectedAccounts', connectedAccountId);
    if (row?.checkRequestedAt !== requestedAt || !isChecking(row)) return null;
    await ctx.db.patch('connectedAccounts', connectedAccountId, {
      checkFailed: true,
      updatedAt: Date.now(),
    });
    return null;
  },
});

/** `null` once the account is disconnected, because Stripe then answers nothing about it. */
export const stripeAccountIdOf = internalQuery({
  args: connectedAccountArgs,
  returns: v.union(v.null(), v.string()),
  handler: async (ctx, { connectedAccountId }) => {
    const row = await ctx.db.get('connectedAccounts', connectedAccountId);
    return row?.status === 'disconnected' ? null : (row?.stripeAccountId ?? null);
  },
});

export const storeCheck = internalMutation({
  args: {
    ...connectedAccountArgs,
    startedAt: v.number(),
    cardPaymentsActive: v.boolean(),
    requirementsDue: v.array(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { connectedAccountId, startedAt, cardPaymentsActive, requirementsDue }) => {
    const row = await ctx.db.get('connectedAccounts', connectedAccountId);
    if (row === null || row.status === 'disconnected') return null;
    if (row.checkedAt !== undefined && startedAt < row.checkedAt) return null;
    const answersRequest = row.checkRequestedAt === undefined || startedAt >= row.checkRequestedAt;
    const wasActive = row.status === 'active' || row.status === 'restricted';
    await ctx.db.patch('connectedAccounts', connectedAccountId, {
      status: cardPaymentsActive ? 'active' : wasActive ? 'restricted' : 'onboarding',
      requirementsDue,
      checkedAt: startedAt,
      checkFailed: row.checkFailed && !answersRequest,
      updatedAt: Date.now(),
    });
    if (row.status === 'active' && !cardPaymentsActive) {
      await ctx.scheduler.runAfter(0, internal.payments.expireOpenCheckouts, {
        organizationId: row.organizationId,
      });
    }
    return null;
  },
});

export const storeFailedCheck = internalMutation({
  args: { ...connectedAccountArgs, startedAt: v.number() },
  returns: v.null(),
  handler: async (ctx, { connectedAccountId, startedAt }) => {
    const row = await ctx.db.get('connectedAccounts', connectedAccountId);
    if (row === null || row.status === 'disconnected') return null;
    if (row.checkedAt !== undefined && row.checkedAt > startedAt) return null;
    await ctx.db.patch('connectedAccounts', connectedAccountId, {
      checkFailed: true,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const syncAccount = internalAction({
  args: connectedAccountArgs,
  returns: v.null(),
  handler: async (ctx, { connectedAccountId }): Promise<null> => {
    const startedAt = Date.now();
    const stripeAccountId: string | null = await ctx.runQuery(
      internal.stripeConnect.stripeAccountIdOf,
      { connectedAccountId },
    );
    if (stripeAccountId === null) return null;

    let account: StripeAccountStatus;
    try {
      account = await stripeGateway(ctx).accounts.retrieve(stripeAccountId);
    } catch (error) {
      console.error(
        `Stripe account check failed for ${connectedAccountId}: ${gatewayFailureReason(error)}`,
      );
      await ctx.runMutation(internal.stripeConnect.storeFailedCheck, {
        connectedAccountId,
        startedAt,
      });
      return null;
    }
    await ctx.runMutation(internal.stripeConnect.storeCheck, {
      connectedAccountId,
      startedAt,
      cardPaymentsActive: account.cardPaymentsActive,
      requirementsDue: account.requirementsDue,
    });
    return null;
  },
});
