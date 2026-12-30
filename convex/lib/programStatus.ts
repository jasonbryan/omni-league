// Imports nothing from the server, so the badge and the archive check share one rule.
import type { LeagueStatus } from './leagueStatus';
import { dateAtUtcMinus12 } from './registration';

export type ShownProgramStatus = LeagueStatus | 'inProgress' | 'ended';

export interface ProgramRun {
  startDate: string;
  endDate: string;
}

export function runsOf(dates: {
  startDate?: string | undefined;
  endDate?: string | undefined;
}): ProgramRun[] {
  const { startDate, endDate } = dates;
  return startDate === undefined || endDate === undefined ? [] : [{ startDate, endDate }];
}

export function programStatus(
  status: LeagueStatus,
  runs: readonly ProgramRun[],
  nowMs: number,
): ShownProgramStatus {
  if (status !== 'published') return status;
  const today = dateAtUtcMinus12(nowMs);
  if (runs.some((run) => run.startDate <= today && today <= run.endDate)) return 'inProgress';
  return runs.length > 0 && runs.every((run) => run.endDate < today) ? 'ended' : 'published';
}
