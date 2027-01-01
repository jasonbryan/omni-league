import type { PublicLeagueStandings } from '../../../convex/lib/publicPage';
import { ordinalText } from '../organizations/ordinal';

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
