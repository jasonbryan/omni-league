import { ConvexError } from 'convex/values';
import type { FeeLimit, FirstBillLimit } from '../../../../convex/lib/billedFeeLimit';
import { formatUsd } from '../../../../convex/lib/price';
import type { AlertText } from './alert-text';
import { formatDay } from './format-day';

/** What the server tells an org admin beside a `billed_fee_cap` refusal; `null` for anyone else. */
export function feeLimitIn(refusal: unknown): FeeLimit | null {
  if (!(refusal instanceof ConvexError)) return null;
  return (refusal.data as { feeLimit?: FeeLimit }).feeLimit ?? null;
}

function liftText({ lift }: FeeLimit): string {
  switch (lift?.by) {
    case 'pay_bill':
      return 'Your platform bill is open.';
    case 'set_up_stripe':
      return "Your first bill can't be sent until your Stripe account is set up.";
    case 'next_bill':
      return `Your next bill is sent on ${formatDay(lift.sentAt)}. Paying it lifts the limit.`;
    default:
      return '';
  }
}

/** `otherwise` is what is left to do where nothing lifts the limit yet. */
export function overFeeLimitLine(feeLimit: FeeLimit | null, otherwise = ''): string {
  if (feeLimit === null) {
    return "Your organization can't add more platform fees until it pays its first platform bill. Ask an org admin.";
  }
  const limit = `New organizations can owe up to ${formatUsd(feeLimit.capCents)} in platform fees until their first platform bill is paid, and this would go over that.`;
  return `${limit} ${liftText(feeLimit) || otherwise}`.trimEnd();
}

/** `paymentsHref` is the Payments page, or `null` for a viewer who is not an org admin. */
export function feeLimitText(
  feeLimit: FeeLimit | null,
  paymentsHref: string | null,
): Pick<AlertText, 'description' | 'payBillHref' | 'setUpHref'> {
  const by = feeLimit?.lift?.by;
  return {
    description: overFeeLimitLine(feeLimit),
    payBillHref: by === 'pay_bill' ? paymentsHref : null,
    setUpHref: by === 'set_up_stripe' ? paymentsHref : null,
  };
}

export function firstBillLimitText({ capCents, owedCents, more }: FirstBillLimit): string {
  const owed = `${more ? 'at least ' : ''}${formatUsd(owedCents)}`;
  return `Until its first platform bill is paid, your organization can owe up to ${formatUsd(capCents)} in platform fees. It owes ${owed} so far.`;
}
