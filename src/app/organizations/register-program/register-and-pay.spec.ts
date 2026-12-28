import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import { TRAINING_REGISTRATION_MESSAGES } from '../../../../convex/lib/trainingRegistration';
import { ConvexOfflineError } from '../../core/data/convex';
import {
  expectNotSavedView,
  SIGNED_IN_BODY,
  setBrowserOnline,
} from '../../offline/testing/not-saved';
import { expectPendingSpinner } from '../../ui/testing/spinner';
import { text } from '../admin/testing/admin-harness';
import { CONFIGURED, PAYMENTS, type Payments } from '../admin/testing/payments-harness';
import {
  ADULTS_ONLY,
  CAMP,
  CHECKOUT,
  FULL_CREDIT,
  NOT_CONFIGURED,
  NOT_OPENED_HOME,
  OFFERS,
  openRegisterProgram,
  ORGANIZATION,
  PART_CREDIT,
  PART_CREDIT_WITH_FEE,
  SAM,
  SERIES,
  START,
  UNAVAILABLE,
  type OpenedRegisterProgram,
  type RegisterOffer,
} from './testing/register-and-pay-harness';

const SIMULATED = 'Simulated payments: no real Stripe account or money is used on this site.';
const UNAVAILABLE_TEXT = `${ORGANIZATION} isn't taking payments right now, so you can't register for this.`;
const NO_PRICE = { payment: undefined, payments: undefined };

describe.each(OFFERS)('registering for a priced $kind', (offer: RegisterOffer) => {
  let o: OpenedRegisterProgram;
  const open = async (changes?: object, payments?: Partial<Payments> | null) => {
    o = await openRegisterProgram(offer, changes, payments);
  };
  const { price } = offer;

  const label = () => text(o.submitButton());
  const status = () => text(o.page.querySelector('form > p[role="status"]'));
  const alert = () => o.page.querySelector<HTMLElement>('main [role="alert"]');
  const form = () => o.page.querySelector('form');
  const note = () => text(o.page.querySelector('form [role="note"]'));
  const priceFact = () =>
    [...o.page.querySelectorAll('dt')]
      .filter((term) => text(term) === 'Price')
      .map((term) => text(term.nextElementSibling));
  const router = () => TestBed.inject(Router);

  afterEach(() => vi.restoreAllMocks());

  it('names the price in the facts and on the button, and no fee the organization absorbs', async () => {
    await open();
    expect(priceFact()).toEqual([price]);
    expect(label()).toBe(`Register and pay ${price}`);
    expect(o.submitButton()!.hasAttribute('aria-describedby')).toBe(false);
    expect(text(form())).not.toContain('platform fee');
  });

  it('a fee shown to the payer is in the amount and named under it', async () => {
    await open(offer.feeShown);
    expect(priceFact()).toEqual([price]);
    expect(label()).toBe(`Register and pay ${offer.amountWithFee}`);
    const fee = document.getElementById(o.submitButton()!.getAttribute('aria-describedby')!);
    expect(text(fee)).toBe(`Includes a ${offer.fee} platform fee.`);
  });

  it('one press registers, then opens Checkout in place of the form, which stays until the page leaves', async () => {
    await open(ADULTS_ONLY);
    const navigate = vi.spyOn(router(), 'navigateByUrl');
    await o.press();
    expect(o.callsOf(offer.register)).toHaveLength(1);
    expect(o.callsOf(START)).toEqual([]);
    expect(label()).toBe('Registering…');
    expect(status()).toMatch(/^Registering for /);

    await o.registered();
    expect(o.callsOf(START).map(({ kind, args }) => [kind, args])).toEqual([
      ['action', offer.target],
    ]);
    expect(label()).toBe('Opening checkout…');
    expect(status()).toBe('Opening checkout.');
    expect(o.submitButton()!.getAttribute('aria-disabled')).toBe('true');
    expectPendingSpinner(o.submitButton());
    expect(document.activeElement).toBe(o.submitButton());

    o.callsOf(START)[0].resolve({ url: CHECKOUT });
    await o.flush();
    expect(o.replaced).toEqual([CHECKOUT]);
    expect(navigate).not.toHaveBeenCalled();
    expect(label()).toBe('Opening checkout…');
  });

  it('a guardian registers and pays for their child', async () => {
    await open();
    await o.nameChild('Sam R.');
    await o.press();
    expect(o.callsOf(offer.register).map(({ args }) => args)).toEqual([
      expect.objectContaining({ participant: { kind: 'minor', minorName: 'Sam R.' } }),
    ]);
    await o.registered();
    expect(o.callsOf(START).map(({ args }) => args)).toEqual([offer.target]);
  });

  it('keeps who is attending as they were pressed, when the account holder has just been registered', async () => {
    await open();
    await o.press();
    await o.registered();
    expect(o.page.querySelector<HTMLInputElement>('#participant-self')!.checked).toBe(true);
    expect(o.page.querySelector('#minor-name')).toBeNull();
  });

  it('tells a person who comes back that the payment is on Home', async () => {
    await open(ADULTS_ONLY);
    await o.answerRegistered();
    expect(o.submitButton()).toBeNull();
    expect(text(o.page.querySelector('main [role="status"][data-slot="alert"]'))).toContain(
      'its payment on Home.',
    );
  });

  it('sends nothing more for a press during either step', async () => {
    await open();
    await o.press();
    await o.press();
    await o.registered();
    await o.press();
    o.callsOf(START)[0].resolve({ url: CHECKOUT });
    await o.flush();
    await o.press();
    expect(o.convex.calls.map(({ name }) => name)).toEqual([offer.register, START]);
    expect(o.replaced).toEqual([CHECKOUT]);
  });

  it.each([
    { reason: 'a failure', error: new Error('Connection lost while action was in flight') },
    { reason: 'the connection dropped', error: new ConvexOfflineError() },
    { reason: 'a refusal', error: new ConvexError({ code: 'payments_unavailable' }) },
  ])('goes Home to pay there when Checkout does not open: $reason', async ({ error }) => {
    await open();
    const navigate = vi.spyOn(router(), 'navigateByUrl');
    await o.press();
    await o.registered();
    await o.refuse(error, START);
    expect(navigate.mock.calls).toEqual([[NOT_OPENED_HOME, { replaceUrl: true }]]);
    expect(o.replaced).toEqual([]);
  });

  it('leaves a person who went to another page there', async () => {
    await open();
    await o.press();
    await o.registered();
    await router().navigateByUrl('/app');
    o.callsOf(START)[0].resolve({ url: CHECKOUT });
    await o.flush();
    expect(o.replaced).toEqual([]);
    expect(router().url).toBe('/app');
  });

  it('a press for a place that went to someone else pays nothing, and offers the waitlist', async () => {
    await open();
    await o.press();
    await o.answer(offer.full);
    expect(label()).toBe('Registering…');
    await o.refuse(new ConvexError({ code: offer.fullCode, message: 'Full.' }));
    expect(o.callsOf(START)).toEqual([]);
    expect(document.activeElement).toBe(alert());
    const join = [...o.page.querySelectorAll('button')].find(
      (button) => text(button) === 'Join the waitlist',
    );
    join!.click();
    await o.flush();
    expect(label()).toBe('Join the waitlist');
    expect(note()).toContain(`If you get a place, the price of ${price} is due.`);

    await o.press();
    expect(label()).toBe('Joining…');
    o.callsOf(offer.join)[0].resolve({});
    await o.flush();
    expect(o.convex.calls.map(({ name }) => name)).toEqual([offer.register, offer.join]);
  });

  it('a person who is registered already is told so, not sent to a second Checkout', async () => {
    await open();
    await o.press();
    await o.refuse(new ConvexError({ code: 'alreadyRegistered', message: 'Registered.' }));
    expect(text(alert())).toContain("You're registered for");
    expect(document.activeElement).toBe(alert());
    expect(o.callsOf(START)).toEqual([]);
  });

  describe('the simulation notice', () => {
    it('is above the button where payments are simulated', async () => {
      await open({}, { simulated: true });
      expect(text(form())).toContain(SIMULATED);
      expect(label()).toBe(`Register and pay ${price}`);
    });

    it('is not on the page where payments are real', async () => {
      await open();
      expect(text(o.page)).not.toContain('Simulated');
    });

    it('is not on the page where a press joins the waitlist', async () => {
      await open(offer.full, { simulated: true });
      expect(text(o.page)).not.toContain('Simulated');
    });

    it('arrives with the form, so nothing moves when it is the last to answer', async () => {
      await open({}, null);
      expect(form()).toBeNull();
      expect(o.page.querySelector('[data-testid="register-skeleton"]')).not.toBeNull();
      o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, simulated: true });
      await o.flush();
      expect(text(form())).toContain(SIMULATED);
    });

    it('is left out when its query fails, and the form still shows', async () => {
      await open({}, null);
      o.subscription(CONFIGURED)!.fail(new Error('Server Error'));
      await o.flush();
      expect(label()).toBe(`Register and pay ${price}`);
      expect(text(form())).not.toContain('Simulated');
    });

    it('is not waited for offline: the page says that it is not saved', async () => {
      await open({}, null);
      setBrowserOnline(false);
      await o.flush();
      expectNotSavedView(o.page, SIGNED_IN_BODY, offer.url);
    });
  });

  describe('while the organization takes no payments', () => {
    it('says so in place of the form, with a way back', async () => {
      await open(UNAVAILABLE);
      const card = o.page.querySelector('main [data-slot="alert"]');
      expect(text(card)).toBe(UNAVAILABLE_TEXT);
      expect(card?.getAttribute('role')).toBe('status');
      expect(form()).toBeNull();
      expect(o.page.querySelector(`main a[href="${offer.programPath}"]`)).not.toBeNull();
    });

    it('goes once payments resume', async () => {
      await open(UNAVAILABLE);
      await o.answer();
      expect(label()).toBe(`Register and pay ${price}`);
    });

    it('a refused press shows the same card, whose alert takes focus, and the answers come back', async () => {
      await open();
      await o.nameChild('Sam R.');
      await o.press();
      await o.refuse(
        new ConvexError({ code: 'payments_unavailable', organizationName: ORGANIZATION }),
      );
      expect(text(alert())).toBe(UNAVAILABLE_TEXT);
      expect(document.activeElement).toBe(alert());
      expect(o.callsOf(START)).toEqual([]);

      await o.answer(UNAVAILABLE);
      expect(text(alert())).toBe(UNAVAILABLE_TEXT);
      await o.answer();
      expect(alert()).toBeNull();
      expect(o.page.querySelector<HTMLInputElement>('#minor-name')!.value).toBe('Sam R.');
    });

    it('still takes a person on the waitlist', async () => {
      await open({ ...offer.full, ...UNAVAILABLE });
      expect(note()).toContain(`If you get a place, the price of ${price} is due.`);
      await o.press();
      expect(o.convex.calls.map(({ name }) => name)).toEqual([offer.join]);
    });
  });

  it('the waitlist note names a fee shown to the payer', async () => {
    await open({ ...offer.feeShown, ...offer.full });
    expect(note()).toContain(
      `If you get a place, ${offer.amountWithFee} is due: the price and a ${offer.fee} platform fee.`,
    );
  });

  it.each([
    { name: 'where payments are not configured', changes: NOT_CONFIGURED },
    { name: 'with no price', changes: NO_PRICE },
  ])('registers as before $name, and names no amount on the waitlist', async ({ changes }) => {
    await open({ ...changes, ...offer.full });
    expect(note()).not.toContain('$');
    await o.answer(changes);
    expect(label()).toBe('Register');
    expect(o.subscription(CONFIGURED)).toBeUndefined();
    await o.press();
    await o.registered();
    expect(o.convex.calls.map(({ name }) => name)).toEqual([offer.register]);
    expect(router().url).toBe(offer.programPath);
  });
});

describe('registering for a series in place of a class', () => {
  let o: OpenedRegisterProgram;
  const alert = () => o.page.querySelector<HTMLElement>('main [role="alert"]');

  const PAYMENTS = [
    {
      payment: 'is not finished',
      refusal: {
        code: 'classPaymentOpen',
        message: TRAINING_REGISTRATION_MESSAGES.classPaymentOpen,
      },
    },
    {
      payment: "can't be confirmed",
      refusal: {
        code: 'classPaymentOpen',
        unconfirmed: true,
        message: TRAINING_REGISTRATION_MESSAGES.classPaymentUnconfirmed,
      },
    },
  ];

  it.each(PAYMENTS)(
    'tells the account holder that a class payment $payment, in an alert that takes focus',
    async ({ refusal }) => {
      o = await openRegisterProgram(SERIES);
      await o.press();
      await o.refuse(new ConvexError(refusal));
      const said = [...alert()!.querySelectorAll('span')].map(text).join(' ');
      expect(said).toBe(refusal.message);
      expect(document.activeElement).toBe(alert());
      expect(o.callsOf(START)).toEqual([]);
    },
  );

  it.each(PAYMENTS)('offers the form again after a payment that $payment', async ({ refusal }) => {
    o = await openRegisterProgram(SERIES);
    await o.press();
    await o.refuse(new ConvexError(refusal));
    o.page.querySelector<HTMLButtonElement>('[data-testid="refusal-action"]')!.click();
    await o.flush();
    expect(text(o.submitButton())).toBe('Register and pay $120.00');
  });

  it.each(PAYMENTS)('says under the name of a child that it $payment', async ({ refusal }) => {
    o = await openRegisterProgram(SERIES);
    await o.nameChild('Sam R.');
    await o.press();
    await o.refuse(new ConvexError({ ...refusal, field: 'minorName' }));
    expect(text(o.page.querySelector('#minor-name-error'))).toBe(refusal.message);
    expect(document.activeElement?.id).toBe('minor-name');
  });
});

describe.each([
  { ...CAMP, title: 'Registering for this camp is paused.' },
  { ...SERIES, title: 'Registering for this training is paused.' },
])('registering for a free $kind while billed additions are paused', ({ title, ...offer }) => {
  it.each(['platform_bill_past_due', 'stripe_disconnected', 'billed_fee_cap'])(
    '%s: says who to ask, in a focused alert, names no bill, and keeps the answers for the next press',
    async (code) => {
      const o = await openRegisterProgram(offer, NO_PRICE);
      const alert = () => o.page.querySelector<HTMLElement>('main form [role="alert"]');
      await o.nameChild('Sam R.');
      await o.press();
      await o.refuse(new ConvexError({ code }));
      expect(text(alert())).toBe(`${title} Ask the organizer.`);
      expect(document.activeElement).toBe(alert());
      expect(o.page.querySelector<HTMLInputElement>('#participant-minor')!.checked).toBe(true);
      expect(o.page.querySelector<HTMLInputElement>('#minor-name')!.value).toBe('Sam R.');
      expect(o.page.querySelector('#age-confirmed')!.getAttribute('aria-checked')).toBe('true');

      o.submitButton()!.click();
      await o.flush();
      expect(alert()).toBeNull();
      expect(o.callsOf(offer.register)).toHaveLength(2);
      await o.registered();
      expect(TestBed.inject(Router).url).toBe(offer.programPath);
    },
  );
});

describe('registering for a series after paying for classes of it', () => {
  const CREDIT_LINE = "Includes a $20.00 credit for classes you've paid for.";
  const COVERED_LINE = 'Nothing more to pay. Your classes cover the series.';
  let o: OpenedRegisterProgram;
  const open = async (changes: object, payments?: Partial<Payments>) => {
    o = await openRegisterProgram(SERIES, changes, payments);
  };
  const label = () => text(o.submitButton());
  /** What a person sees or hears under the button. */
  const underButton = () => {
    const id = o.submitButton()!.getAttribute('aria-describedby');
    if (id === null) return null;
    return [...document.getElementById(id)!.querySelectorAll('p')].map(text).join(' ');
  };
  const waitlistNote = () =>
    [...o.page.querySelectorAll('form [role="note"] p')]
      .filter((line) => line.closest('.invisible') === null)
      .map(text)
      .at(-1);
  const callNames = () => o.convex.calls.map(({ name }) => name);

  afterEach(() => vi.restoreAllMocks());

  it('names what is left on the button and the credit under it, and one press pays it', async () => {
    await open({ credits: [PART_CREDIT] });
    expect(label()).toBe('Register and pay $100.00');
    expect(underButton()).toBe(CREDIT_LINE);
    expect(text(o.page)).toContain('Price$120.00');

    await o.press();
    await o.registered();
    expect(underButton()).toBe(CREDIT_LINE);
    o.callsOf(START)[0].resolve({ url: CHECKOUT });
    await o.flush();
    expect(o.replaced).toEqual([CHECKOUT]);
  });

  it('with nothing left, says so, and registers with no Checkout', async () => {
    await open({ credits: [FULL_CREDIT] });
    expect(label()).toBe('Register');
    expect(underButton()).toBe(COVERED_LINE);

    await o.press();
    await o.registered();
    expect(callNames()).toEqual([SERIES.register]);
    expect(TestBed.inject(Router).url).toBe(SERIES.programPath);
  });

  it('a platform fee added on top is named after the credit', async () => {
    await open({ ...SERIES.feeShown, credits: [PART_CREDIT_WITH_FEE] });
    expect(label()).toBe('Register and pay $105.00');
    expect(underButton()).toBe(`${CREDIT_LINE} Includes a $5.00 platform fee.`);
  });

  it('says nothing of a credit that a refund took back whole', async () => {
    const payment = { priceCents: 12_000, amountCents: 12_000 };
    await open({ credits: [{ ...PART_CREDIT, creditCents: 0, payment }] });
    expect(label()).toBe('Register and pay $120.00');
    expect(underButton()).toBeNull();
  });

  it('takes the smaller fee of someone whose class had no price, and says nothing of a credit', async () => {
    const payment = { priceCents: 250, amountCents: 263, platformFeeCents: 13 };
    await open({
      payment: { priceCents: 250, amountCents: 450, platformFeeCents: 200 },
      credits: [{ participant: SAM, creditCents: 0, payment }],
    });
    expect(label()).toBe('Register and pay $4.50');
    await o.nameChild('Sam R.');
    expect(label()).toBe('Register and pay $2.63');
    expect(underButton()).toBe('Includes a $0.13 platform fee.');
  });

  it.each(['Sam R.', '  sam   r. '])(
    'finds the child whose class was paid by the name as typed: "%s"',
    async (name) => {
      await open({ credits: [{ ...PART_CREDIT, participant: SAM }] });
      expect(label()).toBe('Register and pay $120.00');
      expect(underButton()).toBeNull();
      await o.nameChild('Sam');
      expect(label()).toBe('Register and pay $120.00');
      await o.nameChild(name);
      expect(label()).toBe('Register and pay $100.00');
      expect(underButton()).toBe(CREDIT_LINE);
      await o.nameChild('Mia R.');
      expect(label()).toBe('Register and pay $120.00');
      expect(underButton()).toBeNull();
    },
  );

  it('keeps the simulation notice for a person who pays nothing, so it never comes and goes', async () => {
    await open({ credits: [{ ...FULL_CREDIT, participant: SAM }] }, { simulated: true });
    expect(text(o.page)).toContain(SIMULATED);
    await o.nameChild('Sam R.');
    expect(label()).toBe('Register');
    expect(text(o.page)).toContain(SIMULATED);
  });

  it('opens Home as finished when the server says there is nothing to pay after all', async () => {
    await open({ credits: [PART_CREDIT] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    await o.press();
    await o.registered();
    await o.refuse(new ConvexError({ code: 'already_paid' }), START);
    expect(navigate.mock.calls).toEqual([['/app', { replaceUrl: true }]]);
  });

  describe('where the series is full', () => {
    it.each([
      {
        credit: PART_CREDIT,
        says: "If you get a place, $100.00 is due: the price less a $20.00 credit for classes you've paid for.",
      },
      {
        credit: PART_CREDIT_WITH_FEE,
        says: "If you get a place, $105.00 is due: the price less a $20.00 credit for classes you've paid for, and a $5.00 platform fee.",
      },
      {
        credit: FULL_CREDIT,
        says: "If you get a place, there's nothing more to pay. Your classes cover the series.",
      },
    ])('the waitlist note says "$says"', async ({ credit, says }) => {
      await open({ ...SERIES.full, credits: [credit] });
      expect(label()).toBe('Join the waitlist');
      expect(waitlistNote()).toBe(says);
      expect(underButton()).toBeNull();
    });

    it('the note follows the child who is named', async () => {
      await open({ ...SERIES.full, credits: [{ ...FULL_CREDIT, participant: SAM }] });
      expect(waitlistNote()).toBe('If you get a place, the price of $120.00 is due.');
      await o.nameChild('Sam R.');
      expect(waitlistNote()).toBe(
        "If you get a place, there's nothing more to pay. Your classes cover the series.",
      );
    });
  });

  describe('while the organization takes no payments', () => {
    it('still registers a person whose classes cover the series', async () => {
      await open({ ...UNAVAILABLE, credits: [FULL_CREDIT] });
      expect(label()).toBe('Register');
      expect(underButton()).toBe(COVERED_LINE);
      await o.press();
      await o.registered();
      expect(callNames()).toEqual([SERIES.register]);
    });

    it('a refused press for someone who still owes leads back to the form, for the child whose classes cover it', async () => {
      await open({ ...UNAVAILABLE, credits: [{ ...FULL_CREDIT, participant: SAM }] });
      await o.press();
      await o.refuse(
        new ConvexError({ code: 'payments_unavailable', organizationName: ORGANIZATION }),
      );
      const card = o.page.querySelector<HTMLElement>('main [role="alert"]');
      expect(text(card)).toBe(UNAVAILABLE_TEXT);
      expect(document.activeElement).toBe(card);
      expect(o.submitButton()).toBeNull();

      const back = o.page.querySelector<HTMLButtonElement>('[data-testid="refusal-action"]')!;
      expect(text(back)).toBe('Choose someone else');
      back.click();
      await o.flush();
      expect(document.activeElement).toBe(o.page.querySelector('#participant-self'));
      await o.nameChild('Sam R.');
      expect(underButton()).toBe(COVERED_LINE);
      await o.press();
      await o.registered();
      expect(callNames()).toEqual([SERIES.register, SERIES.register]);
    });

    it('a refused press where no classes cover the series has no way back to the form', async () => {
      await open({ credits: [PART_CREDIT] });
      await o.press();
      await o.refuse(
        new ConvexError({ code: 'payments_unavailable', organizationName: ORGANIZATION }),
      );
      expect(text(o.page)).toContain(UNAVAILABLE_TEXT);
      expect(o.page.querySelector('[data-testid="refusal-action"]')).toBeNull();
    });

    it('shows a person with something left to pay that it takes none', async () => {
      await open({ ...UNAVAILABLE, credits: [PART_CREDIT] });
      expect(o.submitButton()).toBeNull();
      expect(text(o.page)).toContain(UNAVAILABLE_TEXT);
    });
  });
});

it('a camp page opened with no price on it says nothing of one', async () => {
  const o = await openRegisterProgram(CAMP, NO_PRICE);
  expect(text(o.page)).not.toContain('Price');
});
