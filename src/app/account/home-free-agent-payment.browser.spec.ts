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
const UNCONFIRMED = { ...PENDING, unconfirmed: true } as const;
const PAID = { ...PENDING, state: 'paid', refundableCents: 6_300 } as const;
const PAID_OFFLINE = { state: 'paid', paidOffline: true } as const;
const REFUNDED = { ...PAID, refundableCents: undefined, adjustments: ['Refunded'] };
const CLOSED = { registrationDeadline: '2027-05-15' };
/** With a short name, the note about a refund takes a line more on a phone. */
const SHORT = { ...CLOSED, organizationName: 'Rec Club' };
const LEFT = { ...SHORT, seasonStartDate: '2027-05-16', leftTeamAfterStart: true as const };
const ENDED = { ...CLOSED, seasonStartDate: '2027-05-16', seasonEndDate: '2027-05-30' };
const BACK = `?freeAgentPayment=${PAYMENT_ID}`;
const CANCELLED = '?freeAgentPayment=cancelled&freeAgent=fa_1';
const NOT_OPENED = '?freeAgentPayment=not_opened&freeAgent=fa_1';

const shown =
  (payment: Payment, query = '', simulated = false, season = {}) =>
  () =>
    openHomePayments(
      { freeAgents: [freeAgentWith(payment, season)], camps: [], payments: { simulated } },
      query,
    );

/** The page's own controls: Pay adds one. */
const REST = 2;

const STATES = [
  { state: 'due', open: shown({}), stops: 1 },
  { state: 'due with a shown fee, simulated', open: shown(FEE_SHOWN, '', true), stops: 1 },
  { state: 'processing', open: shown(PROCESSING), stops: 0 },
  { state: 'not to be confirmed', open: shown(UNCONFIRMED), stops: 0 },
  { state: 'received', open: shown(PAID, BACK), stops: 0 },
  { state: 'refunded', open: shown(REFUNDED), stops: 0 },
  { state: 'paid offline', open: shown(PAID_OFFLINE), stops: 0 },
  {
    state: 'owed a refund after the season',
    open: shown(PAID, '', false, ENDED),
    stops: 0,
  },
  {
    state: 'off their team since the season started',
    open: shown(PAID, '', false, LEFT),
    stops: 0,
  },
  { state: 'failed', open: shown({ state: 'failed' }), stops: 1 },
  {
    state: 'cancelled',
    open: shown({}, CANCELLED),
    stops: 1,
  },
  {
    state: 'not opened from the register page',
    open: shown({}, NOT_OPENED),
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
      { visit: 'one that starts due', first: FEE_SHOWN, query: '', season: {} },
      { visit: 'one that comes back from Checkout', first: PENDING, query: BACK, season: {} },
      { visit: 'one after registration closed', first: FEE_SHOWN, query: '', season: SHORT },
    ])('the card keeps its height as the payment settles: $visit', async (visit) => {
      const { first, query, season } = visit;
      const o = await shown(first, query, false, season)();
      const height = () => o.freeAgentCards()[0].getBoundingClientRect().height;
      await settleLayout();
      const before = height();
      for (const payment of [PROCESSING, UNCONFIRMED, PAID, REFUNDED, PAID_OFFLINE]) {
        await o.answerFreeAgents([freeAgentWith(payment, season)]);
        await settleLayout();
        expect(height()).toBe(before);
      }
    });

    it.each([
      { visit: 'due', payment: {} },
      { visit: 'due with a shown fee', payment: FEE_SHOWN },
    ])('the card keeps its height as payments pause and start again: $visit', async (visit) => {
      const { payment } = visit;
      const o = await shown(payment)();
      const height = () => o.freeAgentCards()[0].getBoundingClientRect().height;
      await settleLayout();
      const before = height();
      for (const availability of ['unavailable', 'available'] as const) {
        await o.answerFreeAgents([freeAgentWith({ ...payment, availability })]);
        await settleLayout();
        expect(height()).toBe(before);
      }
    });

    it.each([
      { opened: 'not taking payments', first: { availability: 'unavailable' }, query: '' },
      {
        opened: 'with no payments configured',
        first: { availability: 'not_configured' },
        query: '',
      },
      { opened: 'with a payment that can’t be confirmed', first: UNCONFIRMED, query: '' },
      { opened: 'back from a cancelled Checkout', first: FEE_SHOWN, query: CANCELLED },
      { opened: 'after Checkout did not open', first: FEE_SHOWN, query: NOT_OPENED },
    ] as const)('the card keeps its height as a mark arrives: $opened', async (visit) => {
      const { first, query } = visit;
      const o = await shown(first, query)();
      const height = () => o.freeAgentCards()[0].getBoundingClientRect().height;
      await settleLayout();
      const before = height();
      await o.answerFreeAgents([freeAgentWith({ ...first, ...PAID_OFFLINE })]);
      await settleLayout();
      expect(height()).toBe(before);
    });

    it.each([
      { who: 'never placed', season: SHORT },
      { who: 'off their team since the season started', season: LEFT },
    ])('the payment stays where it is as a refund arrives: $who', async ({ season }) => {
      const o = await shown(PAID, '', false, season)();
      const top = () =>
        o.freeAgentCards()[0].querySelector('[role="group"]')!.getBoundingClientRect().top;
      await settleLayout();
      const before = top();
      await o.answerFreeAgents([freeAgentWith(REFUNDED, season)]);
      await settleLayout();
      expect(top()).toBe(before);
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

    it('a card that opens with a payment that can’t be confirmed holds no empty space', async () => {
      const o = await shown({ ...UNCONFIRMED, availability: 'unavailable' })();
      await settleLayout();
      const group = o.freeAgentCards()[0].querySelector('[role="group"]')!;
      const { height } = group.querySelector('app-checkout-panel')!.getBoundingClientRect();
      expect(group.parentElement!.getBoundingClientRect().height).toBeLessThan(height + 20);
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
