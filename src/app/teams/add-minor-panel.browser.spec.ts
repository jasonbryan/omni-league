import { ConvexError } from 'convex/values';
import { userEvent } from 'vitest/browser';
import {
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
  openMinorPanel,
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
  async () => {
    const o = await openPlayerPrice(answerOf([PAID], more));
    await openMinorPanel(o);
    return o;
  };

const panel = () => document.querySelector<HTMLElement>('#add-minor-form')!;
const sheet = () => panel().closest<HTMLElement>('hlm-sheet-content')!;

/** The minor is on the team, and their Checkout is opening. */
async function opening(): Promise<Opened> {
  const o = await open({ newEntry: FEE })();
  await userEvent.fill(panel().querySelector('#minor-name')!, 'Leo Ray');
  await userEvent.click(panel().querySelector('button[type="submit"]')!);
  await o.flush();
  await o.answer(answerOf([PAID, minors(DUE)], { newEntry: FEE }));
  o.convex.calls[0].resolve({ rosterEntryId: minors(DUE).rosterEntryId, minorName: 'Leo R.' });
  await o.flush();
  expect(panel().textContent).toContain('Opening checkout…');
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
  const o = await open(COVERED)();
  await userEvent.fill(panel().querySelector('#minor-name')!, 'Leo Ray');
  await userEvent.click(panel().querySelector('button[type="submit"]')!);
  await o.flush();
  o.convex.calls[0].reject(new ConvexError({ code: 'payments_unavailable' }));
  await o.flush();
  expect(panel().querySelector('form [role="alert"]')).toBe(document.activeElement);
  return o;
}

async function paused(): Promise<Opened> {
  const o = await openLoadingPlayerPrice('', { ...PLAYER_TEAM, hasPlayerPrice: undefined });
  await openMinorPanel(o);
  await userEvent.fill(panel().querySelector('#minor-name')!, 'Leo Ray');
  await userEvent.click(panel().querySelector('button[type="submit"]')!);
  await o.flush();
  o.convex.calls[0].reject(new ConvexError({ code: 'platform_bill_past_due' }));
  await o.flush();
  expect(panel().querySelector('form [role="alert"]')).toBe(document.activeElement);
  return o;
}

const STATES = [
  { state: 'pay', open: open(), stops: 2 },
  { state: 'pay with a shown fee', open: open({ newEntry: FEE }), stops: 2 },
  { state: 'opening Checkout', open: opening, stops: 2 },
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

/** The panel's Tab stops, with its Close button. */
async function expectTabStops(stops: number): Promise<void> {
  const seen = new Set<Element>();
  for (let press = 0; press <= stops + 1; press++) {
    await userEvent.tab();
    expect(sheet().contains(document.activeElement), 'focus stays in the panel').toBe(true);
    seen.add(document.activeElement!);
  }
  expect(seen.size).toBe(stops + 1);
}

describe('AddMinorPanel in a browser, in a season with a player price', () => {
  describe.each(STATES)('$state', ({ open: openState, stops }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      await openState();
      await settleLayout();
      await expectNoAxeViolations(sheet());
      expectTouchTargets(sheet());
      await expectTabStops(stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      await openState();
      await settleLayout();
      await expectNoAxeViolations(sheet());
      await expectTabStops(stops);
    });
  });

  it('keeps the height of the form when the price loads', async () => {
    await setScreen(PHONE);
    await useTouch();
    const o = await openLoadingPlayerPrice();
    await openMinorPanel(o);
    await settleLayout();
    const height = () => panel().querySelector('form')!.getBoundingClientRect().height;
    const loading = height();
    await o.answer(answerOf([PAID]));
    expect(height()).toBe(loading);
  });

  it('closes on a Checkout that did not open and brings the minor’s alert into view', async () => {
    await setScreen(PHONE);
    await useTouch();
    const { page } = await notOpened();
    await vi.waitFor(() => expect(document.querySelector('hlm-sheet-content')).toBeNull());
    await settleLayout();
    const alert = page.querySelector('[data-testid="player-price"] [role="alert"]')!;
    expect(document.activeElement).toBe(alert);
    await expectNoAxeViolations(page);
    expectTouchTargets(page);
    const { top, bottom } = alert.getBoundingClientRect();
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(innerHeight);
  });
});
