import { ConvexError } from 'convex/values';
import { userEvent } from 'vitest/browser';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import {
  FEE_SHOWN,
  FULL,
  NO_PRICE,
  openRegister,
  PLAYER_PRICED_FEE_SHOWN,
  SEASON,
  TOURNAMENT,
  UNAVAILABLE,
} from './testing/register-pay-harness';

const PAGES = [
  {
    subject: 'season',
    open: (...given: Given) => openRegister(SEASON, ...given),
  },
  {
    subject: 'tournament',
    open: (...given: Given) => openRegister(TOURNAMENT, ...given),
  },
];
type Given = [
  changes?: Partial<typeof SEASON.priced & typeof TOURNAMENT.priced>,
  payments?: Parameters<typeof openRegister>[2],
];
type Opened = Awaited<ReturnType<(typeof PAGES)[number]['open']>>;
type Open = (...given: Given) => Promise<Opened>;

async function openingCheckout(open: Open): Promise<Opened> {
  const o = await open(FEE_SHOWN);
  await userEvent.fill(o.page.querySelector('#team-name')!, 'Sand Sharks');
  await userEvent.click(o.submitButton()!);
  await o.flush();
  await o.registered();
  expect(o.submitButton()!.textContent).toContain('Opening checkout…');
  return o;
}

async function paused(open: Open): Promise<Opened> {
  const o = await open(NO_PRICE);
  await userEvent.fill(o.page.querySelector('#team-name')!, 'Sand Sharks');
  await userEvent.click(o.submitButton()!);
  await o.flush();
  o.convex.calls[0].reject(new ConvexError({ code: 'platform_bill_past_due' }));
  await o.flush();
  expect(o.page.querySelector('form [role="alert"]')).toBe(document.activeElement);
  return o;
}

/** The link back, then the form's field and button, or the card's own link. */
const STATES = [
  { state: 'pay', show: (open: Open) => open(), stops: 3 },
  { state: 'pay with a shown fee', show: (open: Open) => open(FEE_SHOWN), stops: 3 },
  {
    state: 'pay, simulated',
    show: (open: Open) => open(FEE_SHOWN, { simulated: true }),
    stops: 3,
  },
  { state: 'opening Checkout', show: openingCheckout, stops: 3 },
  { state: 'waitlist', show: (open: Open) => open(FULL), stops: 3 },
  {
    state: 'waitlist with a shown fee',
    show: (open: Open) => open({ ...FEE_SHOWN, ...FULL }),
    stops: 3,
  },
  { state: 'paused', show: paused, stops: 3 },
  { state: 'unavailable', show: (open: Open) => open(UNAVAILABLE), stops: 2 },
];

describe.each(PAGES)('the register page of a priced $subject in a browser', ({ subject, open }) => {
  const states =
    subject === 'season'
      ? [
          ...STATES,
          {
            state: 'pay the player price',
            show: () => open(PLAYER_PRICED_FEE_SHOWN),
            stops: 3,
          },
        ]
      : STATES;
  describe.each(states)('$state', ({ show, stops }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await show(open);
      await settleLayout();
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await show(open);
      await settleLayout();
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, stops);
    });
  });

  it('keeps the button in place, with focus on it, from the press until Checkout opens', async () => {
    await setScreen(PHONE);
    await useTouch();
    const o = await open(FEE_SHOWN);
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
