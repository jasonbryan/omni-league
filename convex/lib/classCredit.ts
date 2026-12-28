import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { newestRegistrationPayment } from './payments';

export interface ClassCredit {
  creditCents: number;
  payments: readonly Doc<'payments'>[];
}

/** The class price alone: a platform fee added on top of it bought no class. */
function keptCents({
  base,
  refundedAmount = 0,
  disputeStatus,
  disputeAmount = 0,
}: Doc<'payments'>): number {
  const takenBack = refundedAmount + (disputeStatus === 'lost' ? disputeAmount : 0);
  return Math.max(0, base - takenBack);
}

/** What one participant's single-class registrations have settled of the series that would replace them. */
export interface ReplacedClasses {
  /** `null` where none is paid. */
  credit: ClassCredit | null;
  /** Whether a payment or a billed fee has taken this person's floor. A refund gives none of it back. */
  floorCovered: boolean;
}

export async function replacedClassesOf(
  ctx: Pick<QueryCtx, 'db'>,
  replaced: readonly Doc<'trainingRegistrations'>[],
): Promise<ReplacedClasses> {
  const credit = await classCreditOf(ctx, replaced);
  return { credit, floorCovered: credit !== null || (await anyFeeBilled(ctx, replaced)) };
}

async function anyFeeBilled(
  ctx: Pick<QueryCtx, 'db'>,
  registrations: readonly Doc<'trainingRegistrations'>[],
): Promise<boolean> {
  for (const { _id } of registrations) {
    const fee = await ctx.db
      .query('billedFees')
      .withIndex('by_trainingRegistrationId', (q) => q.eq('trainingRegistrationId', _id))
      .first();
    if (fee !== null) return true;
  }
  return false;
}

async function classCreditOf(
  ctx: Pick<QueryCtx, 'db'>,
  replaced: readonly Doc<'trainingRegistrations'>[],
): Promise<ClassCredit | null> {
  const newest = await Promise.all(
    replaced.map(({ _id }) =>
      newestRegistrationPayment(ctx, { trainingRegistrationId: _id }, 'paid'),
    ),
  );
  const payments = newest.filter((payment) => payment !== null);
  if (payments.length === 0) return null;
  return {
    creditCents: payments.reduce((total, payment) => total + keptCents(payment), 0),
    payments,
  };
}
