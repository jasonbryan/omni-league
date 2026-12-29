import type { Id } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { hasOrgAdminRole } from '../lib/access';
import { stripeNotActive } from '../lib/paymentRefusal';
import { paymentsPath } from '../lib/paymentsPath';
import { availabilityOf } from './takesPayments';

type Ctx = Pick<QueryCtx, 'auth' | 'db'>;

/** Refuses to publish what people register for until the organization can be paid and billed. A free program needs it too, because its fees go on the platform bill. */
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
