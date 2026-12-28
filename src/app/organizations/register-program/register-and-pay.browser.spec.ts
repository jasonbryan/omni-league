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
  openRegisterProgram,
  ORGANIZATION,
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

async function classPaymentOpen(): Promise<OpenedRegisterProgram> {
  const o = await openRegisterProgram(SERIES);
  await o.press();
  await o.refuse(new ConvexError({ code: 'classPaymentOpen', message: 'Open.' }));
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
  { state: 'a class payment not finished', show: classPaymentOpen, stops: 3 },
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
