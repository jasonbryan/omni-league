// Imports only files that import nothing from the server, so the app can import it.
import { dateAtUtcMinus12, startOfDateAtUtcMinus12 } from './registration';

/** What ends the reuse of paid places in a season or a tournament. */
export interface PlaceReuseLimits {
  startDate: string;
  /** Only a tournament has it, once its first game is made. */
  firstGameAt?: number | undefined;
  /** Only a tournament has it, once a start date that has come moves later. */
  firstStartAt?: number | undefined;
}

export const placeReuseLimits = ({
  startDate,
  firstGameAt,
  firstStartAt,
}: PlaceReuseLimits): PlaceReuseLimits => ({ startDate, firstGameAt, firstStartAt });

/**
 * The `firstStartAt` of a tournament whose start date moves to `nextStartDate` now. The start date can move back after a
 * roster changes, so one that has come ends the reuse for good.
 */
export function firstStartAfterMove(
  { startDate, firstStartAt }: PlaceReuseLimits,
  nextStartDate: string,
  nowMs: number,
): number | undefined {
  const cameAt = startOfDateAtUtcMinus12(startDate);
  if (nextStartDate <= startDate || nowMs < cameAt) return firstStartAt;
  return Math.min(cameAt, firstStartAt ?? Infinity);
}

/** Whether the paid place of a player who leaves at `leftAtMs` passes to another player of the team. */
export function placePassesOn(
  { startDate, firstGameAt = Infinity, firstStartAt = Infinity }: PlaceReuseLimits,
  leftAtMs: number,
): boolean {
  return dateAtUtcMinus12(leftAtMs) < startDate && leftAtMs < Math.min(firstGameAt, firstStartAt);
}
