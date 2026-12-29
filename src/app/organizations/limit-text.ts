import { ConvexError } from 'convex/values';
import type { LimitRefusal } from '../../../convex/lib/organizationLimits';
import { adminPath } from './admin/admin-path';
import type { AlertText } from './admin/alert-text';
import { formatDay } from './admin/format-day';

/** What the refused press would have opened. */
export type Opening = 'organization' | 'stripeAccount';

const WORDS: Record<
  Opening,
  { verb: string; plural: string; onceUnpaid: string; askOnceUnpaid: string }
> = {
  organization: {
    verb: 'create',
    plural: 'organizations',
    onceUnpaid: 'Pay it before creating another organization.',
    askOnceUnpaid: 'Ask an owner to pay it before you create another organization.',
  },
  stripeAccount: {
    verb: 'connect',
    plural: 'Stripe accounts',
    onceUnpaid: 'Pay it before connecting Stripe here.',
    askOnceUnpaid: 'Ask an owner to pay it before you connect Stripe here.',
  },
};

const TIME = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
const MINUTE_MS = 60_000;

/** The first whole minute at or after `ms`, so the time shown is never one that is still refused. */
function dayAndTime(ms: number): string {
  const minute = Math.ceil(ms / MINUTE_MS) * MINUTE_MS;
  return `${formatDay(minute)} at ${TIME.format(minute)}`;
}

type Unchecked<T> = T extends unknown ? { [K in keyof T]?: unknown } : never;

function limitRefusalOf(failure: unknown): LimitRefusal | null {
  if (!(failure instanceof ConvexError)) return null;
  const data = failure.data as Unchecked<LimitRefusal> | string | null;
  if (typeof data !== 'object' || data === null) return null;
  if (data.code === 'platform_bill_past_due') return data as LimitRefusal;
  const isLimit = data.code === 'organization_limit' || data.code === 'connected_account_limit';
  return isLimit && 'retryAt' in data ? (data as LimitRefusal) : null;
}

/** `null` for any failure that is not one of these refusals. */
export function limitRefusalText(failure: unknown, opening: Opening): AlertText | null {
  const refusal = limitRefusalOf(failure);
  if (refusal === null) return null;
  const { verb, plural, onceUnpaid, askOnceUnpaid } = WORDS[opening];
  if (refusal.code !== 'platform_bill_past_due') {
    return {
      title: `You can ${verb} ${refusal.limit} ${plural} in ${refusal.windowDays} days.`,
      description: `You can ${verb} another on ${dayAndTime(refusal.retryAt)}.`,
    };
  }
  const { organization } = refusal;
  if (organization === undefined) {
    return {
      title: 'An organization you created has a past-due platform bill.',
      description: 'Ask an owner to pay it.',
    };
  }
  const title = `${organization.name} has a past-due platform bill.`;
  const paymentsHref = adminPath(organization.slug, 'payments');
  return organization.mayPay
    ? { title, description: onceUnpaid, payBillHref: paymentsHref }
    : { title, description: askOnceUnpaid, paymentsHref };
}
