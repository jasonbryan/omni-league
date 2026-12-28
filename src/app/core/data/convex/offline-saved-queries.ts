import type { FunctionReference, FunctionReturnType } from 'convex/server';
import type { GenericValidator, Validator } from 'convex/values';
import {
  getCampPublicPageReturns,
  getLeagueStandingsReturns,
  getTrainingPublicPageReturns,
  getLeaguePublicPageReturns,
  getPublicPageReturns,
  getSeasonPublicPageReturns,
  getTournamentPublicPageReturns,
  publicCampsValidator,
  publicTrainingsValidator,
  publicLeagueFacetsValidator,
  publicLeaguesValidator,
  publicLocationsValidator,
  publicOpenCampSessionsValidator,
  publicOpenSeasonsValidator,
  publicOpenTournamentsValidator,
  publicSeasonScheduleValidator,
  publicSeasonsValidator,
  publicTeamsValidator,
  publicTournamentsValidator,
  searchLeaguesBySportValidator,
  searchLeaguesValidator,
  searchOrganizationsValidator,
  searchProgramsBrowseValidator,
  searchProgramsValidator,
} from '../../../../../convex/lib/publicPage';
import { api } from './api';

export interface OfflineSavedQuery {
  readonly query: FunctionReference<'query'>;
  readonly returns: GenericValidator;
  /**
   * Bump it when the result keeps its shape but changes meaning (a field now holds something else), so copies saved by the earlier
   * build are dropped. A shape change needs no bump: `returns` catches it.
   */
  readonly version: number;
}

function savedQuery<Q extends FunctionReference<'query'>>(
  query: Q,
  returns: Validator<FunctionReturnType<Q>, 'required', string>,
  version: number,
): OfflineSavedQuery {
  return { query, returns, version };
}

const ORGANIZATION_PAGE_QUERIES: readonly OfflineSavedQuery[] = [
  savedQuery(api.organizations.getPublicPage, getPublicPageReturns, 1),
  savedQuery(api.organizations.listPublicLeagues, publicLeaguesValidator, 1),
  savedQuery(api.organizations.listPublicLocations, publicLocationsValidator, 1),
  savedQuery(api.seasons.listOpenForOrganization, publicOpenSeasonsValidator, 1),
  savedQuery(api.tournaments.listPublic, publicTournamentsValidator, 1),
  savedQuery(api.tournaments.listOpenForOrganization, publicOpenTournamentsValidator, 1),
  savedQuery(api.camps.listPublic, publicCampsValidator, 1),
  savedQuery(api.camps.listOpenForOrganization, publicOpenCampSessionsValidator, 1),
  savedQuery(api.trainings.listPublic, publicTrainingsValidator, 1),
  savedQuery(api.organizations.listPublicLeagueFacets, publicLeagueFacetsValidator, 1),
];

const LEAGUE_PAGE_QUERIES: readonly OfflineSavedQuery[] = [
  savedQuery(api.leagues.getPublicPage, getLeaguePublicPageReturns, 1),
  savedQuery(api.seasons.listPublic, publicSeasonsValidator, 1),
];

const SEASON_PAGE_QUERIES: readonly OfflineSavedQuery[] = [
  savedQuery(api.seasons.getPublicPage, getSeasonPublicPageReturns, 1),
  savedQuery(api.teams.listPublic, publicTeamsValidator, 1),
  savedQuery(api.leagueGames.listPublic, publicSeasonScheduleValidator, 1),
  savedQuery(api.leagueStandings.forSeason, getLeagueStandingsReturns, 1),
];

const TOURNAMENT_PAGE_QUERIES: readonly OfflineSavedQuery[] = [
  savedQuery(api.tournaments.getPublicPage, getTournamentPublicPageReturns, 1),
];

const CAMP_PAGE_QUERIES: readonly OfflineSavedQuery[] = [
  savedQuery(api.camps.getPublicPage, getCampPublicPageReturns, 1),
];

const TRAINING_PAGE_QUERIES: readonly OfflineSavedQuery[] = [
  savedQuery(api.trainings.getPublicPage, getTrainingPublicPageReturns, 1),
];

const FIND_PAGE_QUERIES: readonly OfflineSavedQuery[] = [
  savedQuery(api.search.leagues, searchLeaguesValidator, 1),
  savedQuery(api.search.leaguesBySport, searchLeaguesBySportValidator, 1),
  savedQuery(api.search.organizations, searchOrganizationsValidator, 1),
  savedQuery(api.search.programs, searchProgramsValidator, 1),
  savedQuery(api.search.programsBrowse, searchProgramsBrowseValidator, 1),
];

/**
 * A query is listed only if it is deliberately public (no `ctx.auth` check) and its result does not depend on the caller, so a saved
 * copy never holds signed-in or per-user data. A query that reads the caller's identity, or ever may, is never listed.
 */
export const OFFLINE_SAVED_QUERIES: readonly OfflineSavedQuery[] = [
  ...ORGANIZATION_PAGE_QUERIES,
  ...LEAGUE_PAGE_QUERIES,
  ...SEASON_PAGE_QUERIES,
  ...TOURNAMENT_PAGE_QUERIES,
  ...CAMP_PAGE_QUERIES,
  ...TRAINING_PAGE_QUERIES,
  ...FIND_PAGE_QUERIES,
];
