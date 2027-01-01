import type { LeagueStatus } from '../../../../convex/lib/leagueStatus';
import type { ProgramType } from '../../../../convex/lib/programs';
import {
  canEnd,
  programStatus,
  type ProgramRun,
  type ShownProgramStatus,
} from '../../../../convex/lib/programStatus';
import {
  SPORT_NAMES,
  sportName,
  sportSegment,
  sportFromSegment,
  type Sport,
} from '../../../../convex/lib/sports';

interface StatusChoice {
  status: ShownProgramStatus;
  param: string;
  label: string;
}

export const PROGRAM_STATUSES: readonly StatusChoice[] = [
  { status: 'draft', param: 'draft', label: 'Draft' },
  { status: 'published', param: 'published', label: 'Published' },
  { status: 'inProgress', param: 'in-progress', label: 'In progress' },
  { status: 'ended', param: 'ended', label: 'Ended' },
  { status: 'archived', param: 'archived', label: 'Archived' },
];

export function statusChoicesOf(type: ProgramType): readonly StatusChoice[] {
  return PROGRAM_STATUSES.filter(({ status }) => status !== 'ended' || canEnd(type));
}

export interface ProgramLocation {
  locationId: string;
  name: string;
}

export interface ProgramFacts {
  status: LeagueStatus;
  runs: readonly ProgramRun[];
  sport: Sport;
  locations: readonly ProgramLocation[];
}

export interface ProgramFilterParams {
  status: string | null;
  sport: string | null;
  location: string | null;
}

export const NO_PROGRAM_FILTERS: Readonly<ProgramFilterParams> = {
  status: null,
  sport: null,
  location: null,
};

export interface FilterOption {
  value: string;
  label: string;
}

export type StatusCounts = Readonly<Record<ShownProgramStatus | 'all', number>>;

export interface FilteredPrograms<T> {
  status: ShownProgramStatus | undefined;
  sport: Sport | undefined;
  location: string | undefined;
  isSet: boolean;
  statusChoices: readonly StatusChoice[];
  sportOptions: readonly FilterOption[];
  locationOptions: readonly FilterOption[];
  total: number;
  counts: StatusCounts;
  matching: readonly (T & { shownStatus: ShownProgramStatus })[];
}

const asChoice = (options: FilterOption[]) => (options.length > 1 ? options : []);

export function filterPrograms<T extends ProgramFacts>(
  type: ProgramType,
  rows: readonly T[],
  params: ProgramFilterParams,
  nowMs: number,
): FilteredPrograms<T> {
  const sports = new Set(rows.map((row) => row.sport));
  const sportOptions = asChoice(
    (Object.keys(SPORT_NAMES) as Sport[])
      .filter((sport) => sports.has(sport))
      .map((sport) => ({ value: sportSegment(sport), label: sportName(sport) })),
  );
  const locations = new Map(
    rows.flatMap((row) => row.locations.map(({ locationId, name }) => [locationId, name])),
  );
  const locationOptions = asChoice(
    [...locations]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'en-US')),
  );
  const offered = (options: readonly FilterOption[], value: string | null) =>
    options.find((option) => option.value === value)?.value;
  const statusChoices = statusChoicesOf(type);
  const status = statusChoices.find(({ param }) => param === params.status)?.status;
  const sportValue = offered(sportOptions, params.sport);
  const sport = sportValue === undefined ? undefined : sportFromSegment(sportValue);
  const location = offered(locationOptions, params.location);
  const inPlace = rows
    .filter(
      (row) =>
        (sport === undefined || row.sport === sport) &&
        (location === undefined || row.locations.some((held) => held.locationId === location)),
    )
    .map((row) => ({
      ...row,
      shownStatus: programStatus({ type, status: row.status }, row.runs, nowMs),
    }));
  const withStatus = (wanted: ShownProgramStatus | undefined) =>
    inPlace.filter(({ shownStatus }) =>
      wanted === undefined ? shownStatus !== 'archived' : shownStatus === wanted,
    );
  const count = (wanted?: ShownProgramStatus) => withStatus(wanted).length;
  return {
    status,
    sport,
    location,
    isSet: status !== undefined || sport !== undefined || location !== undefined,
    statusChoices,
    sportOptions,
    locationOptions,
    total: rows.length,
    counts: {
      all: count(),
      draft: count('draft'),
      published: count('published'),
      inProgress: count('inProgress'),
      ended: count('ended'),
      archived: count('archived'),
    },
    matching: withStatus(status),
  };
}

export function filterQueryString(params: ProgramFilterParams): string {
  return (['status', 'sport', 'location'] as const)
    .flatMap((name) => {
      const value = params[name];
      return value === null ? [] : [`${name}=${encodeURIComponent(value)}`];
    })
    .join('&');
}
