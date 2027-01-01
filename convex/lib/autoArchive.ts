import type { ProgramType } from './programs';
import { addCalendarDays } from './registration';

export const AUTO_ARCHIVED_TYPES = [
  'tournament',
  'camp',
  'training',
] as const satisfies readonly ProgramType[];

const FULL_DAYS_AFTER_FINISH = 7;

export const AUTO_ARCHIVE_RUN = { hourUTC: 12, minuteUTC: 11 } as const;

const DAY_MS = 24 * 60 * 60_000;
const RUN_MS = (AUTO_ARCHIVE_RUN.hourUTC * 60 + AUTO_ARCHIVE_RUN.minuteUTC) * 60_000;

export interface ProgramFinishDays {
  lastDay: string;
  finishDay: string;
}

export function autoArchiveDay(finishDay: string): string {
  return addCalendarDays(finishDay, FULL_DAYS_AFTER_FINISH + 1);
}

export function latestDueFinishDay(today: string): string {
  return addCalendarDays(today, -FULL_DAYS_AFTER_FINISH - 1);
}

export function nextAutoArchiveRunAt(now: number): number {
  return (Math.floor((now - RUN_MS) / DAY_MS) + 1) * DAY_MS + RUN_MS;
}

export function comingAutoArchiveDay(finishDay: string, now: number): string {
  const nextRunDay = new Date(nextAutoArchiveRunAt(now)).toISOString().slice(0, 10);
  const day = autoArchiveDay(finishDay);
  return day > nextRunDay ? day : nextRunDay;
}
