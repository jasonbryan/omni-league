import type { PriceRule, Prices } from '../../../../convex/lib/priceFields';
import type { PriceTexts } from './price-text';

/** What the shared Prices card shows, which each management page builds from its own program. */
export interface ProgramPricing {
  rules: readonly PriceRule[];
  prices: Prices;
  /** Undefined while the payment settings are not ready. */
  floorCents: number | undefined;
  locked: boolean;
  available: boolean;
  texts: PriceTexts;
}

/** `expected` is what the organizer saw when they typed `prices`. */
export type SavePrices = (change: { prices: Prices; expected: Prices }) => Promise<unknown>;
