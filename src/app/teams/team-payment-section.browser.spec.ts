import { userEvent } from 'vitest/browser';
import {
  expectEveryControlInTabOrder,
  expectNoAxeViolations,
  expectReflow,
  expectTouchTargets,
} from '../core/testing/browser/accessible';
import { DESKTOP, PHONE, setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import {
  DUE,
  FAILED,
  FEE_SHOWN,
  openLoadingTeamPayment,
  openTeamPayment,
  PAID,
  PAID_OFFLINE,
  PARTLY_REFUNDED,
  PAYMENT_ID,
  PENDING,
  PROCESSING,
  SHARKS,
  TEAM_PAYMENT,
  UNCONFIRMED,
  type TeamPayment,
} from './testing/team-payment-harness';

type Opened = Awaited<ReturnType<typeof openLoadingTeamPayment>>;

const payButton = ({ page }: Opened) =>
  page.querySelector<HTMLElement>('[data-testid="team-payment"] button')!;

async function opening(): Promise<Opened> {
  const o = await openTeamPayment(DUE);
  await userEvent.click(payButton(o));
  await o.flush();
  return o;
}

async function refused(): Promise<Opened> {
  const o = await opening();
  o.convex.calls[0].reject(new Error('Server Error'));
  await o.flush();
  return o;
}

async function offline(): Promise<Opened> {
  const o = await openTeamPayment(DUE);
  setBrowserOnline(false);
  await o.flush();
  return o;
}

async function loadFailed(): Promise<Opened> {
  const o = await openLoadingTeamPayment();
  o.subscription(TEAM_PAYMENT)!.fail(new Error('Server Error'));
  await o.flush();
  return o;
}

const answered = (payment: TeamPayment, query?: string) => () => openTeamPayment(payment, query);
const simulated = (payment: TeamPayment) => async () => {
  const o = await openTeamPayment(payment, '', { simulated: true });
  expect(o.page.textContent).toContain('Simulated payments:');
  return o;
};

/** The team page's own links and buttons. A phone also has the link to the invite form. */
const PAGE_STOPS = { phone: 10, desktop: 9 };

const STATES = [
  { state: 'loading', open: () => openLoadingTeamPayment(), stops: 0 },
  { state: 'due', open: answered(DUE), stops: 1 },
  { state: 'due with a shown fee', open: answered(FEE_SHOWN), stops: 1 },
  { state: 'opening', open: opening, stops: 1 },
  { state: 'processing', open: answered(PROCESSING), stops: 0 },
  { state: 'not to be confirmed', open: answered(UNCONFIRMED), stops: 0 },
  { state: 'received', open: answered(PAID, `?payment=${PAYMENT_ID}`), stops: 0 },
  { state: 'paid offline', open: answered(PAID_OFFLINE), stops: 0 },
  { state: 'partly refunded', open: answered(PARTLY_REFUNDED), stops: 0 },
  {
    state: 'refunded, with a lost dispute',
    open: answered({ ...PAID, adjustments: ['Refunded · Dispute lost'] }),
    stops: 0,
  },
  { state: 'failed', open: answered(FAILED), stops: 1 },
  { state: 'cancelled', open: answered(PENDING, '?payment=cancelled'), stops: 1 },
  {
    state: 'not opened from the register page',
    open: answered(DUE, '?payment=not_opened'),
    stops: 1,
  },
  { state: 'unavailable', open: answered({ ...DUE, availability: 'unavailable' }), stops: 0 },
  { state: 'not configured', open: answered({ ...DUE, availability: 'not_configured' }), stops: 0 },
  { state: 'simulated, due', open: simulated(DUE), stops: 1 },
  { state: 'simulated, processing', open: simulated(PROCESSING), stops: 0 },
  { state: 'simulated, paid', open: simulated(PAID), stops: 0 },
  { state: 'refused', open: refused, stops: 1 },
  { state: 'load error', open: loadFailed, stops: 1 },
  { state: 'offline', open: offline, stops: 1 },
];

describe('TeamPaymentSection in a browser', () => {
  afterEach(() => vi.restoreAllMocks());

  describe.each(STATES)('$state', ({ open, stops }) => {
    it('passes axe, the Tab order, 44px targets, and reflow on a phone', async () => {
      await setScreen(PHONE);
      await useTouch();
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      expectTouchTargets(page);
      await expectEveryControlInTabOrder(page, PAGE_STOPS.phone + stops);
      await expectReflow();
    });

    it('passes axe and the Tab order on a desktop', async () => {
      await setScreen(DESKTOP);
      const { page } = await open();
      await settleLayout();
      await expectNoAxeViolations(page);
      await expectEveryControlInTabOrder(page, PAGE_STOPS.desktop + stops);
    });
  });

  it.each([
    { screen: 'phone', size: PHONE },
    { screen: 'desktop', size: DESKTOP },
  ])('on a $screen, payments that pause take Pay away and leave the focus in view', async (on) => {
    await setScreen(on.size);
    if (on.screen === 'phone') await useTouch();
    const o = await openTeamPayment(DUE);
    payButton(o).scrollIntoView({ block: 'center' });
    payButton(o).focus();
    await settleLayout();
    const section = o.page.querySelector<HTMLElement>('[data-testid="team-payment"]')!;
    const top = section.getBoundingClientRect().top;

    await o.answer({ ...DUE, availability: 'unavailable' });
    await settleLayout();

    expect(payButton(o)).toBeNull();
    expect(section.textContent).toContain("isn't taking payments right now.");
    expect(document.activeElement).toBe(section);
    expect(section.getBoundingClientRect().top).toBe(top);
    await expectNoAxeViolations(o.page);
  });

  const LONG_NAME = 'Coastal Bend Adult Recreational Volleyball, Soccer, and Softball Association';

  describe.each([
    { screen: 'phone', size: PHONE },
    { screen: 'desktop', size: DESKTOP },
  ])('on a $screen', ({ screen, size }) => {
    beforeEach(async () => {
      await setScreen(size);
      if (screen === 'phone') await useTouch();
    });

    it.each([
      { what: 'a due payment', payment: DUE, name: SHARKS.organization.name },
      { what: 'a payment with a shown fee', payment: FEE_SHOWN, name: SHARKS.organization.name },
      { what: 'an organization with a long name', payment: DUE, name: LONG_NAME },
    ])(
      'nothing below moves as payments pause and start again: $what',
      async ({ payment, name }) => {
        const team = { ...SHARKS, organization: { ...SHARKS.organization, name } };
        const o = await openTeamPayment(payment, '', {}, team);
        const height = () =>
          o.page.querySelector('[data-testid="team-payment"]')!.getBoundingClientRect().height;
        await settleLayout();
        const due = height();

        await o.answer({ ...payment, availability: 'unavailable' });
        await settleLayout();
        expect(o.page.textContent).toContain(`${name} isn't taking payments right now.`);
        expect(payButton(o)).toBeNull();
        expect(height()).toBe(due);

        await o.answer(payment);
        await settleLayout();
        expect(payButton(o)).not.toBeNull();
        expect(height()).toBe(due);
      },
    );

    it.each([
      { what: 'is due', payment: DUE },
      { what: 'can’t be paid', payment: { ...DUE, availability: 'unavailable' as const } },
    ])('keeps its height when a payment that $what loads', async ({ payment }) => {
      const o = await openLoadingTeamPayment();
      const height = () =>
        o.page.querySelector('[data-testid="team-payment"]')!.getBoundingClientRect().height;
      await settleLayout();
      const loading = height();
      await o.answer(payment);
      await settleLayout();
      expect(height()).toBe(loading);
    });
  });
});
