import type { PlatformBillView } from '../../../../convex/lib/platformBills';
import { formatDay } from './format-day';

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "2026-12" as "December 2026", the same month in every time zone. */
export function billMonthText(period: string): string {
  return MONTH.format(Date.parse(`${period}-01T00:00:00Z`));
}

const STATUS: Record<PlatformBillView['status'], string> = {
  draft: 'Preparing',
  open: 'Open',
  paid: 'Paid',
  void: 'Void',
  uncollectible: 'Uncollectible',
};

/** The due date is in the viewer's time zone. */
export function billStatusText({
  status,
  dueAt,
}: Pick<PlatformBillView, 'status' | 'dueAt'>): string {
  return dueAt === null ? STATUS[status] : `${STATUS[status]} · Due ${formatDay(dueAt)}`;
}
