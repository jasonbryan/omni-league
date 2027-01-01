import { ConvexError } from 'convex/values';
import type { LimitRefusal } from '../../../../convex/lib/organizationLimits';

const refusal = (data: LimitRefusal) => new ConvexError({ ...data });

export const RETRY_AT = new Date(2027, 0, 26, 16, 12).getTime();
export const RETRY_AT_TEXT = 'Jan 26, 2027 at 4:12 PM';

export const overLimit = (
  code: 'organization_limit' | 'connected_account_limit',
  retryAt = RETRY_AT,
) => refusal({ code, limit: 3, windowDays: 30, retryAt });

export const PAST_DUE = {
  name: 'Rockport Sand Volleyball',
  slug: 'rockport-sand-volleyball',
  mayPay: true,
};
export const PAST_DUE_PAYMENTS = `/app/organizations/${PAST_DUE.slug}/payments`;

export const pastDueOf = (organization = PAST_DUE) =>
  refusal({ code: 'platform_bill_past_due', organization });

export const pastDueOfCreator = () => refusal({ code: 'platform_bill_past_due' });

export const LONGEST_NAME = { name: 'W'.repeat(100), slug: 'w'.repeat(60), mayPay: true };

export const linesOf = (alert: HTMLElement | null) =>
  [...(alert?.querySelectorAll<HTMLElement>('[data-slot]') ?? [])].map((part) =>
    [part.textContent.replace(/\s+/g, ' ').trim(), part.getAttribute('href')]
      .filter((shown) => shown !== null)
      .join(' -> '),
  );
