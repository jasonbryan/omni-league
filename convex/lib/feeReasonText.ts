import type { BilledFeeReason } from './billedFees';

export type FeeParentKind = 'season' | 'tournament' | 'program';

interface ReasonWords {
  label: string;
  one: string;
  other: string;
}

interface ReasonText extends ReasonWords {
  tournament?: Partial<ReasonWords>;
  program?: Partial<ReasonWords>;
}

const KNOWN_REASONS: Record<BilledFeeReason, ReasonText> = {
  free_season: {
    label: 'Free season',
    one: 'player',
    other: 'players',
    tournament: { label: 'Free tournament' },
    program: { label: 'Free registration', one: 'registrant', other: 'registrants' },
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

const LATER_REASON: ReasonText = { label: 'Other platform fees', one: 'fee', other: 'fees' };

const COUNT = new Intl.NumberFormat('en-US');

export interface FeeReason {
  reason: string;
  count: number;
  parent: FeeParentKind;
}

export function feeReasonText({ reason, count, parent }: FeeReason): string {
  const text = REASONS.get(reason) ?? LATER_REASON;
  const { label, one, other } = parent === 'season' ? text : { ...text, ...text[parent] };
  return `${label}: ${COUNT.format(count)} ${count === 1 ? one : other}`;
}
