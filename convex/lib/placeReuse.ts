// Imports only files that import nothing from the server, so the app can import it.
import { dateAtUtcMinus12, startOfDateAtUtcMinus12 } from './registration';

/** What ends the reuse of paid places in a season or a tournament. */
export interface PlaceReuseLimits {
  startDate: string;
  /** Only a season has it, once a game is published. */
  earliestPublishedGameDate?: string | undefined;
  /** Only a tournament has it, once its first game is made. */
  firstGameAt?: number | undefined;
  /** Only a tournament has it, once a start date that has come moves later. */
  firstStartAt?: number | undefined;
}

interface MovableStart extends PlaceReuseLimits {
  /** The start date still ahead when one that had already come was saved over it, such as by mistake. */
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

/** The earlier of the start date and the earliest date any game has had while published. */
export const placeReuseCutoffDate = ({
  startDate,
  earliestPublishedGameDate = startDate,
}: Pick<PlaceReuseLimits, 'startDate' | 'earliestPublishedGameDate'>): string =>
  earliestPublishedGameDate < startDate ? earliestPublishedGameDate : startDate;

const hasCome = (date: string, nowMs: number) => startOfDateAtUtcMinus12(date) <= nowMs;

/**
 * What a tournament whose start date moves to `nextStartDate` now keeps. The start date can move back after a roster
 * changes, so one that came while it was held ends the reuse for good.
 */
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

/** Whether the paid place of a player who leaves at `leftAtMs` passes to another player of the team. */
export function placePassesOn(limits: PlaceReuseLimits, leftAtMs: number): boolean {
  const { firstGameAt = Infinity, firstStartAt = Infinity } = limits;
  return (
    dateAtUtcMinus12(leftAtMs) < placeReuseCutoffDate(limits) &&
    leftAtMs < Math.min(firstGameAt, firstStartAt)
  );
}
