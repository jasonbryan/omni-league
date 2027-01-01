import type { PriceField } from './priceFields';

export type CampSessionPrice = Partial<Record<'priceCents', number | undefined>>;

export const CAMP_SESSION_PRICE_FIELDS: readonly PriceField<'price'>[] = [
  { field: 'price', label: 'Price', name: 'session price', players: 1 },
];

export const CAMP_SESSION_PRICE_LOCKED_MESSAGE =
  "The price can't change after someone has registered.";
