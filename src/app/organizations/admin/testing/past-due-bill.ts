import { expect } from 'vitest';
import { ConvexError } from 'convex/values';
import { text } from './admin-harness';

export const pastDueRefusal = () =>
  new ConvexError({ code: 'platform_bill_past_due', message: 'secret' });

/** `paymentsPath` is the Payments page an org admin is linked to; `null` for a league organizer. */
export function expectPastDueAlert(
  alert: HTMLElement | null,
  { title, paymentsPath }: { title: string; paymentsPath: string | null },
): void {
  const next = paymentsPath
    ? 'Pay it on the Payments page to continue.'
    : 'Ask an org admin to pay it.';
  expect(text(alert)).toBe(`${title} Your organization's platform bill is past due. ${next}`);
  expect(
    [...alert!.querySelectorAll('a')].map((link) => [text(link), link.getAttribute('href')]),
  ).toEqual(paymentsPath ? [['Payments page', paymentsPath]] : []);
  expect(document.activeElement).toBe(alert);
}
