import { ConvexError } from 'convex/values';
import type { FeeLimit, FirstBillLimit } from '../../../../convex/lib/billedFeeLimit';
import { formatUsd } from '../../../../convex/lib/price';
import type { AlertText } from './alert-text';
import { formatDay } from './format-day';
import type { PaymentsViewer } from './payments-viewer';
import { payBillLink } from './platform-bill-text';

/** What the server tells someone who may open the Payments page beside a `billed_fee_cap` refusal; `null` for anyone else. */
export function feeLimitIn(refusal: unknown): FeeLimit | null {
  if (!(refusal instanceof ConvexError)) return null;
  return (refusal.data as { feeLimit?: FeeLimit }).feeLimit ?? null;
}

type MayLift = Omit<PaymentsViewer, 'href'>;

function liftText({ lift }: FeeLimit, { mayPay, mayConnect }: MayLift): string {
  switch (lift?.by) {
    case 'pay_bill':
      return `Your platform bill is open.${mayPay ? '' : ' Ask an owner to pay it.'}`;
    case 'set_up_stripe':
      return `Your first bill can't be sent until your Stripe account is set up.${mayConnect ? '' : ' Ask an owner to finish it.'}`;
    case 'next_bill':
      return `Your next bill is sent on ${formatDay(lift.sentAt)}. Paying it lifts the limit.`;
    default:
      return '';
  }
}

/** `otherwise` is what is left to do where nothing lifts the limit yet. */
export function overFeeLimitLine(
  feeLimit: FeeLimit | null,
  viewer: MayLift,
  otherwise = '',
): string {
  if (feeLimit === null) {
    return "Your organization can't add more platform fees until it pays its first platform bill. Ask an owner.";
  }
  const limit = `New organizations can owe up to ${formatUsd(feeLimit.capCents)} in platform fees until their first platform bill is paid, and this would go over that.`;
  return `${limit} ${liftText(feeLimit, viewer) || otherwise}`.trimEnd();
}

export function feeLimitText(
  feeLimit: FeeLimit | null,
  viewer: PaymentsViewer,
): Pick<AlertText, 'description' | 'payBillHref' | 'setUpHref' | 'paymentsHref'> {
  const { href, mayConnect } = viewer;
  const description = overFeeLimitLine(feeLimit, viewer);
  switch (feeLimit?.lift?.by) {
    case 'pay_bill':
      return { description, ...payBillLink(viewer) };
    case 'set_up_stripe':
      return { description, ...(mayConnect ? { setUpHref: href } : { paymentsHref: href }) };
    default:
      return { description };
  }
}

export function firstBillLimitText({ capCents, owedCents, more }: FirstBillLimit): string {
  const owed = `${more ? 'at least ' : ''}${formatUsd(owedCents)}`;
  return `Until its first platform bill is paid, your organization can owe up to ${formatUsd(capCents)} in platform fees. It owes ${owed} so far.`;
}
