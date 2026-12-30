import { dateAtUtcMinus12 } from '../../../../convex/lib/registration';
import {
  SPORT_NAMES,
  sportName,
  sportSegment,
  sportFromSegment,
  type Sport,
} from '../../../../convex/lib/sports';

export type ProgramStatus = 'draft' | 'published' | 'inProgress' | 'ended';

export const PROGRAM_STATUSES: readonly {
  status: ProgramStatus;
  /** The value in the address. */
  param: string;
  label: string;
}[] = [
  { status: 'draft', param: 'draft', label: 'Draft' },
  { status: 'published', param: 'published', label: 'Published' },
  { status: 'inProgress', param: 'in-progress', label: 'In progress' },
  { status: 'ended', param: 'ended', label: 'Ended' },
];

export interface ProgramRun {
  startDate: string;
  endDate: string;
}

export interface ProgramLocation {
  locationId: string;
  name: string;
}

export interface ProgramFacts {
  publication: 'draft' | 'published';
  /** A league has one for each published season; any other program has one, or none without dates. */
  runs: readonly ProgramRun[];
  sport: Sport;
  locations: readonly ProgramLocation[];
}

export function runsOf(dates: {
  startDate?: string | undefined;
  endDate?: string | undefined;
}): ProgramRun[] {
  const { startDate, endDate } = dates;
  return startDate === undefined || endDate === undefined ? [] : [{ startDate, endDate }];
}

export function programStatus(
  publication: ProgramFacts['publication'],
  runs: readonly ProgramRun[],
  nowMs: number,
): ProgramStatus {
  if (publication !== 'published') return 'draft';
  const today = dateAtUtcMinus12(nowMs);
  if (runs.some((run) => run.startDate <= today && today <= run.endDate)) return 'inProgress';
  return runs.length > 0 && runs.every((run) => run.endDate < today) ? 'ended' : 'published';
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

export type StatusCounts = Readonly<Record<ProgramStatus | 'all', number>>;

export interface FilteredPrograms<T> {
  /** The filters in force: an unknown value, or one for a choice that is not offered, is not set. */
  status: ProgramStatus | undefined;
  sport: Sport | undefined;
  location: string | undefined;
  isSet: boolean;
  /** Empty when the programs share one sport, so there is nothing to choose. */
  sportOptions: readonly FilterOption[];
  locationOptions: readonly FilterOption[];
  /** Every program in the list, whatever the filters. */
  total: number;
  /** Within the chosen sport and location. */
  counts: StatusCounts;
  matching: readonly (T & { shownStatus: ProgramStatus })[];
}

const asChoice = (options: FilterOption[]) => (options.length > 1 ? options : []);

export function filterPrograms<T extends ProgramFacts>(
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
  const status = PROGRAM_STATUSES.find(({ param }) => param === params.status)?.status;
  const sportValue = offered(sportOptions, params.sport);
  const sport = sportValue === undefined ? undefined : sportFromSegment(sportValue);
  const location = offered(locationOptions, params.location);
  const inPlace = rows
    .filter(
      (row) =>
        (sport === undefined || row.sport === sport) &&
        (location === undefined || row.locations.some((held) => held.locationId === location)),
    )
    .map((row) => ({ ...row, shownStatus: programStatus(row.publication, row.runs, nowMs) }));
  const count = (wanted: ProgramStatus) => inPlace.filter((r) => r.shownStatus === wanted).length;
  return {
    status,
    sport,
    location,
    isSet: status !== undefined || sport !== undefined || location !== undefined,
    sportOptions,
    locationOptions,
    total: rows.length,
    counts: {
      all: inPlace.length,
      draft: count('draft'),
      published: count('published'),
      inProgress: count('inProgress'),
      ended: count('ended'),
    },
    matching: inPlace.filter((row) => status === undefined || row.shownStatus === status),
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
