import { ConvexError } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { membershipOf } from './access';
import { hasOverdueBill } from './billingRestrictions';
import { mayInOrganization } from './permissions';

type Ctx = Pick<QueryCtx, 'auth' | 'db'>;

export const ORGANIZATIONS_PER_USER = 3;
export const CONNECTED_ACCOUNTS_PER_USER = 3;
const WINDOW_DAYS = 30;
const WINDOW_MS = WINDOW_DAYS * 24 * 60 * 60 * 1000;

/** The most memberships, and the most created organizations, that one check reads the bills of. At the limit above, creating this many takes over five years. */
const ORGANIZATIONS_CHECKED = 200;

export type LimitRefusal =
  | {
      code: 'organization_limit' | 'connected_account_limit';
      limit: number;
      windowDays: number;
      /** From this moment the user is under the limit again. */
      retryAt: number;
    }
  | {
      code: 'platform_bill_past_due';
      /** Only for a user who may open the Payments page there. `mayPay` tells whether they may pay the bill themselves. */
      organization?: { name: string; slug: string; mayPay: boolean };
    };

const refused = (refusal: LimitRefusal) => new ConvexError(refusal);

/** Counts the creator too, so leaving an organization or a role there does not leave its bill behind. */
async function pastDueOrganizationsOf(
  ctx: Ctx,
  userId: Id<'users'>,
): Promise<Id<'organizations'>[]> {
  const memberships = await ctx.db
    .query('memberships')
    .withIndex('by_userId_and_organizationId', (q) => q.eq('userId', userId))
    .take(ORGANIZATIONS_CHECKED);
  const created = await ctx.db
    .query('organizations')
    .withIndex('by_createdByUserId_and_createdAt', (q) => q.eq('createdByUserId', userId))
    .order('desc')
    .take(ORGANIZATIONS_CHECKED);
  const organizationIds = new Set([
    ...memberships
      .filter(({ role }) => mayInOrganization(role, 'manageOrganization'))
      .map((row) => row.organizationId),
    ...created.map(({ _id }) => _id),
  ]);
  const checked = await Promise.all(
    [...organizationIds].map(async (id) => ((await hasOverdueBill(ctx, id)) ? [id] : [])),
  );
  return checked.flat();
}

interface OwingOrganization {
  organization: Doc<'organizations'>;
  mayPay: boolean;
}

async function withPaymentsOpenTo(
  ctx: Ctx,
  userId: Id<'users'>,
  organizationIds: Id<'organizations'>[],
): Promise<OwingOrganization[]> {
  const opened = await Promise.all(
    organizationIds.map(async (organizationId) => {
      const role = (await membershipOf(ctx, userId, organizationId))?.role;
      if (!mayInOrganization(role, 'viewPayments')) return null;
      const organization = await ctx.db.get('organizations', organizationId);
      return organization && { organization, mayPay: mayInOrganization(role, 'payPlatformBill') };
    }),
  );
  return opened.filter((owing) => owing !== null);
}

async function assertOwesNoBill(ctx: Ctx, userId: Id<'users'>): Promise<void> {
  const pastDue = await pastDueOrganizationsOf(ctx, userId);
  if (pastDue.length === 0) return;
  const [first] = (await withPaymentsOpenTo(ctx, userId, pastDue)).sort((a, b) =>
    a.organization.sortName < b.organization.sortName ? -1 : 1,
  );
  throw refused({
    code: 'platform_bill_past_due',
    ...(first !== undefined && {
      organization: {
        name: first.organization.name,
        slug: first.organization.slug,
        mayPay: first.mayPay,
      },
    }),
  });
}

/** `newest` holds at most `limit` rows of the window, newest first, so the last one is the first whose end lets the user go on. */
function assertUnderLimit(
  code: 'organization_limit' | 'connected_account_limit',
  limit: number,
  newest: { createdAt?: number }[],
): void {
  const blocking = newest.at(limit - 1)?.createdAt;
  if (blocking === undefined) return;
  throw refused({ code, limit, windowDays: WINDOW_DAYS, retryAt: blocking + WINDOW_MS });
}

/** Runs in the mutation that inserts the organization, so two at once cannot both pass. */
export async function assertMayCreateOrganization(ctx: Ctx, userId: Id<'users'>): Promise<void> {
  await assertOwesNoBill(ctx, userId);
  const newest = await ctx.db
    .query('organizations')
    .withIndex('by_createdByUserId_and_createdAt', (q) =>
      q.eq('createdByUserId', userId).gt('createdAt', Date.now() - WINDOW_MS),
    )
    .order('desc')
    .take(ORGANIZATIONS_PER_USER);
  assertUnderLimit('organization_limit', ORGANIZATIONS_PER_USER, newest);
}

/** Runs in the mutation that inserts the connected account's row, for the same reason. */
export async function assertMayConnectAccount(ctx: Ctx, userId: Id<'users'>): Promise<void> {
  await assertOwesNoBill(ctx, userId);
  const newest = await ctx.db
    .query('connectedAccounts')
    .withIndex('by_createdByUserId_and_createdAt', (q) =>
      q.eq('createdByUserId', userId).gt('createdAt', Date.now() - WINDOW_MS),
    )
    .order('desc')
    .take(CONNECTED_ACCOUNTS_PER_USER);
  assertUnderLimit('connected_account_limit', CONNECTED_ACCOUNTS_PER_USER, newest);
}
