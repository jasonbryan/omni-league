import type { SetsPerGame } from '../../../../convex/lib/sports';
import type { ChipOption } from './chip-radio-group';

export const SETS_OPTIONS: readonly ChipOption[] = [
  { key: '1', label: '1 set' },
  { key: '3', label: '3 sets' },
];

/** The words for a value that can no longer be chosen. */
export function storedSetsText(setsPerGame: SetsPerGame | undefined): string {
  return setsPerGame === 3 ? 'Best of 3' : '1 set';
}
