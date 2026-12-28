import type { Doc } from '../_generated/dataModel';
import type { QueryCtx } from '../_generated/server';
import { offlineRegistrationPayment } from './offlinePayments';
import { newestRegistrationPayment } from './payments';

export interface ClassCredit {
  creditCents: number;
  payments: readonly Doc<'payments'>[];
  /** The classes an organizer marked paid offline. */
  marks: readonly Doc<'offlinePayments'>[];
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
  /** Whether a payment, a mark, or a billed fee has taken this person's floor. A refund gives none of it back. */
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
  const refs = replaced.map(({ _id }) => ({ trainingRegistrationId: _id }));
  const [newest, offline] = await Promise.all([
    Promise.all(refs.map((ref) => newestRegistrationPayment(ctx, ref, 'paid'))),
    Promise.all(refs.map((ref) => offlineRegistrationPayment(ctx, ref))),
  ]);
  const payments = newest.filter((payment) => payment !== null);
  const marks = offline.filter((mark) => mark !== null);
  if (payments.length + marks.length === 0) return null;
  const kept = [...payments.map(keptCents), ...marks.map(({ base }) => base)];
  return { creditCents: kept.reduce((total, cents) => total + cents, 0), payments, marks };
}
