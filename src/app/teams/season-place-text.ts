import type { PublicLeagueStandings } from '../../../convex/lib/publicPage';
import { ordinalText } from '../organizations/ordinal';

/** A team's place in its season's table, such as "Tied for 2nd of 4", found by its name, which no other team of the season has. */
export function seasonPlaceText(
  standings: PublicLeagueStandings | null | undefined,
  teamName: string,
): string | null {
  if (!standings?.hasResult) return null;
  const own = standings.rows.find((row) => row.name === teamName);
  if (!own) return null;
  const shared = standings.rows.filter((row) => row.place === own.place).length > 1;
  const place = ordinalText(own.place);
  return `${shared ? `Tied for ${place}` : place} of ${standings.rows.length}`;
}
