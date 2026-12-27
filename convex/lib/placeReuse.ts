// Imports only files that import nothing from the server, so the app can import it.
import { dateAtUtcMinus12, type SeasonDates } from './registration';

/** Whether the paid place of a player who leaves at `leftAtMs` passes to another player of the team. */
export function placePassesOn(
  { startDate }: Pick<SeasonDates, 'startDate'>,
  leftAtMs: number,
): boolean {
  return dateAtUtcMinus12(leftAtMs) < startDate;
}
