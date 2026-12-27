import { userEvent } from 'vitest/browser';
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
import { setBrowserOnline } from './testing/offline-view';
import {
  ACTIVE,
  DETAILS_DUE,
  FEES,
  NEXT_BILL,
  NO_FEES,
  NOT_CONNECTED,
  openLoadingPayments,
  openPayments,
  RESTRICTED,
  REVIEWING,
  STATUS,
} from './testing/payments-harness';

type Opened = Awaited<ReturnType<typeof openLoadingPayments>>;

async function offline(): Promise<Opened> {
  const o = await openPayments(DETAILS_DUE);
  setBrowserOnline(false);
  await o.flush();
  return o;
}

async function startFailed(): Promise<Opened> {
  const o = await openPayments(DETAILS_DUE);
  await userEvent.click(o.page.querySelector('main button')!);
  await o.flush();
  o.convex.calls[0].reject(new Error('Server Error'));
  await o.flush();
  return o;
}

async function statusFailed(): Promise<Opened> {
  const o = await openLoadingPayments();
  o.subscription(STATUS)!.fail(new Error('Server Error'));
  await o.flush();
  return o;
}

async function billUnanswered(): Promise<Opened> {
  const o = await openLoadingPayments();
  await o.answer(ACTIVE);
  return o;
}

async function billOffline(): Promise<Opened> {
  const o = await billUnanswered();
  setBrowserOnline(false);
  await o.flush();
  return o;
}

async function billFailed(): Promise<Opened> {
  const o = await openPayments(ACTIVE);
  o.subscription(NEXT_BILL)!.fail(new Error('Server Error'));
  await o.flush();
  return o;
}

const LONG_NAME =
  'Saltwater Shoreline Recreational Beach Volleyball Association of the Coastal Bend';
const LARGEST_BILL = {
  groups: [
    ...FEES.groups,
    {
      ...FEES.groups[0],
      leagueName: `${LONG_NAME} Midweek`,
      seasonName: LONG_NAME.replaceAll(' ', ''),
      count: 12_000,
      amountCents: 2_400_000,
    },
  ],
  totalCents: 2_401_000,
  more: true,
};

const STATES = [
  { state: 'loading', open: () => openLoadingPayments(), stops: 0 },
  { state: 'not connected', open: () => openPayments(NOT_CONNECTED), stops: 1 },
  { state: 'details due', open: () => openPayments(DETAILS_DUE), stops: 1 },
  { state: 'nothing due', open: () => openPayments(REVIEWING), stops: 1 },
  { state: 'restricted', open: () => openPayments(RESTRICTED), stops: 1 },
  { state: 'active', open: () => openPayments(ACTIVE), stops: 1 },
  { state: 'checking', open: () => openPayments({ ...REVIEWING, checking: true }), stops: 1 },
  {
    state: 'check failed',
    open: () => openPayments({ ...RESTRICTED, checkFailed: true }),
    stops: 2,
  },
  { state: 'not configured', open: () => openPayments(ACTIVE, { configured: false }), stops: 0 },
  {
    state: 'simulated, not connected',
    open: () => openPayments(NOT_CONNECTED, { simulated: true }),
    stops: 1,
  },
  { state: 'simulated, active', open: () => openPayments(ACTIVE, { simulated: true }), stops: 0 },
  { state: 'offline', open: offline, stops: 1 },
  { state: 'start failure', open: startFailed, stops: 2 },
  { state: 'status error', open: statusFailed, stops: 1 },
  { state: 'no fee to bill', open: () => openPayments(ACTIVE, { bill: NO_FEES }), stops: 1 },
  { state: 'fees to bill', open: () => openPayments(ACTIVE, { bill: FEES }), stops: 1 },
  {
    state: 'more fees than the page shows, with long names',
    open: () => openPayments(ACTIVE, { bill: LARGEST_BILL }),
    stops: 1,
  },
  { state: 'next bill loading', open: billUnanswered, stops: 1 },
  { state: 'next bill unanswered offline', open: billOffline, stops: 1 },
  { state: 'next bill error', open: billFailed, stops: 2 },
];

describe('AdminPayments in a browser', () => {
  afterEach(() => vi.restoreAllMocks());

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

  describe('the next platform bill', () => {
    const section = (page: HTMLElement) =>
      page.querySelector<HTMLElement>('[aria-labelledby="next-bill-heading"]')!;

    it.each([
      { width: 'a phone', screen: PHONE },
      { width: 'a desktop', screen: DESKTOP },
    ])('keeps every amount whole and on the right on $width', async ({ screen }) => {
      await setScreen(screen);
      const { page } = await openPayments(ACTIVE, { bill: LARGEST_BILL });
      await settleLayout();
      const amounts = [...section(page).querySelectorAll<HTMLElement>('[data-slot="amount"]')];
      expect(amounts).toHaveLength(4);
      const { right } = section(page).getBoundingClientRect();
      const rights = amounts.map((amount) => amount.getBoundingClientRect().right);
      expect(new Set(rights).size).toBe(1);
      expect(rights[0]).toBeLessThan(right);
      for (const amount of amounts) {
        expect(amount.getClientRects()).toHaveLength(1);
        expect(amount.scrollWidth).toBeLessThanOrEqual(amount.clientWidth);
      }
    });

    it('gives its rows the room its skeleton took', async () => {
      await setScreen(DESKTOP);
      const o = await billUnanswered();
      await settleLayout();
      const height = section(o.page).offsetHeight;
      await o.answerBill({ ...FEES, groups: [...FEES.groups, FEES.groups[0]] });
      await settleLayout();
      expect(Math.abs(section(o.page).offsetHeight - height)).toBeLessThanOrEqual(8);
    });
  });
});
