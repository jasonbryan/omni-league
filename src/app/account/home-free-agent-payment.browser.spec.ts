import { TestBed } from '@angular/core/testing';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { CONFIGURED, PAYMENTS } from '../organizations/admin/testing/payments-harness';
import { freeAgentWith, openHomePayments, PAYMENT_ID } from './testing/home-payments-harness';

type Payment = Parameters<typeof freeAgentWith>[0];

const FEE_SHOWN = { amountCents: 6_300, platformFeeCents: 300 };
const PENDING = { ...FEE_SHOWN, state: 'pending', paymentId: PAYMENT_ID } as const;
const PROCESSING = { ...PENDING, state: 'processing' } as const;
const PAID = { ...PENDING, state: 'paid' } as const;
const PAID_OFFLINE = { state: 'paid', paidOffline: true } as const;
const REFUNDED = { ...PAID, adjustments: ['Refunded'] };
const BACK = `?freeAgentPayment=${PAYMENT_ID}`;

const shown =
  (payment: Payment, query = '', simulated = false) =>
  () =>
    openHomePayments(
      { freeAgents: [freeAgentWith(payment)], camps: [], payments: { simulated } },
      query,
    );

/** The page's own controls: Pay adds one. */
const REST = 2;

const STATES = [
  { state: 'due', open: shown({}), stops: 1 },
  { state: 'due with a shown fee, simulated', open: shown(FEE_SHOWN, '', true), stops: 1 },
  { state: 'processing', open: shown(PROCESSING), stops: 0 },
  { state: 'received', open: shown(PAID, BACK), stops: 0 },
  { state: 'refunded', open: shown(REFUNDED), stops: 0 },
  { state: 'paid offline', open: shown(PAID_OFFLINE), stops: 0 },
  { state: 'failed', open: shown({ state: 'failed' }), stops: 1 },
  {
    state: 'cancelled',
    open: shown({}, '?freeAgentPayment=cancelled&freeAgent=fa_1'),
    stops: 1,
  },
  {
    state: 'not opened from the register page',
    open: shown({}, '?freeAgentPayment=not_opened&freeAgent=fa_1'),
    stops: 1,
  },
  { state: 'unavailable', open: shown({ availability: 'unavailable' }), stops: 0 },
];

const SCREENS = [
  { screen: 'phone', size: PHONE },
  { screen: 'desktop', size: DESKTOP },
];

describe('the payment on a free agent’s Home card in a browser', () => {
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

  describe.each(SCREENS)('on a $screen', ({ screen, size }) => {
    beforeEach(async () => {
      await setScreen(size);
      if (screen === 'phone') await useTouch();
    });

    it.each([
      { visit: 'one that starts due', first: FEE_SHOWN, query: '' },
      { visit: 'one that comes back from Checkout', first: PENDING, query: BACK },
    ])('the card keeps its height as the payment settles: $visit', async ({ first, query }) => {
      const o = await shown(first, query)();
      const height = () => o.freeAgentCards()[0].getBoundingClientRect().height;
      await settleLayout();
      const before = height();
      for (const payment of [PROCESSING, PAID, REFUNDED, PAID_OFFLINE]) {
        await o.answerFreeAgents([freeAgentWith(payment)]);
        await settleLayout();
        expect(height()).toBe(before);
      }
    });

    it('a card that opens paid holds no empty space for a button', async () => {
      const buttonHeight = 36;
      const paid = await shown(PAID)();
      await settleLayout();
      const paidHeight = paid.freeAgentCards()[0].getBoundingClientRect().height;
      TestBed.resetTestingModule();
      const due = await shown(FEE_SHOWN)();
      await settleLayout();
      const dueHeight = due.freeAgentCards()[0].getBoundingClientRect().height;
      expect(paidHeight).toBeLessThan(dueHeight - buttonHeight);
    });

    it('comes whole under its notice, and stays where it is', async () => {
      const freeAgents = [freeAgentWith(FEE_SHOWN)];
      const o = await openHomePayments({ freeAgents, camps: [], payments: null });
      expect(o.freeAgentCards()).toEqual([]);
      o.subscription(CONFIGURED)!.emit({ ...PAYMENTS, simulated: true });
      await o.flush();
      const box = () => o.freeAgentCards()[0].getBoundingClientRect().toJSON() as object;
      const before = box();
      await o.answerFreeAgents(freeAgents);
      await settleLayout();
      expect(box()).toEqual(before);
    });
  });
});
