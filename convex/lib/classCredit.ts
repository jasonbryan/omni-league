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

/** What was paid for one participant's single-class registrations, which a series would replace; `null` where none is paid. */
export async function classCreditOf(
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
