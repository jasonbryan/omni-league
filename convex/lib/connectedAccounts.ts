import { type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { createdByFields } from './createdBy';

type Ctx = Pick<QueryCtx, 'db'>;

const ONBOARDED_STATUSES = [
  v.literal('onboarding'),
  v.literal('active'),
  v.literal('restricted'),
] as const;

export const connectedAccountStatusValidator = v.union(
  v.literal('creating'),
  ...ONBOARDED_STATUSES,
  v.literal('disconnected'),
);

export type ConnectedAccountStatus = Infer<typeof connectedAccountStatusValidator>;

export const connectedAccountViewValidator = v.object({
  connected: v.boolean(),
  status: v.union(v.null(), ...ONBOARDED_STATUSES),
  requirementsAreDue: v.boolean(),
  checking: v.boolean(),
  checkFailed: v.boolean(),
  disconnected: v.optional(v.literal(true)),
});

export type ConnectedAccountView = Infer<typeof connectedAccountViewValidator>;

export const connectedAccountFields = {
  organizationId: v.id('organizations'),
  stripeAccountId: v.optional(v.string()),
  accountNumber: v.optional(v.number()),
  contactEmail: v.string(),
  status: connectedAccountStatusValidator,
  requirementsDue: v.array(v.string()),
  linkAttempts: v.number(),
  checkRequestedAt: v.optional(v.number()),
  checkedAt: v.optional(v.number()),
  checkFailed: v.boolean(),
  updatedAt: v.number(),
  ...createdByFields,
};

export async function connectedAccountOf(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<Doc<'connectedAccounts'> | null> {
  return ctx.db
    .query('connectedAccounts')
    .withIndex('by_organizationId', (q) => q.eq('organizationId', organizationId))
    .order('desc')
    .first();
}

export async function connectedAccountByStripeId(
  ctx: Ctx,
  stripeAccountId: string,
): Promise<Doc<'connectedAccounts'> | null> {
  return ctx.db
    .query('connectedAccounts')
    .withIndex('by_stripeAccountId', (q) => q.eq('stripeAccountId', stripeAccountId))
    .unique();
}

export async function hasActiveAccount(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<boolean> {
  return (await connectedAccountOf(ctx, organizationId))?.status === 'active';
}

export function canBeBilled(
  account: Doc<'connectedAccounts'> | null,
): account is Doc<'connectedAccounts'> & { stripeAccountId: string } {
  return (
    account?.stripeAccountId !== undefined &&
    (account.status === 'active' || account.status === 'restricted')
  );
}

export function awaitsReconnect(account: Doc<'connectedAccounts'> | null): boolean {
  if (account === null || canBeBilled(account)) return false;
  return account.status === 'disconnected' || account.accountNumber !== undefined;
}

export async function isUnconfirmed(
  ctx: Ctx,
  { status, checkoutSessionId, stripeAccountId }: Doc<'payments'>,
): Promise<boolean> {
  if (status !== 'pending' || checkoutSessionId === undefined) return false;
  return (await connectedAccountByStripeId(ctx, stripeAccountId))?.status === 'disconnected';
}

export function isChecking({
  checkRequestedAt,
  checkedAt,
  checkFailed,
}: Doc<'connectedAccounts'>): boolean {
  if (checkRequestedAt === undefined || checkFailed) return false;
  return checkedAt === undefined || checkRequestedAt > checkedAt;
}

export function connectedAccountView(row: Doc<'connectedAccounts'> | null): ConnectedAccountView {
  if (row === null || row.status === 'creating' || row.status === 'disconnected') {
    return {
      connected: false,
      status: null,
      requirementsAreDue: false,
      checking: false,
      checkFailed: false,
      ...(awaitsReconnect(row) && { disconnected: true }),
    };
  }
  return {
    connected: true,
    status: row.status,
    requirementsAreDue: row.requirementsDue.length > 0,
    checking: isChecking(row),
    checkFailed: row.checkFailed,
  };
}
