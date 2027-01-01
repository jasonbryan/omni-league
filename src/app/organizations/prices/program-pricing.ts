import type { PriceRule, Prices } from '../../../../convex/lib/priceFields';
import type { PriceTexts } from './price-text';

export interface ProgramPricing {
  rules: readonly PriceRule[];
  prices: Prices;
  floorCents: number | undefined;
  locked: boolean;
  available: boolean;
  texts: PriceTexts;
}

export type SavePrices = (change: { prices: Prices; expected: Prices }) => Promise<unknown>;
