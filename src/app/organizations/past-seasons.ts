import { latestDueFinishDay } from '../../../convex/lib/autoArchive';
import { dateAtUtcMinus12 } from '../../../convex/lib/registration';

interface DatedSeason {
  endDate: string;
  /** Absent on a public row, which is always published. */
  status?: 'draft' | 'published';
}

/**
 * A published season is past once seven full days have gone by since its last day, the wait after which a finished program is archived.
 * A draft never is. Each group keeps the order given.
 */
export function splitPastSeasons<T extends DatedSeason>(
  seasons: readonly T[],
  nowMs: number,
): { current: T[]; past: T[] } {
  const latestPastEndDate = latestDueFinishDay(dateAtUtcMinus12(nowMs));
  const current: T[] = [];
  const past: T[] = [];
  for (const season of seasons) {
    const isPast = season.status !== 'draft' && season.endDate <= latestPastEndDate;
    (isPast ? past : current).push(season);
  }
  return { current, past };
}
