// What a stat line holds and when a game takes one. Imports only `convex/values` and `convex/lib` files that import nothing from the server, so the app can import it.
import { v, type Infer } from 'convex/values';
import { addCalendarDays, startOfDateAtUtcMinus12 } from './registration';
import { STAT_FIELDS, wholeNumberIssue, type Sport, type StatField } from './sports';

const DAY_MS = 24 * 60 * 60 * 1000;

export const CAPTAIN_STAT_LINES_DAYS = 7;

export const STAT_LINE_MESSAGES = {
  noResult: 'Stat lines open once the game has a score.',
  forfeit: 'A forfeited game has no stat lines.',
  statLinesLocked: 'Stat lines for this game are locked.',
  statLinesChanged:
    'Someone else changed these stat lines first. Save again to replace them, or cancel to see them.',
  entryNotActive: (name: string) => `${name} can't have a stat line until their fee is paid.`,
  entryNotRostered: (name: string) => `${name} is no longer on the roster.`,
  alreadyHasLine: (name: string) => `${name} already has a stat line for this game.`,
  unknownStatField: 'This stat does not fit the sport.',
} as const;

export const statFieldValidator = v.object({ key: v.string(), label: v.string() });

/** By field key. A field left blank has no value here, and shows as 0. */
export const statValuesValidator = v.record(v.string(), v.number());

export type StatValues = Infer<typeof statValuesValidator>;

export const statFieldsOf = (sport: Sport): readonly StatField[] => STAT_FIELDS[sport];

export const statValueError = wholeNumberIssue;

export type StatValueRefusal =
  | { code: 'unknownStatField'; message: string }
  | { code: 'invalidStatValue'; message: string; field: string };

export function checkStatValues(
  fields: readonly StatField[],
  values: StatValues,
): StatValueRefusal | null {
  for (const [field, value] of Object.entries(values)) {
    if (!fields.some(({ key }) => key === field)) {
      return { code: 'unknownStatField', message: STAT_LINE_MESSAGES.unknownStatField };
    }
    const message = statValueError(value);
    if (message !== null) return { code: 'invalidStatValue', message, field };
  }
  return null;
}

/** Leaves out a value whose field the sport no longer has. */
export function shownStatValues(fields: readonly StatField[], values: StatValues): StatValues {
  return Object.fromEntries(
    Object.entries(values).filter(([field]) => fields.some(({ key }) => key === field)),
  );
}

/** `null` for a game with a played result; `result` is `null` for a game with none. */
export function gameTakesNoStatLines(
  result: { forfeitTeamId?: string | null | undefined } | null,
): { code: 'noResult' | 'forfeit'; message: string } | null {
  if (result === null) return { code: 'noResult', message: STAT_LINE_MESSAGES.noResult };
  return result.forfeitTeamId == null
    ? null
    : { code: 'forfeit', message: STAT_LINE_MESSAGES.forfeit };
}

/** The first moment a save is refused. A corrected result starts the captain's days again. */
export function statLinesLockAt({
  resultEnteredAt,
  seasonEndDate,
  organizes,
}: {
  resultEnteredAt: number;
  seasonEndDate: string;
  organizes: boolean;
}): number {
  const captainLockAt = resultEnteredAt + CAPTAIN_STAT_LINES_DAYS * DAY_MS;
  if (!organizes) return captainLockAt;
  return Math.max(captainLockAt, startOfDateAtUtcMinus12(addCalendarDays(seasonEndDate, 1)));
}
