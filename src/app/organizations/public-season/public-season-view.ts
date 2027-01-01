import type {
  PublicLeagueStandings,
  PublicSeasonPage,
  PublicSeasonSchedule,
  PublicTeams,
} from '../../../../convex/lib/publicPage';

export type PublicSeasonData = PublicSeasonPage;

export type PublicSeasonTeams = PublicTeams;

export type PublicSeasonScheduleView =
  | { state: 'answered'; games: PublicSeasonSchedule }
  | { state: 'loading' | 'failed' | 'not-saved' };

export type PublicSeasonStandingsView =
  | { state: 'answered'; standings: PublicLeagueStandings | null }
  | { state: 'loading' | 'failed' | 'not-saved' };

export interface PublicSeasonView {
  season: PublicSeasonData;
  teams: PublicSeasonTeams;
}
