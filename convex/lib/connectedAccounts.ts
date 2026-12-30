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
  v.literal('disconnected'),
);

export type ConnectedAccountStatus = Infer<typeof connectedAccountStatusValidator>;

export const connectedAccountViewValidator = v.object({
  connected: v.boolean(),
  status: v.union(v.null(), ...ONBOARDED_STATUSES),
  requirementsAreDue: v.boolean(),
  checking: v.boolean(),
  checkFailed: v.boolean(),
  /** Beside `connected: false`, because an earlier release of the page has no words for another status. */
  disconnected: v.optional(v.literal(true)),
});

export type ConnectedAccountView = Infer<typeof connectedAccountViewValidator>;

export const connectedAccountFields = {
  organizationId: v.id('organizations'),
  stripeAccountId: v.optional(v.string()),
  /** Which of the organization's accounts this is, from 2. Absent for the first. */
  accountNumber: v.optional(v.number()),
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

/** The newest one. An older one is disconnected, and stays for the events of its own payments. */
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

/** Whether the platform can send the organization a bill: Stripe has once let the account take payments. */
export function canBeBilled(
  account: Doc<'connectedAccounts'> | null,
): account is Doc<'connectedAccounts'> & { stripeAccountId: string } {
  return (
    account?.stripeAccountId !== undefined &&
    (account.status === 'active' || account.status === 'restricted')
  );
}

/** Whether the organization has disconnected its account, and no other can be billed yet. */
export function awaitsReconnect(account: Doc<'connectedAccounts'> | null): boolean {
  if (account === null || canBeBilled(account)) return false;
  return account.status === 'disconnected' || account.accountNumber !== undefined;
}

/** Whether Stripe can no longer tell the platform what became of a pending payment. */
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

/** What the Payments page may read: never the account id, the contact email, or a requirement. */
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
