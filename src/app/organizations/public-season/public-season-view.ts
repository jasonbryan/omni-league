import type {
  PublicLeagueStandings,
  PublicSeasonPage,
  PublicSeasonSchedule,
  PublicTeams,
} from '../../../../convex/lib/publicPage';

/** The validator's type, not the handler's: a copy saved before a field existed lacks its optional fields. */
export type PublicSeasonData = PublicSeasonPage;

export type PublicSeasonTeams = PublicTeams;

/** The section answers for itself, so the rest of the page shows without it. `not-saved` is offline with no saved copy. */
export type PublicSeasonScheduleView =
  | { state: 'answered'; games: PublicSeasonSchedule }
  | { state: 'loading' | 'failed' | 'not-saved' };

/** `null` is a season with no standings to read, and no `rows` one with no published game: both hide the section. */
export type PublicSeasonStandingsView =
  | { state: 'answered'; standings: PublicLeagueStandings | null }
  | { state: 'loading' | 'failed' | 'not-saved' };

export interface PublicSeasonView {
  season: PublicSeasonData;
  teams: PublicSeasonTeams;
}
