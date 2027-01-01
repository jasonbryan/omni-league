import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { hasOrgAdminRole } from '../lib/access';
import { stripeNotActive } from '../lib/paymentRefusal';
import { paymentsPath } from '../lib/paymentsPath';
import { availabilityOf } from './takesPayments';

type Ctx = Pick<QueryCtx, 'auth' | 'db'>;

export async function assertCanPublish(
  ctx: Ctx,
  organizationId: Id<'organizations'>,
): Promise<void> {
  if ((await availabilityOf(ctx, organizationId)) !== 'unavailable') return;
  if (!(await hasOrgAdminRole(ctx, organizationId, 'viewPayments'))) throw stripeNotActive(null);
  const organization = await ctx.db.get('organizations', organizationId);
  if (!organization) throw new Error('No organization has this id');
  throw stripeNotActive(paymentsPath(organization.slug));
}
