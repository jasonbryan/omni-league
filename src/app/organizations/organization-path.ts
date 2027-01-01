import type { Params } from '@angular/router';
import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../../convex/_generated/api';
import { NO_DIVISION_FILTERS, type DivisionFilters } from '../../../convex/lib/leagueFilters';
import { divisionFilterQuery } from './division-filters';

export type PublicOrganizationHeader = NonNullable<
  FunctionReturnType<typeof api.organizations.getPublicPage>
>;

export type PublicLeagueRows = FunctionReturnType<
  typeof api.organizations.listPublicLeagues
>['rows'];

export type PublicLocationRows = FunctionReturnType<
  typeof api.organizations.listPublicLocations
>['rows'];

export type PublicOpenSeasonRows = FunctionReturnType<typeof api.seasons.listOpenForOrganization>;

export type PublicTournamentRows = FunctionReturnType<typeof api.tournaments.listPublic>['rows'];

export type PublicOpenTournamentRows = FunctionReturnType<
  typeof api.tournaments.listOpenForOrganization
>;

export type PublicCampRows = FunctionReturnType<typeof api.camps.listPublic>['rows'];

export type PublicOpenCampRows = FunctionReturnType<typeof api.camps.listOpenForOrganization>;

export type PublicTrainingRows = FunctionReturnType<typeof api.trainings.listPublic>['rows'];

export type PublicLeagueFacets = FunctionReturnType<
  typeof api.organizations.listPublicLeagueFacets
>;

export type PublicOrganizationPage = PublicOrganizationHeader & {
  leagues: PublicLeagueRows;
  locations: PublicLocationRows;
  openSeasons?: PublicOpenSeasonRows;
  tournaments?: PublicTournamentRows;
  openTournaments?: PublicOpenTournamentRows;
  camps?: PublicCampRows;
  openCamps?: PublicOpenCampRows;
  training?: PublicTrainingRows;
  facets?: PublicLeagueFacets;
};

export function organizationPath(slug: string): string {
  return `/organizations/${encodeURIComponent(slug)}`;
}

export type PublicSport = PublicOrganizationHeader['sports'][number];

export function sportViewPath(orgSlug: string, segment: string): string {
  return `${organizationPath(orgSlug)}/sports/${encodeURIComponent(segment)}`;
}

export type PagedList = 'leagues' | 'locations' | 'tournaments' | 'camps' | 'training';

export type ListPages = Readonly<Record<'leagues' | 'locations', number>> & {
  readonly tournaments?: number;
  readonly camps?: number;
  readonly training?: number;
};

export function listPagesQuery(
  pages: ListPages,
  sportView: boolean,
  filters: DivisionFilters = NO_DIVISION_FILTERS,
): Params {
  return {
    ...divisionFilterQuery(filters),
    ...(pages.leagues > 1 && { [sportView ? 'page' : 'leagues']: pages.leagues }),
    ...(pages.locations > 1 && { locations: pages.locations }),
    ...((pages.tournaments ?? 1) > 1 && { tournamentsPage: pages.tournaments }),
    ...((pages.camps ?? 1) > 1 && { campsPage: pages.camps }),
    ...((pages.training ?? 1) > 1 && { trainingPage: pages.training }),
  };
}

export function listPagesPath(
  slug: string,
  segment: string | undefined,
  pages: ListPages,
  filters: DivisionFilters = NO_DIVISION_FILTERS,
): string {
  const path = segment === undefined ? organizationPath(slug) : sportViewPath(slug, segment);
  const query = Object.entries(listPagesQuery(pages, segment !== undefined, filters))
    .flatMap(([name, value]) =>
      (Array.isArray(value) ? value : [value]).map((one) => `${name}=${one}`),
    )
    .join('&');
  return query ? `${path}?${query}` : path;
}

export function pageQueryFor(
  list: PagedList,
  pages: ListPages,
  sportView: boolean,
  filters: DivisionFilters = NO_DIVISION_FILTERS,
): (page: number) => Params {
  return (page) => listPagesQuery({ ...pages, [list]: page }, sportView, filters);
}
