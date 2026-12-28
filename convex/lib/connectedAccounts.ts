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

/** `creating`: the row exists and Stripe has not yet returned an account id for it. */
export const connectedAccountStatusValidator = v.union(
  v.literal('creating'),
  ...ONBOARDED_STATUSES,
);

export type ConnectedAccountStatus = Infer<typeof connectedAccountStatusValidator>;

export const connectedAccountViewValidator = v.object({
  connected: v.boolean(),
  status: v.union(v.null(), ...ONBOARDED_STATUSES),
  requirementsAreDue: v.boolean(),
  checking: v.boolean(),
  checkFailed: v.boolean(),
});

export type ConnectedAccountView = Infer<typeof connectedAccountViewValidator>;

export const connectedAccountFields = {
  organizationId: v.id('organizations'),
  stripeAccountId: v.optional(v.string()),
  contactEmail: v.string(),
  status: connectedAccountStatusValidator,
  requirementsDue: v.array(v.string()),
  linkAttempts: v.number(),
  checkRequestedAt: v.optional(v.number()),
  checkedAt: v.optional(v.number()),
  checkFailed: v.boolean(),
  updatedAt: v.number(),
  /** The admin whose press inserted the row. */
  ...createdByFields,
};

export async function connectedAccountOf(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<Doc<'connectedAccounts'> | null> {
  return ctx.db
    .query('connectedAccounts')
    .withIndex('by_organizationId', (q) => q.eq('organizationId', organizationId))
    .unique();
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

/** Whether the platform can send the organization a bill: Stripe has once let the account take payments. */
export function canBeBilled(
  account: Doc<'connectedAccounts'> | null,
): account is Doc<'connectedAccounts'> & { stripeAccountId: string } {
  return (
    account?.stripeAccountId !== undefined &&
    (account.status === 'active' || account.status === 'restricted')
  );
}

export function isChecking({
  checkRequestedAt,
  checkedAt,
  checkFailed,
}: Doc<'connectedAccounts'>): boolean {
  if (checkRequestedAt === undefined || checkFailed) return false;
  return checkedAt === undefined || checkRequestedAt > checkedAt;
}

/** What an org admin may read: never the account id, the contact email, or a requirement. */
export function connectedAccountView(row: Doc<'connectedAccounts'> | null): ConnectedAccountView {
  if (row === null || row.status === 'creating') {
    return {
      connected: false,
      status: null,
      requirementsAreDue: false,
      checking: false,
      checkFailed: false,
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
