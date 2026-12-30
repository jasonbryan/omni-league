import type { Doc, Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import type { FeeLimit, FirstBillLimit } from './billedFeeLimit';
import { canBeBilled, connectedAccountOf } from './connectedAccounts';
import { MIN_BILL_CENTS, nextBillRunAt, type PlatformBillStatus } from './platformBills';

type Ctx = Pick<QueryCtx, 'db'>;

export const BILLED_FEE_CAP_CENTS = 10_000;

export const BILLED_FEE_GROUPS_READ = 200;
/** One bill closes a month, and one more at a disconnect, so this is close to ten years of them. */
const UNPAID_BILLS_READ = 120;

/** A `void` bill forgives its fees, and a `paid` one ends the cap. */
const UNPAID_STATUSES = [
  'draft',
  'open',
  'past_due',
  'uncollectible',
] as const satisfies readonly PlatformBillStatus[];

interface UnpaidFees {
  pendingCents: number;
  /** The pending fees and those on a bill that is not paid. */
  owedCents: number;
  /** Whether more is owed than was read. */
  more: boolean;
}

const sumOf = (rows: readonly { amountCents: number }[]) =>
  rows.reduce((sum, { amountCents }) => sum + amountCents, 0);

const billsWith = (ctx: Ctx, organizationId: Id<'organizations'>, status: PlatformBillStatus) =>
  ctx.db
    .query('platformBills')
    .withIndex('by_organizationId_and_status', (q) =>
      q.eq('organizationId', organizationId).eq('status', status),
    );

async function hasPaidBill(ctx: Ctx, organizationId: Id<'organizations'>): Promise<boolean> {
  return (await billsWith(ctx, organizationId, 'paid').first()) !== null;
}

/** A bill holds the sum of its groups, so its groups are not read. */
async function unpaidFees(ctx: Ctx, organizationId: Id<'organizations'>): Promise<UnpaidFees> {
  const pending = await ctx.db
    .query('billedFeeGroups')
    .withIndex('by_organizationId_and_status', (q) =>
      q.eq('organizationId', organizationId).eq('status', 'pending'),
    )
    .take(BILLED_FEE_GROUPS_READ + 1);
  const bills: Doc<'platformBills'>[][] = await Promise.all(
    UNPAID_STATUSES.map((status) =>
      billsWith(ctx, organizationId, status).take(UNPAID_BILLS_READ + 1),
    ),
  );
  const pendingCents = sumOf(pending);
  return {
    pendingCents,
    owedCents: pendingCents + sumOf(bills.flat()),
    more:
      pending.length > BILLED_FEE_GROUPS_READ ||
      bills.some(({ length }) => length > UNPAID_BILLS_READ),
  };
}

/** Whether a new fee would take the organization over the cap, which its first paid bill ends. Call it in the transaction that bills the fee, so two at once cannot both pass. */
export async function passesBilledFeeCap(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
  newFeeCents: number,
): Promise<boolean> {
  if (newFeeCents === 0 || (await hasPaidBill(ctx, organizationId))) return false;
  const { owedCents, more } = await unpaidFees(ctx, organizationId);
  return more || owedCents + newFeeCents > BILLED_FEE_CAP_CENTS;
}

/** Only for someone who may open the Payments page: the caller has checked that. */
export async function feeLimitOf(ctx: Ctx, organizationId: Id<'organizations'>): Promise<FeeLimit> {
  const lift = await liftOf(ctx, organizationId);
  return { capCents: BILLED_FEE_CAP_CENTS, ...(lift !== null && { lift }) };
}

async function liftOf(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<FeeLimit['lift'] | null> {
  if ((await billsWith(ctx, organizationId, 'open').first()) !== null) return { by: 'pay_bill' };
  if (!canBeBilled(await connectedAccountOf(ctx, organizationId))) return { by: 'set_up_stripe' };
  const { pendingCents } = await unpaidFees(ctx, organizationId);
  if (pendingCents < MIN_BILL_CENTS) return null;
  return { by: 'next_bill', sentAt: nextBillRunAt(Date.now()) };
}

/** Absent once a bill is paid. */
export async function firstBillLimitField(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<{ firstBillLimit?: FirstBillLimit }> {
  if (await hasPaidBill(ctx, organizationId)) return {};
  const { owedCents, more } = await unpaidFees(ctx, organizationId);
  return {
    firstBillLimit: { capCents: BILLED_FEE_CAP_CENTS, owedCents, ...(more && { more }) },
  };
}
