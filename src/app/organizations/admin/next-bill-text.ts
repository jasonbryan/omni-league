import type { BilledFeeReason } from '../../../../convex/lib/billedFees';

interface ReasonText {
  label: string;
  one: string;
  other: string;
}

const KNOWN_REASONS: Record<BilledFeeReason, ReasonText> = {
  free_season: { label: 'Free season', one: 'player', other: 'players' },
  team_only_late_addition: {
    label: 'Player added after the team paid',
    one: 'player',
    other: 'players',
  },
  shortfall: { label: "Fee a payment couldn't fully carry", one: 'payment', other: 'payments' },
  offline: { label: 'Marked paid offline', one: 'payment', other: 'payments' },
};
const REASONS = new Map<string, ReasonText>(Object.entries(KNOWN_REASONS));

/** A tab opened before a release can get a reason that only the new server knows. */
const LATER_REASON: ReasonText = { label: 'Other platform fees', one: 'fee', other: 'fees' };

const COUNT = new Intl.NumberFormat('en-US');

export function feeReasonText({ reason, count }: { reason: string; count: number }): string {
  const { label, one, other } = REASONS.get(reason) ?? LATER_REASON;
  return `${label}: ${COUNT.format(count)} ${count === 1 ? one : other}`;
}
