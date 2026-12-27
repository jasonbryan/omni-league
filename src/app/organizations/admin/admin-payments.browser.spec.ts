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
  { state: 'simulated, active', open: () => openPayments(ACTIVE, { simulated: true }), stops: 1 },
  { state: 'offline', open: offline, stops: 1 },
  { state: 'start failure', open: startFailed, stops: 2 },
  { state: 'status error', open: statusFailed, stops: 1 },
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
});
