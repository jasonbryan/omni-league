import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { text } from '../organizations/admin/testing/admin-harness';
import { CONFIGURED, PAYMENTS } from '../organizations/admin/testing/payments-harness';
import { SELF_PARTICIPANT } from '../../../convex/lib/individualRegistration';
import {
  CAMP_ROW,
  campWith,
  CHECKOUT,
  COVERED,
  CREDITED_DUE,
  CREDITED_PAID,
  DUE,
  FAILED,
  FEE_SHOWN,
  openHomePayments,
  PAID,
  PAID_OFFLINE,
  PAYMENT_ID,
  PENDING,
  PROCESSING,
  SERIES_ROW,
  START,
  UNCONFIRMED,
} from './testing/home-payments-harness';

const SIMULATED = 'Simulated payments: no real Stripe account or money is used on this site.';

describe('paying for a camp or training registration from Home', () => {
  let o: Awaited<ReturnType<typeof openHomePayments>>;

  const open = async (...given: Parameters<typeof openHomePayments>) => {
    o = await openHomePayments(...given);
  };
  const card = () => o.cards()[0];
  const status = (of = card()) => text(of.querySelector('[role="status"]'));
  const alert = () => o.page.querySelector<HTMLElement>('main [role="alert"]');
  const button = () => card().querySelector('button');
  const address = () => TestBed.inject(Router).url;

  afterEach(() => vi.restoreAllMocks());

  it('due: names the price on the card and offers to pay it, by camp and by who it is for', async () => {
    await open();
    expect(text(card())).toContain('Price $150.00');
    expect(status()).toBe('Payment due');
    expect(text(button())).toBe('Pay $150.00 for Sam R., Gulf Skills Camp: Week 1');
    expect(text(card())).toContain(
      'Paid the organizer another way? Ask them to mark it paid offline.',
    );
  });

  it('reads "Paid offline" once the organizer marks it, without a reload, with nothing left to do', async () => {
    await open({ trainings: [SERIES_ROW] });
    await o.answerCamps([campWith(PAID_OFFLINE)]);
    expect(status()).toBe('Paid offline');
    expect(text(card())).toContain('Price $150.00');
    expect(text(card())).not.toContain('Paid the organizer another way?');
    expect(button()).toBeNull();
    expect(status(o.cards()[1])).toBe('Payment due');
  });

  it('can’t be confirmed: says whom to ask, with no Pay', async () => {
    await open({ camps: [campWith(UNCONFIRMED)] });
    expect(status()).toBe(
      "This payment can't be confirmed. Ask the organizer if they received it.",
    );
    expect(button()).toBeNull();
    expect(text(card())).not.toContain('Paid the organizer another way?');
  });

  it.each([
    { kind: 'series', name: 'Pay $120.00 for yourself, Tuesday Serving Clinic: series' },
    {
      kind: 'class',
      name: 'Pay $120.00 for yourself, Tuesday Serving Clinic: class on Tue, Jul 6, 2027',
    },
  ] as const)('names a training $kind on its own Pay', async ({ kind, name }) => {
    await open({ camps: [], trainings: [{ ...SERIES_ROW, kind }] });
    expect(text(button())).toBe(name);
  });

  it('a fee shown to the payer is in the amount and named under its own button', async () => {
    const [camp, series] = [campWith(FEE_SHOWN), SERIES_ROW];
    await open({
      camps: [camp],
      trainings: [{ ...series, payment: { ...series.payment!, platformFeeCents: 600 } }],
    });
    const fees = o
      .payButtons()
      .map((pay) => document.getElementById(pay.getAttribute('aria-describedby')!));
    expect(fees.map(text)).toEqual([
      'Includes a $7.50 platform fee.',
      'Includes a $6.00 platform fee.',
    ]);
    expect(text(button())).toContain('Pay $157.50');
  });

  describe('a series that took the place of paid classes', () => {
    const LESS = "Less a $20.00 credit for classes you've paid for.";
    const lines = () => [...card().querySelectorAll('app-checkout-panel p')].map(text).join(' ');

    it('due: names the price and the credit, and Pay asks for what is left', async () => {
      await open({ camps: [], trainings: [CREDITED_DUE] });
      expect(lines()).toContain(`Price $120.00 ${LESS} Payment due`);
      expect(text(button())).toContain('Pay $100.00');
    });

    it('paid: keeps the credit beside the price', async () => {
      await open({ camps: [], trainings: [CREDITED_PAID] });
      expect(lines()).toContain(`Price $120.00 ${LESS} Paid`);
      expect(button()).toBeNull();
    });

    it.each(['', '?registrationPayment=not_opened&registration=training_reg_1'])(
      'covered by the classes: reads Paid, with nothing to press and no alert, at "%s"',
      async (query) => {
        await open({ camps: [], trainings: [COVERED] }, query);
        expect(lines()).toContain('Price $120.00 Your classes cover the series. Paid');
        expect(status()).toBe('Paid');
        expect(button()).toBeNull();
        expect(alert()).toBeNull();
      },
    );

    it('says nothing of a credit that a refund took back whole', async () => {
      const payment = { ...SERIES_ROW.payment!, creditCents: 0 };
      await open({ camps: [], trainings: [{ ...SERIES_ROW, payment }] });
      expect(lines()).toContain('Price $120.00 Payment due');
    });
  });

  it.each([
    { state: 'processing', payment: PROCESSING, says: 'Payment processing…', pays: false },
    { state: 'paid', payment: PAID, says: 'Paid', pays: false },
    { state: 'failed', payment: FAILED, says: 'Payment failed. Try again.', pays: true },
    {
      state: 'partly refunded',
      payment: { ...PAID, adjustments: ['Partly refunded ($20.00)'] },
      says: 'Paid Partly refunded ($20.00)',
      pays: false,
    },
  ])('$state: says so', async ({ payment, says, pays }) => {
    await open({ camps: [campWith(payment)] });
    expect(status()).toBe(says);
    expect(button() !== null).toBe(pays);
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
      await open({ camps: [campWith({ ...DUE, availability })] });
      expect(status()).toBe('Payment due');
      expect(text(card())).toContain(says);
      expect(button()).toBeNull();
    },
  );

  it('a registration with no price, and a person who waits, have nothing of a payment', async () => {
    await open({ camps: [CAMP_ROW, { ...CAMP_ROW, rowId: 'w', status: 'waiting', position: 1 }] });
    expect(o.cards()).toHaveLength(2);
    expect(text(o.page)).not.toContain('Price');
    expect(o.page.querySelector('main [role="status"]')).toBeNull();
  });

  it('Pay asks once for its own registration, and leaves for Checkout', async () => {
    await open({ trainings: [SERIES_ROW] });
    await o.pressPay(1);
    await o.pressPay(1);
    expect(o.convex.calls.map(({ kind, name, args }) => [kind, name, args])).toEqual([
      ['action', START, { kind: 'registration', trainingRegistrationId: 'training_reg_1' }],
    ]);
    expect(text(o.payButtons()[1])).toBe('Opening checkout…');
    o.convex.calls[0].resolve({ url: CHECKOUT });
    await o.flush();
    expect(o.opened).toEqual([CHECKOUT]);
  });

  it('Pay for a camp session asks for the camp registration', async () => {
    await open();
    await o.pressPay();
    expect(o.convex.calls.map(({ args }) => args)).toEqual([
      { kind: 'registration', campRegistrationId: 'camp_reg_1' },
    ]);
  });

  it('a press that opens nothing says so in a focused alert on its own card', async () => {
    await open({ trainings: [SERIES_ROW] });
    await o.pressPay();
    o.convex.calls[0].reject(new ConvexError({ code: 'checkout_failed' }));
    await o.flush();
    expect(text(alert())).toBe("Checkout didn't open. Try again.");
    expect(document.activeElement).toBe(alert());
    expect(card().contains(alert())).toBe(true);
  });

  it('gives focus to its card, not to the page, when a payment that settles takes the button away', async () => {
    await open({ trainings: [SERIES_ROW] });
    o.payButtons()[0].focus();
    await o.answerCamps([campWith(PAID)]);
    expect(document.activeElement).not.toBe(document.body);
    expect(card().contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Payment for Sam R., Gulf Skills Camp: Week 1',
    );
  });

  it('gives focus to its card when payments pause while Pay has it, and offers Pay again after', async () => {
    await open();
    o.payButtons()[0].focus();
    await o.answerCamps([campWith({ ...DUE, availability: 'unavailable' })]);
    expect(text(card())).toContain("Gulf Coast Sport & Social isn't taking payments right now.");
    expect(button()).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe(
      'Payment for Sam R., Gulf Skills Camp: Week 1',
    );
    await o.answerCamps([campWith(DUE)]);
    expect(text(card())).not.toContain('taking payments');
    expect(button()).not.toBeNull();
  });

  describe('back from Checkout', () => {
    it('reads as processing until the payment is paid, and says it was received', async () => {
      await open(
        { camps: [campWith(PENDING)], trainings: [SERIES_ROW] },
        `?registrationPayment=${PAYMENT_ID}`,
      );
      expect(status()).toBe('Payment processing…');
      expect(status(o.cards()[1])).toBe('Payment due');
      await o.answerCamps([campWith(PAID)]);
      expect(status()).toBe('Paid Payment received.');
    });

    it.each([
      {
        who: 'a child',
        row: campWith(DUE),
        says: "Payment not finished. Sam R. is registered; pay when you're ready.",
      },
      {
        who: 'the account holder',
        row: { ...campWith(DUE), participant: SELF_PARTICIPANT },
        says: "Payment not finished. You're registered; pay when you're ready.",
      },
    ])('cancelled: says $who is registered, on that card only, with Pay', async ({ row, says }) => {
      await open(
        { camps: [row], trainings: [SERIES_ROW] },
        '?registrationPayment=cancelled&registration=camp_reg_1',
      );
      expect(o.cards().map(status)).toEqual([says, 'Payment due']);
      expect(o.payButtons()).toHaveLength(2);
    });

    it('takes the parameters out of the address once the cards show', async () => {
      await open(
        { payments: null },
        '?registrationPayment=cancelled&registration=camp_reg_1&source=install',
      );
      expect(address()).toContain('registrationPayment=cancelled');
      o.subscription(CONFIGURED)!.emit(PAYMENTS);
      await o.flush();
      expect(address()).toBe('/app?source=install');
    });
  });

  it.each([
    {
      who: 'a child',
      row: campWith(DUE),
      says: "Checkout didn't open. Sam R. is registered. Press Pay to try again.",
    },
    {
      who: 'the account holder',
      row: { ...campWith(DUE), participant: SELF_PARTICIPANT },
      says: "Checkout didn't open. You're registered. Press Pay to try again.",
    },
  ])(
    'after a form whose Checkout did not open for $who, says so in a focused alert beside Pay',
    async ({ row, says }) => {
      await open(
        { camps: [row], trainings: [SERIES_ROW] },
        '?registrationPayment=not_opened&registration=camp_reg_1',
      );
      expect(text(alert())).toBe(says);
      expect(document.activeElement).toBe(alert());
      expect(card().contains(alert())).toBe(true);
      expect(button()).not.toBeNull();
      expect(address()).toBe('/app');
    },
  );

  describe('the simulation notice', () => {
    const notices = () => text(o.page)!.split(SIMULATED).length - 1;

    it('is once above the cards, however many have a payment', async () => {
      await open({ trainings: [SERIES_ROW], payments: { simulated: true } });
      expect(notices()).toBe(1);
      expect(o.cards().some((shown) => text(shown)!.includes(SIMULATED))).toBe(false);
    });

    it('is left out where payments are real, and where no card has one', async () => {
      await open();
      expect(notices()).toBe(0);
      TestBed.resetTestingModule();
      await open({ camps: [CAMP_ROW], payments: { simulated: true } });
      expect(notices()).toBe(0);
    });

    it('arrives with the cards, so nothing moves when it is the last to answer', async () => {
      await open({ payments: null });
      expect(o.cards()).toEqual([]);
      expect(o.page.querySelector('app-home-skeleton')).not.toBeNull();
      o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, simulated: true });
      await o.flush();
      expect(notices()).toBe(1);
      expect(o.cards()).toHaveLength(1);
    });

    it('is left out when its query fails, and the cards still show', async () => {
      await open({ payments: null });
      o.subscription(CONFIGURED)!.fail(new Error('Server Error'));
      await o.flush();
      expect(status()).toBe('Payment due');
      expect(notices()).toBe(0);
    });

    it('holds back no Home that has no payment', async () => {
      await open({ camps: [CAMP_ROW], payments: null });
      expect(o.cards()).toHaveLength(1);
    });

    it('a place given while Home is open brings its payment, with no loading state in between', async () => {
      await open({ camps: [CAMP_ROW], payments: { simulated: true } });
      await o.answerCamps([campWith(DUE)]);
      expect(status()).toBe('Payment due');
      expect(notices()).toBe(1);
    });
  });
});
