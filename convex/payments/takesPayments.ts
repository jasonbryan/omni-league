import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { connectedAccountOf } from '../lib/connectedAccounts';
import { paymentsUnavailable } from '../lib/paymentRefusal';
import { paymentsAvailability, type PaymentsAvailability } from './availability';

type Ctx = Pick<QueryCtx, 'db'>;

export async function availabilityOf(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<PaymentsAvailability> {
  return paymentsAvailability(await connectedAccountOf(ctx, organizationId));
}

export async function assertTakesPayments(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<void> {
  if ((await availabilityOf(ctx, organizationId)) !== 'unavailable') return;
  const organization = await ctx.db.get('organizations', organizationId);
  if (!organization) throw new Error('No organization has this id');
  throw paymentsUnavailable(organization.name);
}
