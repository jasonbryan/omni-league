// Imports nothing from the server, so the run and the page that gives its date share one rule.
import type { ProgramType } from './programs';
import { addCalendarDays } from './registration';

/** The program types that are archived by themselves. */
export const AUTO_ARCHIVED_TYPES: readonly ProgramType[] = [
  'league',
  'tournament',
  'camp',
  'training',
];

/** Whole days between the finish day and the archive day, which covers the days a captain can still edit stat lines. */
const FULL_DAYS_AFTER_FINISH = 7;

/** When the daily run archives, in UTC. The UTC-12 day turns at 12:00 UTC. */
export const AUTO_ARCHIVE_RUN = { hourUTC: 12, minuteUTC: 11 } as const;

const DAY_MS = 24 * 60 * 60_000;
const RUN_MS = (AUTO_ARCHIVE_RUN.hourUTC * 60 + AUTO_ARCHIVE_RUN.minuteUTC) * 60_000;

export interface ProgramFinishDays {
  /** The last day of the program's dates. */
  lastDay: string;
  /** The later of `lastDay` and the day its latest result was entered. */
  finishDay: string;
}

/** The first UTC-12 day on which the run archives a program that finished on `finishDay`. */
export function autoArchiveDay(finishDay: string): string {
  return addCalendarDays(finishDay, FULL_DAYS_AFTER_FINISH + 1);
}

/** The latest finish day the run archives on `today`. */
export function latestDueFinishDay(today: string): string {
  return addCalendarDays(today, -FULL_DAYS_AFTER_FINISH - 1);
}

/** The first daily run after `now`. */
export function nextAutoArchiveRunAt(now: number): number {
  return (Math.floor((now - RUN_MS) / DAY_MS) + 1) * DAY_MS + RUN_MS;
}

/** The day the program will be archived, which is the next run's once its own has passed. */
export function comingAutoArchiveDay(finishDay: string, now: number): string {
  const nextRunDay = new Date(nextAutoArchiveRunAt(now)).toISOString().slice(0, 10);
  const day = autoArchiveDay(finishDay);
  return day > nextRunDay ? day : nextRunDay;
}
