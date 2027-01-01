import { dateAtUtcMinus12, startOfDateAtUtcMinus12 } from './registration';

export interface PlaceReuseLimits {
  startDate: string;
  earliestPublishedGameDate?: string | undefined;
  firstGameAt?: number | undefined;
  firstStartAt?: number | undefined;
}

interface MovableStart extends PlaceReuseLimits {
  dueStartDate?: string | undefined;
}

export const placeReuseLimits = ({
  startDate,
  earliestPublishedGameDate,
  firstGameAt,
  firstStartAt,
}: PlaceReuseLimits): PlaceReuseLimits => ({
  startDate,
  earliestPublishedGameDate,
  firstGameAt,
  firstStartAt,
});

export const placeReuseCutoffDate = ({
  startDate,
  earliestPublishedGameDate = startDate,
}: Pick<PlaceReuseLimits, 'startDate' | 'earliestPublishedGameDate'>): string =>
  earliestPublishedGameDate < startDate ? earliestPublishedGameDate : startDate;

const hasCome = (date: string, nowMs: number) => startOfDateAtUtcMinus12(date) <= nowMs;

export function startAfterMove(
  { startDate, firstStartAt, dueStartDate = startDate }: MovableStart,
  nextStartDate: string,
  nowMs: number,
): Pick<MovableStart, 'firstStartAt' | 'dueStartDate'> {
  if (!hasCome(dueStartDate, nowMs)) {
    return {
      firstStartAt,
      dueStartDate: hasCome(nextStartDate, nowMs) ? dueStartDate : undefined,
    };
  }
  if (nextStartDate <= dueStartDate) return { firstStartAt, dueStartDate };
  return {
    firstStartAt: Math.min(startOfDateAtUtcMinus12(dueStartDate), firstStartAt ?? Infinity),
    dueStartDate: undefined,
  };
}

export function placePassesOn(limits: PlaceReuseLimits, leftAtMs: number): boolean {
  const { firstGameAt = Infinity, firstStartAt = Infinity } = limits;
  return (
    dateAtUtcMinus12(leftAtMs) < placeReuseCutoffDate(limits) &&
    leftAtMs < Math.min(firstGameAt, firstStartAt)
  );
}
