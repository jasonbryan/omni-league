import { userEvent } from 'vitest/browser';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { FREE_AGENT, FREE_AGENT_ROW, openRegister } from './testing/register-pay-harness';

type Changes = Parameters<typeof openRegister<typeof FREE_AGENT.priced>>[1];

const FEE_SHOWN = {
  freeAgentPayment: { priceCents: 6_000, amountCents: 6_300, platformFeeCents: 300 },
} satisfies Changes;
const WAITING_UNPAID = {
  freeAgent: { status: 'waiting', registeredAt: FREE_AGENT_ROW.registeredAt, paymentDue: true },
} satisfies Changes;

const open = (changes: Changes = {}, payments?: Parameters<typeof openRegister>[2]) =>
  openRegister(FREE_AGENT, changes, payments);

async function openingCheckout() {
  const o = await open(FEE_SHOWN);
  await userEvent.click(o.submitButton()!);
  await o.flush();
  await registered(o);
  return o;
}

async function registered(o: Awaited<ReturnType<typeof open>>): Promise<void> {
  await o.answer({ ...FEE_SHOWN, ...WAITING_UNPAID });
  o.callsOf(FREE_AGENT.register)[0].resolve(FREE_AGENT_ROW);
  await o.flush();
  expect(o.submitButton()!.textContent).toContain('Opening checkout…');
}

/** The link back, then the form's button or the card's own links. */
const STATES = [
  { state: 'pay', show: () => open(), stops: 2 },
  {
    state: 'pay with a shown fee, simulated',
    show: () => open(FEE_SHOWN, { simulated: true }),
    stops: 2,
  },
  { state: 'opening Checkout', show: openingCheckout, stops: 2 },
  { state: 'registered and unpaid', show: () => open(WAITING_UNPAID), stops: 3 },
  { state: 'unavailable', show: () => open({ payments: 'unavailable' }), stops: 2 },
];

describe('the free agent register page of a season with a player price, in a browser', () => {
  describe.each(STATES)('$state', ({ show, stops }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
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

  it.each([
    { screen: 'phone', size: PHONE },
    { screen: 'desktop', size: DESKTOP },
  ])(
    'keeps the form in place from the press until Checkout opens, on a $screen',
    async ({ size }) => {
      await setScreen(size);
      const o = await open(FEE_SHOWN);
      const box = () => o.page.querySelector('form')!.getBoundingClientRect().toJSON() as object;
      await settleLayout();
      const before = box();
      await userEvent.click(o.submitButton()!);
      await o.flush();
      expect(box()).toEqual(before);
      await registered(o);
      await settleLayout();
      expect(box()).toEqual(before);
      expect(document.activeElement).toBe(o.submitButton());
    },
  );
});
