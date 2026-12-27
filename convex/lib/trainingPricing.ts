// Imports only files that import nothing from the server, so the app can import it.
import { centsOf, type PriceField, type Prices } from './priceFields';

export type TrainingPriceField = 'seriesPrice' | 'classPrice';

/** Absent and 0 are both no price. */
export type TrainingPrices = Partial<
  Record<'seriesPriceCents' | 'classPriceCents', number | undefined>
>;

export const TRAINING_PRICES_LOCKED_MESSAGE = "Prices can't change after someone has registered.";

export const SINGLE_CLASS_NOT_ALLOWED = {
  field: 'classPrice',
  code: 'singleClassNotAllowed',
  message: "Use $0. People can't register for a single class of this training program.",
} as const;

const SERIES_PRICE: PriceField<'seriesPrice'> = {
  field: 'seriesPrice',
  label: 'Series price',
  name: 'series price',
  players: 1,
};
const CLASS_PRICE: PriceField<'classPrice'> = {
  field: 'classPrice',
  label: 'Class price',
  name: 'class price',
  players: 1,
};

export const TRAINING_PRICE_FIELDS: readonly PriceField<TrainingPriceField>[] = [
  SERIES_PRICE,
  CLASS_PRICE,
];

interface SingleClassRule {
  pattern?: { allowSingleRegistration: boolean } | undefined;
}

export function takesSingleClasses({ pattern }: SingleClassRule): boolean {
  return pattern?.allowSingleRegistration === true;
}

/** The prices an organizer can set: a class price only while people can register for one class. */
export function offeredTrainingPrices(
  training: SingleClassRule,
): readonly PriceField<TrainingPriceField>[] {
  return takesSingleClasses(training) ? TRAINING_PRICE_FIELDS : [SERIES_PRICE];
}

export function everyTrainingPrice(prices: Prices): Required<TrainingPrices> {
  return {
    seriesPriceCents: centsOf(prices, 'seriesPrice'),
    classPriceCents: centsOf(prices, 'classPrice'),
  };
}
