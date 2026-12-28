import { userEvent } from 'vitest/browser';
import { ConvexError } from 'convex/values';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../../core/testing/browser/accessible';
import {
  DESKTOP,
  PHONE,
  setScreen,
  settleLayout,
  useTouch,
} from '../../core/testing/browser/screen';
import { CONFIGURED, PAYMENTS } from '../admin/testing/payments-harness';
import {
  CAMP,
  FULL_CREDIT,
  openRegisterProgram,
  ORGANIZATION,
  PART_CREDIT,
  PART_CREDIT_WITH_FEE,
  SAM,
  SERIES,
  UNAVAILABLE,
  type OpenedRegisterProgram,
} from './testing/register-and-pay-harness';

const openCamp = (changes?: object, payments?: { simulated: boolean }) => () =>
  openRegisterProgram(CAMP, changes, payments);

async function openingCheckout(): Promise<OpenedRegisterProgram> {
  const o = await openRegisterProgram(CAMP, CAMP.feeShown, { simulated: true });
  await o.press();
  await o.registered();
  expect(o.submitButton()!.textContent).toContain('Opening checkout…');
  return o;
}

async function forChild(): Promise<OpenedRegisterProgram> {
  const o = await openRegisterProgram(CAMP, CAMP.feeShown, { simulated: true });
  await o.nameChild('Sam R.');
  return o;
}

async function withErrors(): Promise<OpenedRegisterProgram> {
  const o = await openRegisterProgram(CAMP, CAMP.feeShown, { simulated: true });
  await o.nameChild('');
  await userEvent.click(o.submitButton()!);
  await o.flush();
  expect(o.page.querySelector('#minor-name-error')).not.toBeNull();
  return o;
}

async function refused(): Promise<OpenedRegisterProgram> {
  const o = await openRegisterProgram(CAMP);
  await o.press();
  await o.refuse(new ConvexError({ code: 'payments_unavailable', organizationName: ORGANIZATION }));
  return o;
}

async function paused(): Promise<OpenedRegisterProgram> {
  const o = await openRegisterProgram(CAMP, { payment: undefined, payments: undefined });
  await o.nameChild('Sam R.');
  await o.confirmAge();
  await userEvent.click(o.submitButton()!);
  await o.flush();
  await o.refuse(new ConvexError({ code: 'platform_bill_past_due' }));
  await settleLayout();
  const alert = o.page.querySelector<HTMLElement>('form [role="alert"]')!;
  expect(alert).toBe(document.activeElement);
  const { top, bottom } = alert.getBoundingClientRect();
  expect(top).toBeGreaterThanOrEqual(0);
  expect(bottom).toBeLessThanOrEqual(innerHeight);
  return o;
}

async function refusedWithCoveredChild(): Promise<OpenedRegisterProgram> {
  const o = await openRegisterProgram(SERIES, {
    ...UNAVAILABLE,
    credits: [{ ...FULL_CREDIT, participant: SAM }],
  });
  await o.press();
  await o.refuse(new ConvexError({ code: 'payments_unavailable', organizationName: ORGANIZATION }));
  return o;
}

async function classPaymentOpen(unconfirmed = false): Promise<OpenedRegisterProgram> {
  const o = await openRegisterProgram(SERIES);
  await o.press();
  await o.refuse(new ConvexError({ code: 'classPaymentOpen', message: 'Open.', unconfirmed }));
  return o;
}

const openSeries = (changes: object) => () =>
  openRegisterProgram(SERIES, changes, { simulated: true });

/** One child whose classes cover the series, and one with something left, whose lines are the longest. */
const CHILDREN = {
  ...SERIES.feeShown,
  credits: [
    { ...FULL_CREDIT, participant: SAM },
    { ...PART_CREDIT_WITH_FEE, participant: { kind: 'minor', minorName: 'Mia R.' } },
  ],
};

async function childWithCredit(): Promise<OpenedRegisterProgram> {
  const o = await openSeries(CHILDREN)();
  await o.nameChild('Mia R.');
  expect(o.submitButton()!.textContent).toContain('Register and pay $105.00');
  return o;
}

/** The link back, then the form's choice, its fields, and its button, or the card's own links. */
const STATES = [
  { state: 'pay', show: openCamp(), stops: 4 },
  { state: 'pay with a shown fee', show: openCamp(CAMP.feeShown), stops: 4 },
  {
    state: 'pay with a shown fee, simulated',
    show: openCamp(CAMP.feeShown, { simulated: true }),
    stops: 4,
  },
  { state: 'pay for a child', show: forChild, stops: 5 },
  { state: 'errors', show: withErrors, stops: 5 },
  { state: 'opening Checkout', show: openingCheckout, stops: 4 },
  {
    state: 'waitlist with a shown fee',
    show: openCamp({ ...CAMP.feeShown, ...CAMP.full }),
    stops: 4,
  },
  { state: 'unavailable', show: openCamp(UNAVAILABLE), stops: 2 },
  { state: 'refused while unavailable', show: refused, stops: 2 },
  {
    state: 'refused while unavailable, with a way back to the form',
    show: refusedWithCoveredChild,
    stops: 3,
  },
  { state: 'a class credit', show: openSeries({ credits: [PART_CREDIT] }), stops: 4 },
  {
    state: 'classes that cover the series',
    show: openSeries({ credits: [FULL_CREDIT] }),
    stops: 4,
  },
  { state: 'a class credit for a child, with a shown fee', show: childWithCredit, stops: 5 },
  {
    state: 'waitlist with a class credit',
    show: openSeries({ ...SERIES.full, credits: [PART_CREDIT] }),
    stops: 4,
  },
  { state: 'a class payment not finished', show: () => classPaymentOpen(), stops: 3 },
  {
    state: "a class payment that can't be confirmed",
    show: () => classPaymentOpen(true),
    stops: 3,
  },
  { state: 'free, while billed additions are paused', show: paused, stops: 5 },
];

describe('the register page of a priced camp or training program in a browser', () => {
  describe.each(STATES)('$state', ({ show, stops }) => {
    it('passes axe, the Tab order clear of the footer, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await show();
      await settleLayout();
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await show();
      await settleLayout();
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, stops);
    });
  });

  describe.each([
    { screen: 'phone', size: PHONE },
    { screen: 'desktop', size: DESKTOP },
  ])('on a $screen', ({ size }) => {
    it('the form comes whole, with its notice and its fee, and keeps its height', async () => {
      await setScreen(size);
      const o = await openRegisterProgram(CAMP, CAMP.feeShown, null);
      const form = () => o.page.querySelector('form');
      expect(form()).toBeNull();
      o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, simulated: true });
      await o.flush();
      const height = form()!.getBoundingClientRect().height;
      await o.answer(CAMP.feeShown);
      await settleLayout();
      expect(form()!.getBoundingClientRect().height).toBe(height);
      expect(form()!.textContent).toContain('Simulated payments:');
    });

    it.each([
      { form: 'register', changes: CHILDREN },
      { form: 'waitlist', changes: { ...CHILDREN, ...SERIES.full } },
    ])('typing a child’s name moves nothing on the $form form', async ({ changes }) => {
      await setScreen(size);
      // The age statement names the child too, and wraps by the length of the name.
      const o = await openSeries({ ...changes, minimumAge: undefined, maximumAge: undefined })();
      await o.nameChild('');
      const boxes = () =>
        [
          o.page.querySelector('form')!,
          o.page.querySelector('#minor-name')!,
          o.submitButton()!,
        ].map((element) => {
          const { height, top } = element.getBoundingClientRect();
          return { height, top: top + scrollY };
        });
      await settleLayout();
      const before = boxes();
      for (const name of ['Sam', 'Sam R.', 'Mia R.', 'mia  r.', 'Ana B.']) {
        await o.nameChild(name);
        await settleLayout();
        expect(boxes(), name).toEqual(before);
      }
    });

    it('keeps the form and its button in place from the press until Checkout opens', async () => {
      await setScreen(size);
      const o = await openRegisterProgram(CAMP, CAMP.feeShown, { simulated: true });
      await o.confirmAge();
      const box = () => {
        const { height } = o.page.querySelector('form')!.getBoundingClientRect();
        return { height, top: o.submitButton()!.getBoundingClientRect().top + scrollY };
      };
      const before = box();
      await o.press();
      await o.registered();
      expect(o.submitButton()!.textContent).toContain('Opening checkout…');
      expect(box()).toEqual(before);
      expect(document.activeElement).toBe(o.submitButton());
    });
  });
});
