import { userEvent } from 'vitest/browser';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import {
  openRegister,
  PLAYER_PRICED_FEE_SHOWN,
  PRICED,
  PRICED_FEE_SHOWN,
  PRICED_FULL,
  PRICED_UNAVAILABLE,
} from './testing/register-pay-harness';

type Opened = Awaited<ReturnType<typeof openRegister>>;

async function opening(): Promise<Opened> {
  const o = await openRegister(PRICED_FEE_SHOWN);
  await userEvent.fill(o.page.querySelector('#team-name')!, 'Sand Sharks');
  await userEvent.click(o.submitButton()!);
  await o.flush();
  await o.registered();
  expect(o.submitButton()!.textContent).toContain('Opening checkout…');
  return o;
}

/** The link back to the season, then the form's field and button, or the card's own link. */
const STATES = [
  { state: 'pay', open: () => openRegister(PRICED), stops: 3 },
  { state: 'pay with a shown fee', open: () => openRegister(PRICED_FEE_SHOWN), stops: 3 },
  {
    state: 'pay, simulated',
    open: () => openRegister(PRICED_FEE_SHOWN, { simulated: true }),
    stops: 3,
  },
  { state: 'pay the player price', open: () => openRegister(PLAYER_PRICED_FEE_SHOWN), stops: 3 },
  { state: 'opening Checkout', open: opening, stops: 3 },
  { state: 'waitlist', open: () => openRegister(PRICED_FULL), stops: 3 },
  {
    state: 'waitlist with a shown fee',
    open: () => openRegister({ ...PRICED_FEE_SHOWN, isFull: true, maxTeams: 8 }),
    stops: 3,
  },
  { state: 'unavailable', open: () => openRegister(PRICED_UNAVAILABLE), stops: 2 },
];

describe('RegisterTeamPage in a browser, in a priced season', () => {
  describe.each(STATES)('$state', ({ open, stops }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, stops);
    });
  });

  it('keeps the button in place, with focus on it, from the press until Checkout opens', async () => {
    await setScreen(PHONE);
    await useTouch();
    const o = await openRegister(PRICED_FEE_SHOWN);
    await userEvent.fill(o.page.querySelector('#team-name')!, 'Sand Sharks');
    const top = () => o.submitButton()!.getBoundingClientRect().top + scrollY;
    const before = top();
    await userEvent.click(o.submitButton()!);
    await o.flush();
    await o.registered();
    expect(top()).toBe(before);
    expect(document.activeElement).toBe(o.submitButton());
  });
});
