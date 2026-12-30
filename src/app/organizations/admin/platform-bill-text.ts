import {
  isPaymentRefusal,
  STRIPE_NOT_ACTIVE_MESSAGE,
  stripeNotActiveOf,
} from '../../../../convex/lib/paymentRefusal';
import type { PlatformBillView } from '../../../../convex/lib/platformBills';
import { formatUsd } from '../../../../convex/lib/price';
import type { AdminOrganization } from './admin-context';
import type { AlertText } from './alert-text';
import { formatDay } from './format-day';
import type { PaymentsViewer } from './payments-viewer';

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "2026-12" as "December 2026", the same month in every time zone. */
export function billMonthText(period: string): string {
  return MONTH.format(Date.parse(`${period}-01T00:00:00Z`));
}

export function billTitle({
  period,
  closedOnDisconnect,
}: Pick<PlatformBillView, 'period' | 'closedOnDisconnect'>): string {
  const month = billMonthText(period);
  return closedOnDisconnect ? `${month}, when Stripe was disconnected` : month;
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
export function pausedUntilPaidText(count: number, mayPay: boolean): string {
  const bills = count === 1 ? 'it' : 'them';
  return mayPay
    ? `Pay ${bills} to publish seasons and tournaments, and to add people where joining is free.`
    : `Ask an owner to pay ${bills}. Until then, nobody can publish seasons and tournaments, or add people where joining is free.`;
}

export function billPastDueLine({ mayPay }: Pick<PaymentsViewer, 'mayPay'>): string {
  const pastDue = "Your organization's platform bill is past due.";
  return mayPay ? pastDue : `${pastDue} Ask an owner to pay it.`;
}

/** Someone who can't pay it still gets a link to the page, with no word of paying. */
export function pastDueBillText(
  viewer: PaymentsViewer,
): Pick<AlertText, 'description' | 'payBillHref' | 'paymentsHref'> {
  return { description: billPastDueLine(viewer), ...payBillLink(viewer) };
}

export function payBillLink({
  href,
  mayPay,
}: PaymentsViewer): Pick<AlertText, 'payBillHref' | 'paymentsHref'> {
  return mayPay ? { payBillHref: href } : { paymentsHref: href };
}

export function disconnectedText({
  href,
  mayConnect,
}: PaymentsViewer): Pick<AlertText, 'description' | 'connectHref' | 'paymentsHref'> {
  const disconnected = "Your organization's Stripe account is disconnected.";
  return mayConnect
    ? { description: disconnected, connectHref: href }
    : { description: `${disconnected} Ask an owner to connect it.`, paymentsHref: href };
}

/** `null` for any failure but a refusal of everything that is billed. */
export function billingPauseText(
  failure: unknown,
  viewer: PaymentsViewer,
): Omit<AlertText, 'title'> | null {
  if (isPaymentRefusal(failure, 'platform_bill_past_due')) return pastDueBillText(viewer);
  if (isPaymentRefusal(failure, 'stripe_disconnected')) return disconnectedText(viewer);
  return null;
}

/** `null` for any failure but a publish that waits for a Stripe account that can take payments. */
export function stripeNotActiveText(
  failure: unknown,
  { mayConnect }: Pick<PaymentsViewer, 'mayConnect'>,
): Pick<AlertText, 'description' | 'paymentsHref'> | null {
  const refusal = stripeNotActiveOf(failure);
  if (refusal === null) return null;
  return {
    description: mayConnect
      ? STRIPE_NOT_ACTIVE_MESSAGE
      : `${STRIPE_NOT_ACTIVE_MESSAGE} Ask an owner.`,
    paymentsHref: refusal.paymentsPath,
  };
}
