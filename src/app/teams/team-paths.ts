export function teamPath(teamId: string): string {
  return `/app/teams/${encodeURIComponent(teamId)}`;
}

function registerPath(
  orgSlug: string,
  leagueSlug: string,
  seasonSlug: string,
  way: string,
): string {
  return `/app/register/${[orgSlug, leagueSlug, seasonSlug].map(encodeURIComponent).join('/')}/${way}`;
}

export function registerTeamPath(orgSlug: string, leagueSlug: string, seasonSlug: string): string {
  return registerPath(orgSlug, leagueSlug, seasonSlug, 'team');
}

export function registerFreeAgentPath(
  orgSlug: string,
  leagueSlug: string,
  seasonSlug: string,
): string {
  return registerPath(orgSlug, leagueSlug, seasonSlug, 'free-agent');
}

export function registerTournamentTeamPath(orgSlug: string, tournamentSlug: string): string {
  return `/app/organizations/${[orgSlug, 'tournaments', tournamentSlug].map(encodeURIComponent).join('/')}/register`;
}
