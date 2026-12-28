import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { text } from '../organizations/admin/testing/admin-harness';
import { CONFIGURED, PAYMENTS } from '../organizations/admin/testing/payments-harness';
import {
  campWith,
  CHECKOUT,
  DUE,
  freeAgentWith,
  openHomePayments,
  PAYMENT_ID,
  START,
} from './testing/home-payments-harness';

const SIMULATED = 'Simulated payments: no real Stripe account or money is used on this site.';
const ANOTHER_WAY = 'Paid the organizer another way? Ask them to mark it paid offline.';
const PENDING = { state: 'pending', paymentId: PAYMENT_ID } as const;
const PAID = { state: 'paid', paymentId: PAYMENT_ID } as const;
const PAID_OFFLINE = { state: 'paid', paidOffline: true } as const;
const OTHER = freeAgentWith({}, { freeAgentId: 'fa_2' as never, leagueName: 'Monday Kickball' });

describe('a free agent paying the player price from Home', () => {
  let o: Awaited<ReturnType<typeof openHomePayments>>;

  const open = async (given: Parameters<typeof openHomePayments>[0], query?: string) => {
    o = await openHomePayments({ camps: [], ...given }, query);
  };
  const card = (index = 0) => o.freeAgentCards()[index];
  const status = (index = 0) => text(card(index).querySelector('[role="status"]'));
  const panel = (index = 0) => text(card(index).querySelector('[role="group"]'))!;
  const button = (index = 0) => card(index).querySelector('button');
  const alert = () => o.page.querySelector<HTMLElement>('main [role="alert"]');
  const notices = () => text(o.page)!.split(SIMULATED).length - 1;
  const press = async (index = 0) => {
    button(index)!.click();
    await o.flush();
  };

  it('due: names the price beside where they wait, with Pay', async () => {
    await open({ freeAgents: [freeAgentWith()] });
    expect(text(card())).toContain('Coed 7v7 Rec · Summer 2027');
    expect(text(card())).toContain('Waiting');
    expect(text(card())).toContain('Player price $60.00');
    expect(status()).toBe('Payment due');
    expect(text(card())).toContain("An organizer can place you on a team once you've paid.");
    expect(text(button())).toBe('Pay $60.00 for yourself, Coed 7v7 Rec: Summer 2027');
    expect(panel()).toContain(ANOTHER_WAY);
  });

  it('still offers Pay after registration has closed', async () => {
    await open({ freeAgents: [freeAgentWith({}, { registrationDeadline: '2027-05-15' })] });
    expect(button()).not.toBeNull();
  });

  it('a fee shown to the payer is in the amount and named under its own button', async () => {
    await open({
      freeAgents: [freeAgentWith({ amountCents: 6_300, platformFeeCents: 300 }), OTHER],
    });
    expect(text(button())).toContain('Pay $63.00');
    const fee = document.getElementById(button()!.getAttribute('aria-describedby')!);
    expect(text(fee)).toBe('Includes a $3.00 platform fee.');
    expect(card().contains(fee)).toBe(true);
  });

  it.each([
    {
      state: 'processing',
      payment: { ...PENDING, state: 'processing' as const },
      says: 'Payment processing…',
      pays: false,
    },
    {
      state: 'not to be confirmed',
      payment: { ...PENDING, unconfirmed: true as const },
      says: "This payment can't be confirmed. Ask the organizer if they received it.",
      pays: false,
    },
    { state: 'paid', payment: PAID, says: 'Paid', pays: false },
    { state: 'paid offline', payment: PAID_OFFLINE, says: 'Paid offline', pays: false },
    {
      state: 'failed',
      payment: { state: 'failed' as const },
      says: 'Payment failed. Try again.',
      pays: true,
    },
    {
      state: 'refunded',
      payment: { ...PAID, adjustments: ['Refunded'] },
      says: 'Paid Refunded',
      pays: false,
    },
  ])('$state: says so', async ({ payment, says, pays }) => {
    await open({ freeAgents: [freeAgentWith(payment)] });
    expect(status()).toBe(says);
    expect(button() !== null).toBe(pays);
    expect(panel().includes(ANOTHER_WAY)).toBe(pays);
  });

  it('reads "Paid offline" once the organizer marks it, without a reload, with the focus kept', async () => {
    await open({ freeAgents: [freeAgentWith(), OTHER] });
    button()!.focus();
    await o.answerFreeAgents([freeAgentWith(PAID_OFFLINE), OTHER]);
    expect(status()).toBe('Paid offline');
    expect(button()).toBeNull();
    expect(card().contains(document.activeElement)).toBe(true);
    expect(status(1)).toBe('Payment due');
  });

  it.each([
    {
      availability: 'unavailable',
      says: "Gulf Coast Sport & Social isn't taking payments right now.",
    },
    { availability: 'not_configured', says: 'Payments are not configured on this deployment.' },
  ] as const)(
    'says when no payment can be taken: $availability',
    async ({ availability, says }) => {
      await open({ freeAgents: [freeAgentWith({ availability })] });
      expect(text(card())).toContain(says);
      expect(button()).toBeNull();
    },
  );

  it('with no player price, the card has nothing of a payment, and Home does not wait to hear about payments', async () => {
    await open({ freeAgents: [freeAgentWith({}, { payment: undefined })], payments: null });
    expect(text(card())).toContain('Waiting');
    expect(text(o.page)).not.toContain('Player price');
  });

  it('Pay asks once for its own registration, and leaves for Checkout', async () => {
    await open({ freeAgents: [OTHER, freeAgentWith()] });
    await press(1);
    await press(1);
    expect(o.convex.calls.map(({ kind, name, args }) => [kind, name, args])).toEqual([
      ['action', START, { kind: 'free_agent', freeAgentId: 'fa_1' }],
    ]);
    o.convex.calls[0].resolve({ url: CHECKOUT });
    await o.flush();
    expect(o.opened).toEqual([CHECKOUT]);
  });

  it('a press that opens nothing says so in a focused alert on its own card', async () => {
    await open({ freeAgents: [OTHER, freeAgentWith()] });
    await press(1);
    o.convex.calls[0].reject(new ConvexError({ code: 'checkout_failed' }));
    await o.flush();
    expect(text(alert())).toBe("Checkout didn't open. Try again.");
    expect(document.activeElement).toBe(alert());
    expect(card(1).contains(alert())).toBe(true);
  });

  it('back from Checkout, reads as processing until it is paid, then keeps the focus', async () => {
    await open({ freeAgents: [freeAgentWith(PENDING), OTHER] }, `?freeAgentPayment=${PAYMENT_ID}`);
    expect(status()).toBe('Payment processing…');
    expect(status(1)).toBe('Payment due');
    await o.answerFreeAgents([freeAgentWith(PAID), OTHER]);
    expect(status()).toBe('Paid Payment received.');
    expect(TestBed.inject(Router).url).toBe('/app');
  });

  it('gives focus to its card when a payment that settles takes the button away', async () => {
    await open({ freeAgents: [freeAgentWith()] });
    button()!.focus();
    await o.answerFreeAgents([freeAgentWith(PAID)]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Payment for yourself, Coed 7v7 Rec: Summer 2027',
    );
  });

  it('gives focus to its card when payments pause while Pay has it, and offers Pay again after', async () => {
    await open({ freeAgents: [freeAgentWith()] });
    button()!.focus();
    await o.answerFreeAgents([freeAgentWith({ availability: 'unavailable' })]);
    expect(text(card())).toContain("Gulf Coast Sport & Social isn't taking payments right now.");
    expect(button()).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Payment for yourself, Coed 7v7 Rec: Summer 2027',
    );
    await o.answerFreeAgents([freeAgentWith()]);
    expect(text(card())).not.toContain('taking payments');
    expect(button()).not.toBeNull();
  });

  it('cancelled: says they are registered, on that card only, with Pay', async () => {
    await open(
      { freeAgents: [freeAgentWith(), OTHER] },
      '?freeAgentPayment=cancelled&freeAgent=fa_1',
    );
    expect(status()).toBe("Payment not finished. You're registered; pay when you're ready.");
    expect(status(1)).toBe('Payment due');
    expect(button()).not.toBeNull();
    expect(TestBed.inject(Router).url).toBe('/app');
  });

  it('after the register page’s Checkout did not open, says so in a focused alert beside Pay', async () => {
    await open(
      { freeAgents: [OTHER, freeAgentWith()] },
      '?freeAgentPayment=not_opened&freeAgent=fa_1',
    );
    expect(text(alert())).toBe("Checkout didn't open. You're registered. Press Pay to try again.");
    expect(document.activeElement).toBe(alert());
    expect(card(1).contains(alert())).toBe(true);
    expect(button(1)).not.toBeNull();
  });

  describe('the simulation notice', () => {
    it('is once on the page, above the first section with a payment', async () => {
      await open({
        freeAgents: [freeAgentWith()],
        camps: [campWith(DUE)],
        payments: { simulated: true },
      });
      expect(notices()).toBe(1);
      expect(text(o.page.querySelector('section[aria-labelledby="free-agent-heading"]'))).toContain(
        SIMULATED,
      );
    });

    it('stays with the programs when only they have a payment', async () => {
      await open({
        freeAgents: [freeAgentWith({}, { payment: undefined })],
        camps: [campWith(DUE)],
        payments: { simulated: true },
      });
      expect(notices()).toBe(1);
      expect(text(o.page.querySelector('section[aria-labelledby="programs-heading"]'))).toContain(
        SIMULATED,
      );
    });

    it('arrives with the cards, so nothing moves when it is the last to answer', async () => {
      await open({ freeAgents: [freeAgentWith()], payments: null });
      expect(o.freeAgentCards()).toEqual([]);
      o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, simulated: true });
      await o.flush();
      expect(notices()).toBe(1);
      expect(o.freeAgentCards()).toHaveLength(1);
    });
  });
});
