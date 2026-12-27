import type { BilledFeeReason } from './billedFees';

type FeeParent = 'season' | 'tournament';

interface ReasonText {
  label: string;
  /** Where it differs from `label`. */
  tournamentLabel?: string;
  one: string;
  other: string;
}

const KNOWN_REASONS: Record<BilledFeeReason, ReasonText> = {
  free_season: {
    label: 'Free season',
    tournamentLabel: 'Free tournament',
    one: 'player',
    other: 'players',
  },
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

export interface FeeReason {
  reason: string;
  count: number;
  parent: FeeParent;
}

export function feeReasonText({ reason, count, parent }: FeeReason): string {
  const { label, tournamentLabel = label, one, other } = REASONS.get(reason) ?? LATER_REASON;
  return `${parent === 'tournament' ? tournamentLabel : label}: ${COUNT.format(count)} ${count === 1 ? one : other}`;
}
