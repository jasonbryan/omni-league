import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { CONFIGURED, PAYMENTS } from '../organizations/admin/testing/payments-harness';
import {
  campWith,
  COVERED,
  CREDITED_DUE,
  DUE,
  FAILED,
  FEE_SHOWN,
  openHomePayments,
  PAID,
  PAID_OFFLINE,
  PENDING,
  PROCESSING,
  SERIES_ROW,
  UNCONFIRMED,
} from './testing/home-payments-harness';

type Opened = Awaited<ReturnType<typeof openHomePayments>>;
type Payment = Parameters<typeof campWith>[0];

/** The camp in the state, beside a training series that is due. */
const shown =
  (payment: Payment, query = '', simulated = false, series = SERIES_ROW) =>
  () =>
    openHomePayments(
      { camps: [campWith(payment)], trainings: [series], payments: { simulated } },
      query,
    );

async function opening(): Promise<Opened> {
  const o = await shown(FEE_SHOWN)();
  await o.pressPay();
  return o;
}

async function refused(): Promise<Opened> {
  const o = await opening();
  o.convex.calls[0].reject(new Error('Server Error'));
  await o.flush();
  return o;
}

/** Both cards' links, the Pay of the series, and the page's own: the camp's Pay adds one. */
const REST = 5;

const STATES = [
  { state: 'due', open: shown(DUE), stops: 1 },
  { state: 'due with a shown fee, simulated', open: shown(FEE_SHOWN, '', true), stops: 1 },
  { state: 'opening', open: opening, stops: 1 },
  { state: 'refused', open: refused, stops: 1 },
  { state: 'processing', open: shown(PROCESSING), stops: 0 },
  { state: 'not to be confirmed', open: shown(UNCONFIRMED), stops: 0 },
  { state: 'received', open: shown(PAID, `?registrationPayment=${PAID.paymentId}`), stops: 0 },
  { state: 'marked paid offline', open: shown(PAID_OFFLINE), stops: 0 },
  {
    state: 'refunded, with a lost dispute',
    open: shown({ ...PAID, adjustments: ['Refunded · Dispute lost'] }),
    stops: 0,
  },
  { state: 'failed', open: shown(FAILED), stops: 1 },
  {
    state: 'cancelled',
    open: shown(PENDING, '?registrationPayment=cancelled&registration=camp_reg_1'),
    stops: 1,
  },
  {
    state: 'not opened from the register page',
    open: shown(DUE, '?registrationPayment=not_opened&registration=camp_reg_1'),
    stops: 1,
  },
  { state: 'a series with a class credit', open: shown(DUE, '', false, CREDITED_DUE), stops: 1 },
  { state: 'a series the classes cover', open: shown(DUE, '', false, COVERED), stops: 0 },
  { state: 'unavailable', open: shown({ ...DUE, availability: 'unavailable' }), stops: 0 },
  { state: 'not configured', open: shown({ ...DUE, availability: 'not_configured' }), stops: 0 },
];

describe('the payment on a Home card in a browser', () => {
  describe.each(STATES)('$state', ({ open, stops }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, REST + stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, REST + stops);
    });
  });

  it.each([
    { screen: 'phone', size: PHONE },
    { screen: 'desktop', size: DESKTOP },
  ])(
    'the cards come whole under their notice, and stay where they are, on a $screen',
    async ({ size }) => {
      await setScreen(size);
      const camps = [campWith(FEE_SHOWN)];
      const o = await openHomePayments({ camps, trainings: [SERIES_ROW], payments: null });
      expect(o.cards()).toEqual([]);
      o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, simulated: true });
      await o.flush();
      const boxes = () => o.cards().map((card) => card.getBoundingClientRect().toJSON() as object);
      const before = boxes();
      expect(before).toHaveLength(2);
      await o.answerCamps(camps);
      await settleLayout();
      expect(boxes()).toEqual(before);
    },
  );
});
