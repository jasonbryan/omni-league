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
import { LONGEST_NAME, overLimit, pastDueOf, pastDueOfCreator } from '../testing/limit-refusals';
import { setBrowserOnline } from './testing/offline-view';
import {
  ACTIVE,
  DETAILS_DUE,
  DISCONNECTED,
  DISPUTES,
  FEES,
  NEXT_BILL,
  NO_DISPUTES,
  NO_FEES,
  NOT_CONNECTED,
  ONE_OVERDUE,
  OPEN_BILL,
  OPEN_DISPUTES,
  openLoadingPayments,
  openPayments,
  PAID_BILL,
  PAST_DUE_BILL,
  PLATFORM_BILLS,
  PROGRAM_FEES,
  RESTRICTED,
  REVIEWING,
  STATUS,
  TEAM_DISPUTE,
  TWO_BILLS_IN_A_MONTH,
  UNDER_FIRST_BILL_LIMIT,
  type OpenDispute,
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

async function refused(failure: Error): Promise<Opened> {
  const o = await openPayments(NOT_CONNECTED);
  await userEvent.click(o.page.querySelector('main button')!);
  await o.flush();
  o.convex.calls[0].reject(failure);
  await o.flush();
  return o;
}

async function statusFailed(): Promise<Opened> {
  const o = await openLoadingPayments();
  o.subscription(STATUS)!.fail(new Error('Server Error'));
  await o.flush();
  return o;
}

async function disputesUnanswered(): Promise<Opened> {
  const o = await openLoadingPayments();
  await o.answer(ACTIVE);
  return o;
}

async function disputesOffline(): Promise<Opened> {
  const o = await disputesUnanswered();
  setBrowserOnline(false);
  await o.flush();
  return o;
}

async function disputesFailed(): Promise<Opened> {
  const o = await openPayments(ACTIVE);
  o.subscription(OPEN_DISPUTES)!.fail(new Error('Server Error'));
  await o.flush();
  return o;
}

async function billUnanswered(): Promise<Opened> {
  const o = await disputesUnanswered();
  await o.answerDisputes(NO_DISPUTES);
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

async function platformBillsUnanswered(): Promise<Opened> {
  const o = await billUnanswered();
  await o.answerBill(NO_FEES);
  return o;
}

async function platformBillsOffline(): Promise<Opened> {
  const o = await platformBillsUnanswered();
  setBrowserOnline(false);
  await o.flush();
  return o;
}

async function platformBillsFailed(): Promise<Opened> {
  const o = await openPayments(ACTIVE);
  o.subscription(PLATFORM_BILLS)!.fail(new Error('Server Error'));
  await o.flush();
  return o;
}

const EVERY_BILL = [
  { ...OPEN_BILL, amountCents: 123_456_789 },
  { ...OPEN_BILL, period: '2026-09' },
  PAID_BILL,
  ...(['draft', 'void', 'uncollectible'] as const).map((status, index) => ({
    ...PAID_BILL,
    status,
    period: `2026-0${8 - index}`,
  })),
];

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

const LONGEST_DISPUTE: OpenDispute = {
  ...TEAM_DISPUTE,
  name: LONG_NAME.replaceAll(' ', ''),
  details: [LONG_NAME, `${LONG_NAME} Midweek`, `Player price: ${LONG_NAME.replaceAll(' ', '')}`],
  amountCents: 123_456_789,
  disconnected: true,
};
const FIFTY_DISPUTES = {
  disputes: Array.from({ length: 50 }, (_, index) => ({
    ...TEAM_DISPUTE,
    paymentId: `pay_${index}` as OpenDispute['paymentId'],
  })),
  capped: true,
};

const STATES = [
  { state: 'loading', open: () => openLoadingPayments(), stops: 0 },
  { state: 'not connected', open: () => openPayments(NOT_CONNECTED), stops: 1 },
  { state: 'disconnected', open: () => openPayments(DISCONNECTED), stops: 1 },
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
  {
    state: 'refused over the limit',
    open: () => refused(overLimit('connected_account_limit')),
    stops: 1,
  },
  { state: 'refused over a past-due bill', open: () => refused(pastDueOf()), stops: 2 },
  {
    state: 'refused over the bill of an organization with the longest name',
    open: () => refused(pastDueOf(LONGEST_NAME)),
    stops: 2,
  },
  {
    state: 'refused over the bill of an organization they only created',
    open: () => refused(pastDueOfCreator()),
    stops: 1,
  },
  { state: 'status error', open: statusFailed, stops: 1 },
  {
    state: 'open disputes',
    open: () => openPayments(ACTIVE, { disputes: DISPUTES }),
    stops: 4,
  },
  {
    state: 'disconnected, with open disputes',
    open: () => openPayments(DISCONNECTED, { disputes: DISPUTES }),
    stops: 4,
  },
  {
    state: 'simulated, with open disputes',
    open: () => openPayments(ACTIVE, { simulated: true, disputes: DISPUTES }),
    stops: 0,
  },
  {
    state: 'not configured, with open disputes',
    open: () => openPayments(ACTIVE, { configured: false, disputes: DISPUTES }),
    stops: 0,
  },
  {
    state: 'more disputes than the page shows',
    open: () => openPayments(ACTIVE, { disputes: FIFTY_DISPUTES }),
    stops: 51,
  },
  {
    state: 'a dispute with the longest names',
    open: () => openPayments(ACTIVE, { disputes: { disputes: [LONGEST_DISPUTE], capped: false } }),
    stops: 2,
  },
  { state: 'disputes loading', open: disputesUnanswered, stops: 1 },
  { state: 'disputes unanswered offline', open: disputesOffline, stops: 1 },
  { state: 'disputes error', open: disputesFailed, stops: 2 },
  { state: 'no fee to bill', open: () => openPayments(ACTIVE, { bill: NO_FEES }), stops: 1 },
  {
    state: 'fees to bill under the limit before the first bill',
    open: () => openPayments(ACTIVE, { bill: UNDER_FIRST_BILL_LIMIT }),
    stops: 1,
  },
  { state: 'fees to bill', open: () => openPayments(ACTIVE, { bill: FEES }), stops: 1 },
  {
    state: 'fees of a camp and a training program',
    open: () => openPayments(ACTIVE, { bill: PROGRAM_FEES }),
    stops: 1,
  },
  {
    state: 'more fees than the page shows, with long names',
    open: () => openPayments(ACTIVE, { bill: LARGEST_BILL }),
    stops: 1,
  },
  { state: 'next bill loading', open: billUnanswered, stops: 1 },
  { state: 'next bill unanswered offline', open: billOffline, stops: 1 },
  { state: 'next bill error', open: billFailed, stops: 2 },
  {
    state: 'platform bills of every status, two open',
    open: () => openPayments(ACTIVE, { platformBills: EVERY_BILL }),
    stops: 3,
  },
  {
    state: 'a past-due bill, in the banner and in the list',
    open: () => openPayments(ACTIVE, { platformBills: [PAST_DUE_BILL], overdueBills: ONE_OVERDUE }),
    stops: 3,
  },
  {
    state: 'disconnected, with two bills of one month',
    open: () => openPayments(DISCONNECTED, { platformBills: TWO_BILLS_IN_A_MONTH }),
    stops: 2,
  },
  { state: 'platform bills loading', open: platformBillsUnanswered, stops: 1 },
  { state: 'platform bills unanswered offline', open: platformBillsOffline, stops: 1 },
  { state: 'platform bills error', open: platformBillsFailed, stops: 2 },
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

  describe.each([
    { width: 'a phone', screen: PHONE, touch: false },
    { width: 'a touched phone', screen: PHONE, touch: true },
    { width: 'a desktop', screen: DESKTOP, touch: false },
  ])('the Stripe account card on $width', ({ screen, touch }) => {
    it.each([
      { state: 'disconnected', account: DISCONNECTED },
      { state: 'not connected', account: NOT_CONNECTED },
      { state: 'details due', account: DETAILS_DUE },
      { state: 'nothing due', account: REVIEWING },
      { state: 'active', account: ACTIVE },
    ])('keeps its height as its answer arrives: $state', async ({ account }) => {
      await setScreen(screen);
      if (touch) await useTouch();
      const o = await openLoadingPayments();
      const height = () =>
        o.page.querySelector('[aria-labelledby="stripe-account-heading"]')!.getBoundingClientRect()
          .height;
      await settleLayout();
      const loading = height();
      await o.answer(account);
      await settleLayout();
      expect(height()).toBe(loading);
    });
  });

  describe('the disputes', () => {
    const SECTIONS = ['disputes-heading', 'next-bill-heading', 'platform-bills-heading'];
    const section = (page: HTMLElement) => page.querySelector<HTMLElement>('#disputes')!;
    const sizes = [
      { width: 'a phone', screen: PHONE },
      { width: 'a desktop', screen: DESKTOP },
    ];

    type Answer = 'account' | 'disputes' | 'next' | 'bills';
    const ORDERS: Answer[][] = [
      ['account', 'disputes', 'next', 'bills'],
      ['bills', 'next', 'disputes', 'account'],
      ['next', 'account', 'bills', 'disputes'],
    ];

    it.each(sizes.flatMap((size) => ORDERS.map((order) => ({ ...size, order }))))(
      'moves no section on $width when the answers come as $order',
      async ({ screen, order }) => {
        await setScreen(screen);
        const o = await openLoadingPayments();
        const answers: Record<Answer, () => Promise<void>> = {
          account: () => o.answer(ACTIVE),
          disputes: () => o.answerDisputes(DISPUTES),
          next: () => o.answerBill(FEES),
          bills: () => o.answerPlatformBills([OPEN_BILL, PAID_BILL]),
        };
        const seen = new Map(SECTIONS.map((id) => [id, new Set<number>()]));
        for (const name of order) {
          await answers[name]();
          await settleLayout();
          for (const [id, places] of seen) {
            const shown = o.page.querySelector(`[aria-labelledby="${id}"]`);
            if (shown) places.add(Math.round(shown.getBoundingClientRect().top + scrollY));
          }
        }
        expect([...seen.values()].map((places) => places.size)).toEqual([1, 1, 1]);
      },
    );

    it.each(sizes)('keeps every amount whole and on the right on $width', async ({ screen }) => {
      await setScreen(screen);
      const { page } = await openPayments(ACTIVE, {
        disputes: { disputes: [LONGEST_DISPUTE, TEAM_DISPUTE], capped: false },
      });
      await settleLayout();
      const amounts = [...section(page).querySelectorAll<HTMLElement>('[data-slot="amount"]')];
      const rights = amounts.map((amount) => amount.getBoundingClientRect().right);
      expect(rights).toHaveLength(2);
      expect(rights[0]).toBe(rights[1]);
      expect(rights[0]).toBeLessThan(section(page).getBoundingClientRect().right);
      for (const amount of amounts) {
        expect(amount.getClientRects()).toHaveLength(1);
        expect(amount.scrollWidth).toBeLessThanOrEqual(amount.clientWidth);
      }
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

    it.each([
      { width: 'a phone', screen: PHONE },
      { width: 'a desktop', screen: DESKTOP },
    ])('moves no row for the limit before the first bill on $width', async ({ screen }) => {
      await setScreen(screen);
      const o = await billUnanswered();
      await settleLayout();
      const topOf = (selector: string) =>
        section(o.page).querySelector(selector)!.getBoundingClientRect().top;
      const waiting = topOf('[data-slot="bill-skeleton-row"]');
      await o.answerBill(UNDER_FIRST_BILL_LIMIT);
      await settleLayout();
      expect(topOf('li')).toBe(waiting);
      expect(topOf('[data-slot="first-bill-limit"]')).toBeGreaterThan(waiting);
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

  describe('the platform bills', () => {
    const NEXT = '[aria-labelledby="next-bill-heading"]';
    const BILLS = '[aria-labelledby="platform-bills-heading"]';
    const place = (page: HTMLElement, selector: string) => {
      const section = page.querySelector<HTMLElement>(selector);
      return section && Math.round(section.getBoundingClientRect().top + scrollY);
    };

    it.each([
      { width: 'a phone', first: 'the next bill', screen: PHONE },
      { width: 'a phone', first: 'the platform bills', screen: PHONE },
      { width: 'a desktop', first: 'the next bill', screen: DESKTOP },
      { width: 'a desktop', first: 'the platform bills', screen: DESKTOP },
    ])('moves nothing on $width when $first come first', async ({ first, screen }) => {
      await setScreen(screen);
      const o = await billUnanswered();
      await settleLayout();
      const nextAt = place(o.page, NEXT);
      const answerNext = () => o.answerBill(NO_FEES);
      const answerBills = () => o.answerPlatformBills([OPEN_BILL, PAID_BILL]);
      const seen: number[] = [];
      for (const answer of first === 'the next bill'
        ? [answerNext, answerBills]
        : [answerBills, answerNext]) {
        await answer();
        await settleLayout();
        expect(place(o.page, NEXT)).toBe(nextAt);
        const at = place(o.page, BILLS);
        if (at !== null) seen.push(at);
      }
      expect(seen.length).toBeGreaterThan(0);
      expect(new Set(seen).size).toBe(1);
    });

    it('gives three rows the room its skeleton took', async () => {
      await setScreen(PHONE);
      const o = await platformBillsUnanswered();
      await settleLayout();
      const heightOf = () => o.page.querySelector<HTMLElement>(BILLS)!.offsetHeight;
      const skeleton = heightOf();
      await o.answerPlatformBills(
        ['2026-11', '2026-10', '2026-09'].map((period) => ({ ...PAID_BILL, period })),
      );
      await settleLayout();
      expect(heightOf()).toBe(skeleton);
    });
  });
});
