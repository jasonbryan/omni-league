// Imports only `convex/values` and `convex/lib` files that import nothing from the server, so the app can import it.
import { v } from 'convex/values';
import { checkGameDate, checkGameTime, formatGameDate } from './leagueGameInput';
import { isCalendarDate } from './seasonInput';

export const MAX_START_TIMES = 10;
export const MAX_GAMES_AT_ONCE = 20;
export const MAX_MEETINGS = 4;
export const MIN_ROUND_ROBIN_TEAMS = 2;

export const roundRobinSettingsValidator = v.object({
  /** Sunday is 0, as `Date.getUTCDay` counts. */
  weekdays: v.array(v.number()),
  startTimes: v.array(v.string()),
  gamesAtOnce: v.number(),
  locationIds: v.array(v.id('locations')),
  meetings: v.number(),
  firstDate: v.string(),
  lastDate: v.string(),
  teamIds: v.array(v.id('teams')),
});

export interface RoundRobinSettings<
  TeamId extends string = string,
  LocationId extends string = string,
> {
  weekdays: readonly number[];
  startTimes: readonly string[];
  gamesAtOnce: number;
  locationIds: readonly LocationId[];
  meetings: number;
  firstDate: string;
  lastDate: string;
  teamIds: readonly TeamId[];
}

export const ROUND_ROBIN_MESSAGES = {
  weekdaysEmpty: 'Choose at least one game day.',
  timeRepeated: 'This time is already in the list.',
  gamesAtOnceInvalid: `Enter a whole number from 1 to ${MAX_GAMES_AT_ONCE}.`,
  locationsEmpty: 'Choose at least one location.',
  lastDateBeforeFirst: (firstDate: string) =>
    `Choose a date on or after the first game date, ${formatGameDate(firstDate)}.`,
  teamsTooFew: 'Choose at least two teams.',
} as const;

/** The order of the form, which is the order focus follows to the first invalid field. */
export const ROUND_ROBIN_FIELDS = [
  'weekdays',
  'startTimes',
  'gamesAtOnce',
  'locationIds',
  'firstDate',
  'lastDate',
  'teamIds',
] as const;

export type RoundRobinField = (typeof ROUND_ROBIN_FIELDS)[number];

export interface RoundRobinErrors {
  weekdays: string | null;
  /** One for each start time. */
  startTimes: (string | null)[];
  gamesAtOnce: string | null;
  locationIds: string | null;
  firstDate: string | null;
  lastDate: string | null;
  teamIds: string | null;
}

export interface RoundRobinDates {
  today: string;
  seasonEndDate: string;
}

function startTimeErrors(startTimes: readonly string[]): (string | null)[] {
  if (startTimes.length === 0) return [checkGameTime('')!.message];
  return startTimes.map((startTime, index) => {
    const invalid = checkGameTime(startTime);
    if (invalid) return invalid.message;
    return startTimes.indexOf(startTime) < index ? ROUND_ROBIN_MESSAGES.timeRepeated : null;
  });
}

function lastDateError(
  { firstDate, lastDate }: Pick<RoundRobinSettings, 'firstDate' | 'lastDate'>,
  dates: RoundRobinDates,
): string | null {
  const own = checkGameDate(lastDate, dates);
  if (own && own.code !== 'dateInPast') return own.message;
  if (isCalendarDate(firstDate) && lastDate < firstDate) {
    return ROUND_ROBIN_MESSAGES.lastDateBeforeFirst(firstDate);
  }
  return own?.message ?? null;
}

/** Whether the teams and locations are the season's is the server's to check. */
export function checkRoundRobinSettings(
  settings: RoundRobinSettings,
  dates: RoundRobinDates,
): RoundRobinErrors {
  const { weekdays, startTimes, gamesAtOnce, locationIds, firstDate, teamIds } = settings;
  const isWeekday = (day: number) => Number.isInteger(day) && day >= 0 && day <= 6;
  const wholeGames =
    Number.isInteger(gamesAtOnce) && gamesAtOnce >= 1 && gamesAtOnce <= MAX_GAMES_AT_ONCE;
  return {
    weekdays:
      weekdays.length > 0 && weekdays.every(isWeekday) ? null : ROUND_ROBIN_MESSAGES.weekdaysEmpty,
    startTimes: startTimeErrors(startTimes),
    gamesAtOnce: wholeGames ? null : ROUND_ROBIN_MESSAGES.gamesAtOnceInvalid,
    locationIds: locationIds.length > 0 ? null : ROUND_ROBIN_MESSAGES.locationsEmpty,
    firstDate: checkGameDate(firstDate, dates)?.message ?? null,
    lastDate: lastDateError(settings, dates),
    teamIds: teamIds.length >= MIN_ROUND_ROBIN_TEAMS ? null : ROUND_ROBIN_MESSAGES.teamsTooFew,
  };
}

export function roundRobinErrorOf(errors: RoundRobinErrors, field: RoundRobinField): string | null {
  return field === 'startTimes'
    ? (errors.startTimes.find((message) => message !== null) ?? null)
    : errors[field];
}

export function firstRoundRobinError(
  errors: RoundRobinErrors,
): { field: RoundRobinField; message: string } | null {
  for (const field of ROUND_ROBIN_FIELDS) {
    const message = roundRobinErrorOf(errors, field);
    if (message !== null) return { field, message };
  }
  return null;
}
