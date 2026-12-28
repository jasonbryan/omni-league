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
  answerOf,
  DUE,
  minors,
  NEW_ENTRY,
  openLoadingPlayerPrice,
  openPlayerPrice,
  PAID,
  PLAYER_TEAM,
  type PlayerPayments,
} from './testing/player-price-harness';

type Opened = Awaited<ReturnType<typeof openLoadingPlayerPrice>>;

const FEE: PlayerPayments['newEntry'] = {
  ...NEW_ENTRY,
  amountCents: 6_300,
  platformFeeCents: 300,
};

const open =
  (more: Partial<PlayerPayments> = {}) =>
  () =>
    openPlayerPrice(answerOf([PAID], more));

const panel = ({ page }: Opened) => page.querySelector<HTMLElement>('#add-minor')!;

/** The minor is on the team, and their Checkout is opening. */
async function opening(): Promise<Opened> {
  const o = await openPlayerPrice(answerOf([PAID], { newEntry: FEE }));
  await userEvent.fill(panel(o).querySelector('#minor-name')!, 'Leo Ray');
  await userEvent.click(panel(o).querySelector('button')!);
  await o.flush();
  await o.answer(answerOf([PAID, minors(DUE)], { newEntry: FEE }));
  o.convex.calls[0].resolve({ rosterEntryId: minors(DUE).rosterEntryId, minorName: 'Leo R.' });
  await o.flush();
  expect(panel(o).textContent).toContain('Opening checkout…');
  return o;
}

async function notOpened(): Promise<Opened> {
  const o = await opening();
  o.convex.calls[1].reject(new Error('Server Error'));
  await o.flush();
  return o;
}

const COVERED: Partial<PlayerPayments> = {
  availability: 'unavailable',
  newEntry: { ...NEW_ENTRY, freePrepaidSlots: 1 },
};

/** The place went to someone else, and the payments do not say so yet. */
async function refusedWhileCovered(): Promise<Opened> {
  const o = await openPlayerPrice(answerOf([PAID], COVERED));
  await userEvent.fill(panel(o).querySelector('#minor-name')!, 'Leo Ray');
  await userEvent.click(panel(o).querySelector('button')!);
  await o.flush();
  o.convex.calls[0].reject(new ConvexError({ code: 'payments_unavailable' }));
  await o.flush();
  expect(panel(o).querySelector('form [role="alert"]')).toBe(document.activeElement);
  return o;
}

async function paused(): Promise<Opened> {
  const o = await openLoadingPlayerPrice('', { ...PLAYER_TEAM, hasPlayerPrice: undefined });
  await userEvent.fill(panel(o).querySelector('#minor-name')!, 'Leo Ray');
  await userEvent.click(panel(o).querySelector('button')!);
  await o.flush();
  o.convex.calls[0].reject(new ConvexError({ code: 'platform_bill_past_due' }));
  await o.flush();
  expect(panel(o).querySelector('form [role="alert"]')).toBe(document.activeElement);
  return o;
}

/** The page's own controls, without the panel's field and button. */
const PAGE_STOPS = 5;

const STATES = [
  { state: 'pay', open: open(), stops: 2 },
  { state: 'pay with a shown fee', open: open({ newEntry: FEE }), stops: 2 },
  { state: 'opening Checkout', open: opening, stops: 3 },
  { state: 'Checkout did not open', open: notOpened, stops: 3 },
  {
    state: 'team payment in progress',
    open: open({ newEntry: { ...NEW_ENTRY, teamPaymentInProgress: true } }),
    stops: 2,
  },
  { state: 'covered', open: open(COVERED), stops: 2 },
  { state: 'refused while covered', open: refusedWhileCovered, stops: 2 },
  { state: 'paused', open: paused, stops: 2 },
  { state: 'unavailable', open: open({ availability: 'unavailable' }), stops: 0 },
];

describe('AddMinorPanel in a browser, in a season with a player price', () => {
  describe.each(STATES)('$state', ({ open: openState, stops }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await openState();
      await settleLayout();
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, PAGE_STOPS + stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await openState();
      await settleLayout();
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, PAGE_STOPS + stops);
    });
  });

  it('keeps the height of the panel when the price loads', async () => {
    await setScreen(PHONE);
    await useTouch();
    const o = await openLoadingPlayerPrice();
    const height = () => panel(o).getBoundingClientRect().height;
    const loading = height();
    await o.answer(answerOf([PAID]));
    expect(height()).toBe(loading);
  });

  it('brings the minor’s alert into view, far above the panel on a phone', async () => {
    await setScreen(PHONE);
    await useTouch();
    const { page } = await notOpened();
    await settleLayout();
    const alert = page.querySelector('[data-testid="player-price"] [role="alert"]')!;
    expect(document.activeElement).toBe(alert);
    const { top, bottom } = alert.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(innerHeight);
  });
});
