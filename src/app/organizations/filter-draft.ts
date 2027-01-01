import {
  hasDivisionFilters,
  matchesDivisionFilters,
  scopedFilters,
  type DivisionFilters,
  type LeagueDivisionValues,
} from '../../../convex/lib/leagueFilters';
import type { Sport, SportCounts } from '../../../convex/lib/sports';
import { divisionFilterQuery, type FilterParam, type LeagueFacet } from './division-filters';

export function draftLeagueCount(
  facets: readonly LeagueFacet[] | undefined,
  draft: DivisionFilters,
  sportLeagueCounts: SportCounts | undefined,
  sport: Sport | undefined,
  total: number,
  filterExempt = 0,
): number | undefined {
  if (facets === undefined) return undefined;
  const filters = scopedFilters(sportLeagueCounts, sport, draft);
  if (!hasDivisionFilters(filters)) return total;
  return (
    facets.filter((facet) => matchesDivisionFilters(facet as LeagueDivisionValues, filters))
      .length + filterExempt
  );
}

export interface ListedKind {
  readonly singular: string;
  readonly plural: string;
}

export const LEAGUES: ListedKind = { singular: 'league', plural: 'leagues' };

export function showListedLabel(count: number | undefined, kind: ListedKind = LEAGUES): string {
  if (count === undefined) return `Show ${kind.plural}`;
  return `Show ${count} ${count === 1 ? kind.singular : kind.plural}`;
}

export interface HiddenInput {
  readonly name: string;
  readonly value: string;
}

export function hiddenDraftInputs(
  draft: DivisionFilters,
  shown: readonly FilterParam[],
): HiddenInput[] {
  return Object.entries(divisionFilterQuery(draft))
    .filter(([name]) => !shown.includes(name as FilterParam))
    .flatMap(([name, values]) =>
      (values as readonly (string | number)[]).map((value) => ({ name, value: String(value) })),
    );
}

export function offeredFacets(
  facets: readonly LeagueFacet[],
  applied: DivisionFilters,
): LeagueFacet[] {
  return [
    ...facets,
    ...applied.gender.map((gender) => ({ gender })),
    ...applied.playersPerSide.map((playersPerSide) => ({ playersPerSide })),
    ...applied.level.map((level) => ({ level })),
    ...applied.ageGroup.map((ageGroup) => ({ ageGroup })),
  ];
}
