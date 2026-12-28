import { expect } from 'vitest';
import { ConvexError } from 'convex/values';
import { stripeNotActive } from '../../../../../convex/lib/paymentRefusal';
import { text } from './admin-harness';

export const pastDueRefusal = () =>
  new ConvexError({ code: 'platform_bill_past_due', message: 'secret' });

export const disconnectedRefusal = () =>
  new ConvexError({ code: 'stripe_disconnected', message: 'secret' });

/** The server gives the Payments page to an org admin only. */
export const notActiveRefusal = (paymentsPath: string | null) => stripeNotActive(paymentsPath);

interface PauseAlert {
  title: string;
  /** The Payments page an org admin is linked to; `null` for a league organizer. */
  paymentsPath: string | null;
}

const alertThatSays =
  ({
    what,
    orgAdmin,
    organizer,
    link = 'Payments page',
  }: Record<'what' | 'orgAdmin' | 'organizer', string> & { link?: string }) =>
  (alert: HTMLElement | null, { title, paymentsPath }: PauseAlert): void => {
    expect(text(alert)).toBe(`${title} ${what} ${paymentsPath ? orgAdmin : organizer}`);
    expect(
      [...alert!.querySelectorAll('a')].map((link) => [text(link), link.getAttribute('href')]),
    ).toEqual(paymentsPath ? [[link, paymentsPath]] : []);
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

/** What a publish says until the organization's Stripe account can take payments. */
export const expectNotActiveAlert = alertThatSays({
  what: "Your organization's Stripe account must be able to take payments before you publish.",
  orgAdmin: 'Go to Payments',
  organizer: 'Ask an org admin.',
  link: 'Go to Payments',
});
