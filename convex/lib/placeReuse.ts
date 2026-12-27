// Imports only files that import nothing from the server, so the app can import it.
import { dateAtUtcMinus12 } from './registration';

/** What ends the reuse of paid places in a season or a tournament. */
export interface PlaceReuseLimits {
  startDate: string;
  /** Only a tournament has it, once its first game is made. */
  firstGameAt?: number | undefined;
}

export const placeReuseLimits = ({
  startDate,
  firstGameAt,
}: PlaceReuseLimits): PlaceReuseLimits => ({ startDate, firstGameAt });

/** Whether the paid place of a player who leaves at `leftAtMs` passes to another player of the team. */
export function placePassesOn(
  { startDate, firstGameAt = Infinity }: PlaceReuseLimits,
  leftAtMs: number,
): boolean {
  return dateAtUtcMinus12(leftAtMs) < startDate && leftAtMs < firstGameAt;
}
