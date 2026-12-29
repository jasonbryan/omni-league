import { expect } from 'vitest';
import { ConvexError } from 'convex/values';
import { stripeNotActive } from '../../../../../convex/lib/paymentRefusal';
import { text } from './admin-harness';

export const pastDueRefusal = () =>
  new ConvexError({ code: 'platform_bill_past_due', message: 'secret' });

export const disconnectedRefusal = () =>
  new ConvexError({ code: 'stripe_disconnected', message: 'secret' });

/** The server gives the Payments page to an admin only. */
export const notActiveRefusal = (paymentsPath: string | null) => stripeNotActive(paymentsPath);

interface PauseAlert {
  title: string;
  /** The Payments page an admin is linked to; `null` for a manager. */
  paymentsPath: string | null;
}

const alertThatSays =
  ({
    what,
    admin,
    organizer,
    link = 'Payments page',
  }: Record<'what' | 'admin' | 'organizer', string> & { link?: string }) =>
  (alert: HTMLElement | null, { title, paymentsPath }: PauseAlert): void => {
    expect(text(alert)).toBe(`${title} ${what} ${paymentsPath ? admin : organizer}`);
    expect(
      [...alert!.querySelectorAll('a')].map((link) => [text(link), link.getAttribute('href')]),
    ).toEqual(paymentsPath ? [[link, paymentsPath]] : []);
    expect(document.activeElement).toBe(alert);
  };

export const expectPastDueAlert = alertThatSays({
  what: "Your organization's platform bill is past due.",
  admin: 'Pay it on the Payments page to continue.',
  organizer: 'Ask an admin to pay it.',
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
      admin: 'Connect it on the Payments page to continue.',
      organizer: 'Ask an admin to connect it.',
    }),
  },
];

/** What a publish says until the organization's Stripe account can take payments. */
export const expectNotActiveAlert = alertThatSays({
  what: "Your organization's Stripe account must be able to take payments before you publish.",
  admin: 'Go to Payments',
  organizer: 'Ask an admin.',
  link: 'Go to Payments',
});
