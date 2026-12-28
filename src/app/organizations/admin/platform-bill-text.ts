import type { PlatformBillView } from '../../../../convex/lib/platformBills';
import { formatUsd } from '../../../../convex/lib/price';
import type { AdminOrganization } from './admin-context';
import type { AlertText } from './alert-text';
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

/** Billed additions wait for every overdue bill. */
export function pausedUntilPaidText(count: number): string {
  return `Pay ${count === 1 ? 'it' : 'them'} to publish seasons and tournaments, and to add players where joining is free.`;
}

/** An org admin gets a link to the Payments page after it. */
export function billPastDueLine(viewerIsOrgAdmin: boolean): string {
  const pastDue = "Your organization's platform bill is past due.";
  return viewerIsOrgAdmin ? pastDue : `${pastDue} Ask an org admin to pay it.`;
}

/** `payBillHref` is the Payments page, or `null` for a viewer who is not an org admin. */
export function pastDueBillText(
  payBillHref: string | null,
): Pick<AlertText, 'description' | 'payBillHref'> {
  return { description: billPastDueLine(payBillHref !== null), payBillHref };
}
