import { expect } from 'vitest';
import { ConvexError } from 'convex/values';
import { stripeNotActive } from '../../../../../convex/lib/paymentRefusal';
import { text } from './admin-harness';

export const pastDueRefusal = () =>
  new ConvexError({ code: 'platform_bill_past_due', message: 'secret' });

export const disconnectedRefusal = () =>
  new ConvexError({ code: 'stripe_disconnected', message: 'secret' });

export const notActiveRefusal = (paymentsPath: string | null) => stripeNotActive(paymentsPath);

interface PauseAlert {
  title: string;
  paymentsPath: string | null;
  asksOwner?: boolean;
}

export const billReaders = (paymentsPath: string) => [
  { role: 'owner', reader: 'an owner', paymentsPath, asksOwner: false },
  { role: 'admin', reader: 'an admin', paymentsPath, asksOwner: true },
  { role: 'assigned', reader: 'a manager', paymentsPath: null, asksOwner: true },
];

const GO_TO_PAYMENTS = 'Go to Payments';

const alertThatSays =
  ({
    what,
    owner,
    others,
    link = 'Payments page',
  }: Record<'what' | 'owner' | 'others', string> & { link?: string }) =>
  (
    alert: HTMLElement | null,
    { title, paymentsPath, asksOwner = paymentsPath === null }: PauseAlert,
  ): void => {
    const shownLink = asksOwner ? GO_TO_PAYMENTS : link;
    const next = asksOwner ? [others, paymentsPath && GO_TO_PAYMENTS].filter(Boolean) : [owner];
    expect(text(alert)).toBe([title, what, ...next].join(' '));
    expect(
      [...alert!.querySelectorAll('a')].map((link) => [text(link), link.getAttribute('href')]),
    ).toEqual(paymentsPath ? [[shownLink, paymentsPath]] : []);
    expect(document.activeElement).toBe(alert);
  };

export const expectPastDueAlert = alertThatSays({
  what: "Your organization's platform bill is past due.",
  owner: 'Pay it on the Payments page to continue.',
  others: 'Ask an owner to pay it.',
});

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
      owner: 'Connect it on the Payments page to continue.',
      others: 'Ask an owner to connect it.',
    }),
  },
];

export const expectNotActiveAlert = alertThatSays({
  what: "Your organization's Stripe account must be able to take payments before you publish.",
  owner: GO_TO_PAYMENTS,
  others: 'Ask an owner.',
  link: GO_TO_PAYMENTS,
});
