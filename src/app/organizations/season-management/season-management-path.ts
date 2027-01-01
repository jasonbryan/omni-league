import { leaguePath } from '../league/league-path';

export function seasonManagementPath(
  orgSlug: string,
  leagueSlug: string,
  seasonSlug: string,
): string {
  return `${leaguePath(orgSlug, leagueSlug)}/seasons/${encodeURIComponent(seasonSlug)}`;
}
