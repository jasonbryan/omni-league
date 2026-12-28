import type { PlatformBillView } from '../../../../convex/lib/platformBills';
import { formatUsd } from '../../../../convex/lib/price';
import type { AdminOrganization } from './admin-context';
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
  pastDue,
  dueAt,
}: Pick<PlatformBillView, 'status' | 'pastDue' | 'dueAt'>): string {
  const [words, due] = pastDue ? ['Past due', 'Was due'] : [STATUS[status], 'Due'];
  return dueAt === null ? words : `${words} · ${due} ${formatDay(dueAt)}`;
}

export function overdueBillsText({
  count,
  amountCents,
}: Pick<NonNullable<AdminOrganization['overdueBills']>, 'count' | 'amountCents'>): string {
  const amount = formatUsd(amountCents);
  return count === 1
    ? `Your platform bill of ${amount} is past due.`
    : `${count} platform bills are past due, ${amount} in all.`;
}
