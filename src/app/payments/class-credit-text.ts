import { formatUsd } from '../../../convex/lib/price';

export const CLASSES_COVER_SERIES = 'Your classes cover the series.';

export const classCreditText = (creditCents: number): string =>
  `${formatUsd(creditCents)} credit for classes you've paid for`;
