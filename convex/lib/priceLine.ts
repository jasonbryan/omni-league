import { formatUsd } from './price';

export interface LabelledPrice {
  label?: string;
  cents: number;
}

export function priceLine(prices: readonly LabelledPrice[], feeShownToPayer = false): string {
  const charged = prices
    .filter(({ cents }) => cents > 0)
    .map(({ label, cents }) => (label ? `${label} ${formatUsd(cents)}` : formatUsd(cents)));
  if (charged.length === 0) return 'Free';
  const line = charged.join(' · ');
  return feeShownToPayer ? `${line} plus a platform fee` : line;
}
