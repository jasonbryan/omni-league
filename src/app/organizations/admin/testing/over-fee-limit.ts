import { expect } from 'vitest';
import { ConvexError } from 'convex/values';
import type { FeeLimit } from '../../../../../convex/lib/billedFeeLimit';
import { text } from './admin-harness';

/** `lift` is what the server tells an owner or admin; `null` stands for a manager, who is told nothing. */
export const overFeeLimitRefusal = (lift: FeeLimit['lift'] | null) =>
  new ConvexError({
    code: 'billed_fee_cap',
    message: 'secret',
    ...(lift === null ? {} : { feeLimit: feeLimit(lift) }),
  });

export const feeLimit = (lift?: FeeLimit['lift']): FeeLimit => ({
  capCents: 10_000,
  ...(lift && { lift }),
});

export const FEE_LIMIT_LINE =
  'New organizations can owe up to $100.00 in platform fees until their first platform bill is paid, and this would go over that.';
export const ASK_AN_OWNER_LINE =
  "Your organization can't add more platform fees until it pays its first platform bill. Ask an owner.";

const GO_TO_PAYMENTS = ' Go to Payments';

/** What each reader is told; `linked` is for the ones who can open the Payments page. */
export const FEE_LIMIT_READERS = [
  {
    reader: 'an owner with an open bill',
    role: 'owner',
    lift: { by: 'pay_bill' },
    says: `${FEE_LIMIT_LINE} Your platform bill is open. Pay it on the Payments page to continue.`,
    linked: true,
  },
  {
    reader: 'an owner with no Stripe account',
    role: 'owner',
    lift: { by: 'set_up_stripe' },
    says: `${FEE_LIMIT_LINE} Your first bill can't be sent until your Stripe account is set up. Finish it on the Payments page.`,
    linked: true,
  },
  {
    reader: 'an owner whose bill is not sent yet',
    role: 'owner',
    lift: { by: 'next_bill', sentAt: new Date(2030, 5, 1, 12).getTime() },
    says: `${FEE_LIMIT_LINE} Your next bill is sent on Jun 1, 2030. Paying it lifts the limit.`,
    linked: false,
  },
  {
    reader: 'an admin with an open bill',
    role: 'admin',
    lift: { by: 'pay_bill' },
    says: `${FEE_LIMIT_LINE} Your platform bill is open. Ask an owner to pay it.${GO_TO_PAYMENTS}`,
    linked: true,
  },
  {
    reader: 'an admin with no Stripe account',
    role: 'admin',
    lift: { by: 'set_up_stripe' },
    says: `${FEE_LIMIT_LINE} Your first bill can't be sent until your Stripe account is set up. Ask an owner to finish it.${GO_TO_PAYMENTS}`,
    linked: true,
  },
  {
    reader: 'a manager',
    role: 'assigned',
    lift: null,
    says: ASK_AN_OWNER_LINE,
    linked: false,
  },
] as const;

/** `paymentsPath` is where the reader's link goes; `null` for a reader who gets none. */
export function expectFeeLimitAlert(
  alert: HTMLElement | null,
  { title, says, paymentsPath }: { title: string; says: string; paymentsPath: string | null },
): void {
  expect(text(alert)).toBe(`${title} ${says}`);
  expect(
    [...alert!.querySelectorAll('a')].map((link) => [text(link), link.getAttribute('href')]),
  ).toEqual(
    paymentsPath
      ? [[says.endsWith(GO_TO_PAYMENTS) ? 'Go to Payments' : 'Payments page', paymentsPath]]
      : [],
  );
  expect(document.activeElement).toBe(alert);
}
