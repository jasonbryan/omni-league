// Imports nothing from the server, so the badge and the archive check share one rule.
import type { LeagueStatus } from './leagueStatus';
import type { ProgramType } from './programs';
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

/** A league stays open for its next season, so it is never Ended. */
export const canEnd = (type: ProgramType): boolean => type !== 'league';

export function programStatus(
  { type, status }: { type: ProgramType; status: LeagueStatus },
  runs: readonly ProgramRun[],
  nowMs: number,
): ShownProgramStatus {
  if (status !== 'published') return status;
  const today = dateAtUtcMinus12(nowMs);
  if (runs.some((run) => run.startDate <= today && today <= run.endDate)) return 'inProgress';
  const ended = canEnd(type) && runs.length > 0 && runs.every((run) => run.endDate < today);
  return ended ? 'ended' : 'published';
}
