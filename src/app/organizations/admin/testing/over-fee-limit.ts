import { expect } from 'vitest';
import { ConvexError } from 'convex/values';
import type { FeeLimit } from '../../../../../convex/lib/billedFeeLimit';
import { text } from './admin-harness';

/** `lift` is what the server tells an org admin; `null` stands for a league organizer, who is told nothing. */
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
export const ASK_AN_ADMIN_LINE =
  "Your organization can't add more platform fees until it pays its first platform bill. Ask an org admin.";

/** What each reader is told; `linked` is for the ones who can act on the Payments page. */
export const FEE_LIMIT_READERS = [
  {
    reader: 'an org admin with an open bill',
    role: 'orgAdmin',
    lift: { by: 'pay_bill' },
    says: `${FEE_LIMIT_LINE} Your platform bill is open. Pay it on the Payments page to continue.`,
    linked: true,
  },
  {
    reader: 'an org admin with no Stripe account',
    role: 'orgAdmin',
    lift: { by: 'set_up_stripe' },
    says: `${FEE_LIMIT_LINE} Your first bill can't be sent until your Stripe account is set up. Finish it on the Payments page.`,
    linked: true,
  },
  {
    reader: 'an org admin whose bill is not sent yet',
    role: 'orgAdmin',
    lift: { by: 'next_bill', sentAt: new Date(2030, 5, 1, 12).getTime() },
    says: `${FEE_LIMIT_LINE} Your next bill is sent on Jun 1, 2030. Paying it lifts the limit.`,
    linked: false,
  },
  {
    reader: 'a league organizer',
    role: 'leagueOrganizer',
    lift: null,
    says: ASK_AN_ADMIN_LINE,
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
  ).toEqual(paymentsPath ? [['Payments page', paymentsPath]] : []);
  expect(document.activeElement).toBe(alert);
}
