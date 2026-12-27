// Imports only a file that imports nothing from the server, so the app can import it.
import { formatUsd } from './price';

export interface LabelledPrice {
  label?: string;
  cents: number;
}

/** "Team $400.00 · Player $60.00". A price of 0 is no price, and with none the line reads "Free". */
export function priceLine(prices: readonly LabelledPrice[], feeShownToPayer = false): string {
  const charged = prices
    .filter(({ cents }) => cents > 0)
    .map(({ label, cents }) => (label ? `${label} ${formatUsd(cents)}` : formatUsd(cents)));
  if (charged.length === 0) return 'Free';
  const line = charged.join(' · ');
  return feeShownToPayer ? `${line} plus a platform fee` : line;
}
