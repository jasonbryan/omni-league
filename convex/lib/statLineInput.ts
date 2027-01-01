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

export function shownStatValues(fields: readonly StatField[], values: StatValues): StatValues {
  return Object.fromEntries(
    Object.entries(values).filter(([field]) => fields.some(({ key }) => key === field)),
  );
}

export function gameTakesNoStatLines(
  result: { forfeitTeamId?: string | null | undefined } | null,
): { code: 'noResult' | 'forfeit'; message: string } | null {
  if (result === null) return { code: 'noResult', message: STAT_LINE_MESSAGES.noResult };
  return result.forfeitTeamId == null
    ? null
    : { code: 'forfeit', message: STAT_LINE_MESSAGES.forfeit };
}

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
