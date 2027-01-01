import { formatCalendarDate } from '../../../../convex/lib/seasonInput';

export function seasonDateParts(
  startDate: string,
  endDate: string,
): { start: string; end: string | null } {
  const start = formatCalendarDate(startDate);
  if (startDate === endDate) return { start, end: null };
  const end = formatCalendarDate(endDate);
  const sameYear = startDate.slice(0, 4) === endDate.slice(0, 4);
  return { start: sameYear ? start.replace(/, \d+$/, '') : start, end };
}

export function seasonDates(startDate: string, endDate: string): string {
  const { start, end } = seasonDateParts(startDate, endDate);
  return end === null ? start : `${start} – ${end}`;
}
