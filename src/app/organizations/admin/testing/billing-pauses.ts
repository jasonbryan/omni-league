import { expect } from 'vitest';
import { ConvexError } from 'convex/values';
import { text } from './admin-harness';

export const pastDueRefusal = () =>
  new ConvexError({ code: 'platform_bill_past_due', message: 'secret' });

export const disconnectedRefusal = () =>
  new ConvexError({ code: 'stripe_disconnected', message: 'secret' });

interface PauseAlert {
  title: string;
  /** The Payments page an org admin is linked to; `null` for a league organizer. */
  paymentsPath: string | null;
}

const alertThatSays =
  ({ what, orgAdmin, organizer }: Record<'what' | 'orgAdmin' | 'organizer', string>) =>
  (alert: HTMLElement | null, { title, paymentsPath }: PauseAlert): void => {
    expect(text(alert)).toBe(`${title} ${what} ${paymentsPath ? orgAdmin : organizer}`);
    expect(
      [...alert!.querySelectorAll('a')].map((link) => [text(link), link.getAttribute('href')]),
    ).toEqual(paymentsPath ? [['Payments page', paymentsPath]] : []);
    expect(document.activeElement).toBe(alert);
  };

export const expectPastDueAlert = alertThatSays({
  what: "Your organization's platform bill is past due.",
  orgAdmin: 'Pay it on the Payments page to continue.',
  organizer: 'Ask an org admin to pay it.',
});

/** What stops every new billed fee, and publishing. */
export const BILLING_PAUSES = [
  {
    pause: 'a platform bill is past due',
    refusal: pastDueRefusal,
    expectAlert: expectPastDueAlert,
  },
  {
    pause: 'the Stripe account is disconnected',
    refusal: disconnectedRefusal,
    expectAlert: alertThatSays({
      what: "Your organization's Stripe account is disconnected.",
      orgAdmin: 'Connect it on the Payments page to continue.',
      organizer: 'Ask an org admin to connect it.',
    }),
  },
];
