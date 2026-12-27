import type { FunctionReturnType } from 'convex/server';
import { formatUsd } from '../../../convex/lib/price';
import type { api } from '../core/data/convex';

type PlayerPayments = NonNullable<FunctionReturnType<typeof api.payments.playerPayments>>;
export type NewEntryQuote = NonNullable<PlayerPayments['newEntry']>;

/**
 * What the player price means for a press that adds someone to a team: `none` pays nothing and says nothing, `covered`
 * takes a place the team payment has paid for while no payment can be taken, and `unavailable` can't add anyone.
 */
export type NewEntryPayment = 'none' | 'pay' | 'teamPaying' | 'covered' | 'unavailable';

export const TEAM_PAYING = "Your team's payment is in progress. Pay once it's done.";

export function newEntryPayment(
  payments: PlayerPayments['availability'] | null | undefined,
  quote: NewEntryQuote | null | undefined,
): NewEntryPayment {
  if (!quote || !payments || payments === 'not_configured') return 'none';
  if (payments === 'unavailable') return quote.freePrepaidSlots > 0 ? 'covered' : 'unavailable';
  return quote.teamPaymentInProgress ? 'teamPaying' : 'pay';
}

/** `payAt` is where the player price is paid later: "here" or "from the team page". */
export function newEntryNote(
  payment: NewEntryPayment,
  quote: NewEntryQuote | null | undefined,
  { organizationName, payAt }: { organizationName: string; payAt: string },
): string | null {
  if (!quote) return null;
  if (payment === 'teamPaying') return TEAM_PAYING;
  if (payment === 'covered') {
    return `Your team's payment covers this place. Pay the ${formatUsd(quote.priceCents)} player price ${payAt} once ${organizationName} takes payments.`;
  }
  return payment === 'pay' && quote.platformFeeCents !== undefined
    ? `Includes a ${formatUsd(quote.platformFeeCents)} platform fee.`
    : null;
}
