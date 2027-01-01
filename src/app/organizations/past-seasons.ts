import { latestDueFinishDay } from '../../../convex/lib/autoArchive';
import { dateAtUtcMinus12 } from '../../../convex/lib/registration';

interface DatedSeason {
  endDate: string;
  status?: 'draft' | 'published';
}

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
