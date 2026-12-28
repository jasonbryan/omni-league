import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import { text } from '../organizations/admin/testing/admin-harness';
import { CONFIGURED, PAYMENTS } from '../organizations/admin/testing/payments-harness';
import {
  DUE,
  FAILED,
  FEE_SHOWN,
  openLoadingTeamPayment,
  openTeamPayment,
  PAID,
  PAID_OFFLINE,
  PARTLY_REFUNDED,
  PAYMENT_ID,
  PENDING,
  PROCESSING,
  SHARKS,
  TEAM_PAYMENT,
  TEAM_URL,
  UNCONFIRMED,
  type TeamPayment,
} from './testing/team-payment-harness';

const START = 'payments:start';
const CHECKOUT = 'https://checkout.example.test/cs_1';
const SIMULATED = 'Simulated payments: no real Stripe account or money is used on this site.';
const CANCELLED = "Payment not finished. Your team is registered; pay when you're ready.";

const PAID_ANOTHER_WAY = 'Paid the organizer another way? Ask them to mark it paid offline.';

describe('TeamPaymentSection', () => {
  let o: Awaited<ReturnType<typeof openLoadingTeamPayment>>;

  async function open(payment: TeamPayment | null, query?: string) {
    o = await openTeamPayment(payment, query);
  }

  const section = () => o.page.querySelector<HTMLElement>('[data-testid="team-payment"]')!;
  const status = () => text(section().querySelector('[role="status"]'));
  const alert = () => section().querySelector<HTMLElement>('[role="alert"]');
  const button = () => section().querySelector('button');
  const calls = () => o.convex.calls.map(({ kind, name, args }) => [kind, name, args]);
  const address = () => TestBed.inject(Router).url;

  /** As a user presses: the button takes focus. */
  async function pressPay() {
    button()!.focus();
    button()!.click();
    await o.flush();
  }

  async function refuse(error: Error) {
    o.convex.calls.at(-1)!.reject(error);
    await o.flush();
  }

  afterEach(() => vi.restoreAllMocks());

  it('is not on the page of a team with no payment, and asks nothing', async () => {
    o = await openLoadingTeamPayment('', { ...SHARKS, hasTeamPayment: undefined });
    expect(section()).toBeNull();
    expect(o.subscription(TEAM_PAYMENT)).toBeUndefined();
  });

  it('goes when the season no longer has a team price', async () => {
    await open(null);
    expect(section()).toBeNull();
  });

  it('shows a skeleton and says so while the payment loads', async () => {
    o = await openLoadingTeamPayment();
    expect(status()).toContain('Loading the team payment.');
    expect(section().querySelector('[data-slot="skeleton"]')).not.toBeNull();
    expect(button()).toBeNull();
    await o.answer(DUE);
    expect(section().querySelector('[data-slot="skeleton"]')).toBeNull();
  });

  it.each([
    { state: 'due', payment: DUE },
    { state: 'pending with an open Checkout', payment: PENDING },
  ])('$state: names the price and offers to pay it', async ({ payment }) => {
    await open(payment);
    expect(text(section())).toContain('Team price $400.00');
    expect(status()).toBe('Payment due');
    expect(text(button())).toBe('Pay $400.00');
    expect(text(section())).not.toContain('platform fee');
  });

  it('a fee shown to the payer is in the amount and named under it', async () => {
    await open(FEE_SHOWN);
    expect(text(section())).toContain('Team price $400.00');
    expect(text(button())).toBe('Pay $420.00');
    const fee = document.getElementById(button()!.getAttribute('aria-describedby')!);
    expect(text(fee)).toBe('Includes a $20.00 platform fee.');
  });

  it('paid offline: says so, with no Pay and no word of a payment received', async () => {
    await open(PAID_OFFLINE);
    expect(status()).toBe('Paid offline');
    expect(button()).toBeNull();
    expect(text(section())).not.toContain(PAID_ANOTHER_WAY);
  });

  it.each([
    { state: 'due', payment: DUE, shown: true },
    { state: 'failed', payment: FAILED, shown: true },
    { state: 'processing', payment: PROCESSING, shown: false },
    { state: 'paid', payment: PAID, shown: false },
  ])('$state: tells a captain who paid another way whom to ask: $shown', async (check) => {
    await open(check.payment);
    expect(text(section())!.includes(PAID_ANOTHER_WAY)).toBe(check.shown);
  });

  it.each([
    { when: 'while the account is disconnected', payment: { availability: 'unavailable' } },
    { when: 'after another account is connected', payment: {} },
    { when: 'of a bank payment that was settling', payment: { state: 'processing' } },
  ] as const)(
    'can’t be confirmed, $when: says whom to ask and nothing else, with no Pay',
    async ({ payment }) => {
      await open({ ...UNCONFIRMED, ...payment }, `?payment=${PAYMENT_ID}`);
      expect(text(section())).toBe(
        "Team paymentTeam price $400.00This payment can't be confirmed. Ask the organizer if they received it.",
      );
      expect(button()).toBeNull();
    },
  );

  it('settled by the organizer’s word, turns to Paid or offers Pay, with no reload', async () => {
    await open(UNCONFIRMED);
    await o.answer(PAID);
    expect(status()).toBe('Paid');
    await o.answer(DUE);
    expect(text(button())).toBe('Pay $400.00');
  });

  it('failed: says so and offers to pay again', async () => {
    await open(FAILED);
    expect(status()).toBe('Payment failed. Try again.');
    expect(text(button())).toBe('Pay $400.00');
  });

  it('paid: gives a refund and a dispute in the answer’s words, as they come and go', async () => {
    await open(PAID);
    expect(status()).toBe('Paid');
    await o.answer(PARTLY_REFUNDED);
    expect(status()).toBe('Paid Partly refunded ($20.00)');
    await o.answer({ ...PAID, adjustments: ['Refunded · Dispute lost'] });
    expect(status()).toBe('Paid Refunded · Dispute lost');
    await o.answer(PAID);
    expect(status()).toBe('Paid');
    expect(button()).toBeNull();
  });

  it.each(['due', 'failed'] as const)(
    '%s, for an organization that takes no payments: says so, with no Pay',
    async (state) => {
      await open({ ...DUE, state, availability: 'unavailable' });
      expect(text(section())).toContain(
        "Gulf Coast Sport & Social isn't taking payments right now.",
      );
      expect(status()).toBe('Payment due');
      expect(button()).toBeNull();
    },
  );

  it('moves focus to the section when payments pause while Pay has it, and offers Pay again after', async () => {
    await open(PENDING);
    button()!.focus();
    await o.answer({ ...PENDING, availability: 'unavailable' });
    expect(text(section())).toContain("Gulf Coast Sport & Social isn't taking payments right now.");
    expect(status()).toBe('Payment due');
    expect(button()).toBeNull();
    expect(document.activeElement).toBe(section());
    await o.answer(DUE);
    expect(text(section())).not.toContain('taking payments');
    expect(text(button())).toBe('Pay $400.00');
  });

  it('a press as payments pause ends on the notice, with the focus on the section', async () => {
    await open(DUE);
    await pressPay();
    await refuse(new ConvexError({ code: 'payments_unavailable' }));
    await o.answer({ ...DUE, availability: 'unavailable' });
    expect(text(section())).toContain("Gulf Coast Sport & Social isn't taking payments right now.");
    expect(alert()).toBeNull();
    expect(button()).toBeNull();
    expect(document.activeElement).toBe(section());
  });

  it('says when payments are not configured, with no Pay', async () => {
    await open({ ...DUE, availability: 'not_configured' });
    expect(text(section())).toContain('Payments are not configured on this deployment.');
    expect(button()).toBeNull();
  });

  describe('the simulation notice', () => {
    const STATES = [
      { state: 'due', payment: DUE, says: 'Payment due' },
      { state: 'processing', payment: PROCESSING, says: 'Payment processing…' },
      { state: 'paid', payment: PAID, says: 'Paid' },
    ];

    it.each(STATES)(
      '$state, where payments are simulated: is in the section',
      async ({ payment, says }) => {
        o = await openTeamPayment(payment, '', { simulated: true });
        expect(text(section())).toContain(SIMULATED);
        expect(status()).toBe(says);
      },
    );

    it.each(STATES)(
      '$state, where payments are real: is not on the page',
      async ({ payment, says }) => {
        o = await openTeamPayment(payment, '', { simulated: false });
        expect(text(o.page)).not.toContain('Simulated');
        expect(status()).toBe(says);
      },
    );

    it('stays from the press to Paid, as the payer comes back to the page', async () => {
      o = await openTeamPayment(PENDING, `?payment=${PAYMENT_ID}`, { simulated: true });
      expect(status()).toBe('Payment processing…');
      expect(text(section())).toContain(SIMULATED);
      await o.answer(PAID, { simulated: true });
      expect(status()).toBe('Paid Payment received.');
      expect(text(section())).toContain(SIMULATED);
    });

    it('arrives with the payment, so nothing moves when it is the last to answer', async () => {
      o = await openLoadingTeamPayment();
      o.subscription(TEAM_PAYMENT)!.emit(DUE);
      await o.flush();
      expect(status()).toContain('Loading the team payment.');
      expect(button()).toBeNull();
      o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, simulated: true });
      await o.flush();
      expect(text(section())).toContain(SIMULATED);
      expect(text(button())).toBe('Pay $400.00');
    });

    it('is left out when its query fails, and the payment still shows', async () => {
      o = await openLoadingTeamPayment();
      o.subscription(TEAM_PAYMENT)!.emit(DUE);
      o.subscription(CONFIGURED)!.fail(new Error('Server Error'));
      await o.flush();
      expect(text(section())).not.toContain('Simulated');
      expect(text(button())).toBe('Pay $400.00');
    });
  });

  describe('opening Checkout', () => {
    it('is pending at once, asks once with the team only, and leaves for Checkout', async () => {
      await open(DUE);
      await pressPay();
      expect(text(button())).toBe('Opening checkout…');
      expect(button()!.getAttribute('aria-disabled')).toBe('true');
      expect(document.activeElement).toBe(button());
      await pressPay();
      expect(calls()).toEqual([['action', START, { kind: 'team', teamId: 'team_sharks' }]]);

      o.convex.calls[0].resolve({ url: CHECKOUT });
      await o.answer(PENDING);
      expect(o.opened).toEqual([CHECKOUT]);
      expect(text(button())).toBe('Opening checkout…');
    });

    it.each([
      {
        reason: 'the last Checkout is closing',
        error: new ConvexError({ code: 'checkout_expiring' }),
        title: "This team's last checkout is still closing. Try again later.",
      },
      {
        reason: 'a payment is processing',
        error: new ConvexError({ code: 'payment_processing' }),
        title: "Your payment is processing. There's nothing more to pay.",
      },
      {
        reason: 'any other refusal',
        error: new ConvexError({ code: 'site_url_unset' }),
        title: "Checkout didn't open. Try again.",
      },
      {
        reason: 'any other failure',
        error: new Error('Server Error'),
        title: "Checkout didn't open. Try again.",
      },
    ])('refused because $reason: a focused alert says so, and Pay is back', async (refusal) => {
      await open(DUE);
      await pressPay();
      await refuse(refusal.error);
      expect(text(alert())).toBe(refusal.title);
      expect(document.activeElement).toBe(alert());
      expect(text(button())).toBe('Pay $400.00');
      expect(o.opened).toEqual([]);

      await pressPay();
      expect(alert()).toBeNull();
      expect(calls()).toHaveLength(2);
    });

    it('keeps saying that nothing more is due once the payment reads as processing', async () => {
      await open(PENDING);
      await pressPay();
      await refuse(new ConvexError({ code: 'payment_processing' }));
      await o.answer(PROCESSING);
      expect(text(alert())).toContain("There's nothing more to pay.");
      await o.answer(PAID);
      expect(alert()).toBeNull();
      expect(document.activeElement).toBe(section());
    });

    it('offline: looks disabled, and a press sends nothing and says so', async () => {
      await open(DUE);
      setBrowserOnline(false);
      await o.flush();
      expect(button()!.getAttribute('aria-disabled')).toBe('true');
      await pressPay();
      expect(text(alert())).toContain("Checkout was not opened. Try again when you're connected.");
      expect(document.activeElement).toBe(alert());
      expect(o.convex.calls).toEqual([]);
    });

    it('can be pressed again when the browser restores the page after Back', async () => {
      await open(DUE);
      await pressPay();
      const shown = (persisted: boolean) =>
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));
      shown(false);
      await o.flush();
      expect(text(button())).toBe('Opening checkout…');
      shown(true);
      await o.flush();
      expect(text(button())).toBe('Pay $400.00');
    });
  });

  describe('back from Checkout', () => {
    it('reads as processing until the payment is paid, and says it was received', async () => {
      await open(PENDING, `?payment=${PAYMENT_ID}`);
      expect(status()).toBe('Payment processing…');
      expect(button()).toBeNull();
      expect(address()).toBe(TEAM_URL);

      await o.answer(PAID);
      expect(status()).toBe('Paid Payment received.');
      expect(button()).toBeNull();
    });

    it('says the payment was received when its event came first', async () => {
      await open(PAID, `?payment=${PAYMENT_ID}`);
      expect(status()).toBe('Paid Payment received.');
      expect(address()).toBe(TEAM_URL);
    });

    it('a bank payment reads as processing on any visit, then as failed with Pay', async () => {
      await open(PROCESSING);
      expect(status()).toBe('Payment processing…');
      expect(button()).toBeNull();
      await o.answer(FAILED);
      expect(status()).toBe('Payment failed. Try again.');
      expect(text(button())).toBe('Pay $400.00');
    });

    it('a team paid before this visit reads as paid only', async () => {
      await open(PAID);
      expect(status()).toBe('Paid');
    });

    it('a payment id that is not the pending one changes nothing', async () => {
      await open(PENDING, '?payment=payment_other');
      expect(status()).toBe('Payment due');
      expect(address()).toBe(TEAM_URL);
    });

    it('cancelled: says the team is registered, with Pay, until the next press', async () => {
      await open(PENDING, '?payment=cancelled');
      expect(status()).toBe(CANCELLED);
      expect(text(button())).toBe('Pay $400.00');
      expect(address()).toBe(TEAM_URL);
      await pressPay();
      expect(status()).toBe('Payment due');
    });

    it('cancelled, but already paid, reads as paid', async () => {
      await open(PAID, '?payment=cancelled');
      expect(status()).toBe('Paid');
    });

    it('replaces the address once the payment answers, so Back and a reload do not replay it', async () => {
      o = await openLoadingTeamPayment('?payment=cancelled');
      const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
      expect(address()).toBe(`${TEAM_URL}?payment=cancelled`);
      await o.answer(PENDING);
      expect(navigate).toHaveBeenCalledOnce();
      expect(navigate.mock.calls[0]?.[1]).toMatchObject({ replaceUrl: true });
    });
  });

  describe('from the register page, whose Checkout did not open', () => {
    const NOT_OPENED = "Checkout didn't open. Your team is registered. Press Pay to try again.";

    it('says so in a focused alert beside Pay, until the next press', async () => {
      await open(DUE, '?payment=not_opened');
      expect(text(alert())).toBe(NOT_OPENED);
      expect(document.activeElement).toBe(alert());
      expect(text(o.page)).not.toContain('is registered for');
      expect(status()).toBe('Payment due');
      expect(address()).toBe(TEAM_URL);

      await pressPay();
      expect(alert()).toBeNull();
      await refuse(new Error('Server Error'));
      expect(text(alert())).toBe("Checkout didn't open. Try again.");
    });

    it.each([
      { availability: 'unavailable', notice: "isn't taking payments right now." },
      { availability: 'not_configured', notice: 'Payments are not configured' },
    ] as const)(
      'shows only the notice in place of Pay: $availability',
      async ({ availability, notice }) => {
        await open({ ...DUE, availability }, '?payment=not_opened');
        expect(text(section())).toContain(notice);
        expect(alert()).toBeNull();
        expect(address()).toBe(TEAM_URL);

        await o.answer(DUE);
        expect(text(button())).toBe('Pay $400.00');
        expect(alert()).toBeNull();
      },
    );
  });

  describe('with no answer', () => {
    it('a failure says so inside the section and offers the same address again', async () => {
      o = await openLoadingTeamPayment(`?payment=${PAYMENT_ID}`);
      o.subscription(TEAM_PAYMENT)!.fail(new Error('Server Error'));
      await o.flush();
      expect(text(alert())).toBe("Payment details didn't load.");
      const retry = section().querySelector('a')!;
      expect(text(retry)).toBe('Try again');
      expect(retry.getAttribute('href')).toBe(`${TEAM_URL}?payment=${PAYMENT_ID}`);
      expect(button()).toBeNull();
      expect(text(o.page.querySelector('#roster-heading'))).toBe('Roster');
    });

    it('offline shows a line in place of the skeleton', async () => {
      o = await openLoadingTeamPayment();
      setBrowserOnline(false);
      await o.flush();
      expect(text(section())).toContain("The team payment shows when you're connected.");
      expect(section().querySelector('[data-slot="skeleton"]')).toBeNull();
    });
  });
});
