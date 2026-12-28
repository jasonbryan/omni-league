import { onTestFinished } from 'vitest';
import {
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
import { text } from '../admin/testing/admin-harness';
import { EMPTY_SEASON, openSeason } from './testing/season-harness';

const LIST = 'freeAgents:listForOrganizer';
const SEASON = {
  ...EMPTY_SEASON,
  teams: [
    {
      teamId: 'tm_sharks',
      name: 'Sand Sharks',
      captainName: 'Tasha Greene',
      rosterCount: 4,
      pendingInviteCount: 0,
      confirmed: true,
      reasons: [],
    },
  ],
  teamCount: 1,
  playerPriceCents: 6_000,
  pricesLocked: true,
};

const freeAgent = (name: string, payment: object) => ({
  freeAgentId: `fa_${name}`,
  name,
  email: 'player@example.com',
  registeredAt: Date.UTC(2027, 3, 28, 18),
  payment,
});

const DUE = freeAgent('Devon Park', { state: 'due' });
const PROCESSING = freeAgent('Lena Ortiz', { state: 'processing' });
const PAID = freeAgent('Sam Okoye', { state: 'paid' });
const PAID_OFFLINE = freeAgent('Rosa Vega', { state: 'paid', paidOffline: true });
const REFUNDED = freeAgent('Theo Grant', { state: 'paid', adjustments: ['Refunded'] });

const EVERY_STATE = [DUE, PROCESSING, PAID, PAID_OFFLINE, REFUNDED];
const SEASONS = [
  {
    season: 'a season with a team',
    view: SEASON,
    buttons: [
      'Mark paid offline for Devon Park',
      'Place on team',
      'Place on team',
      'Place on team',
    ],
  },
  {
    season: 'a season with no team yet',
    view: { ...SEASON, teams: [], teamCount: 0 },
    buttons: ['Mark paid offline for Devon Park'],
  },
];

async function openFreeAgents(
  rows: object[],
  view: object = SEASON,
  unplacedPayments: object[] = [],
) {
  const o = await openSeason(view);
  const answer = async (next: object[], unplaced = unplacedPayments, hasMore = false) => {
    o.subscription(LIST)!.emit({ rows: next, hasMore, unplacedPayments: unplaced });
    await o.flush();
    await settleLayout();
  };
  await answer(rows);
  const list = () => o.page.querySelector<HTMLElement>('#free-agents-list')!;
  return { ...o, answer, list };
}

const OWED = freeAgent('Sam Okoye', { state: 'paid', refundableCents: 6_000 });
const PART_REFUNDED = freeAgent('Nia Brooks', {
  state: 'paid',
  refundableCents: 4_000,
  adjustments: ['Partly refunded ($20.00)'],
});
const DISPUTED = freeAgent('Omar Haddad', { state: 'paid', adjustments: ['Disputed'] });
const DELETED = {
  paymentId: 'payment_1',
  amountCents: 6_000,
  paidAt: Date.UTC(2026, 11, 27, 18),
  stripePaymentId: 'pi_3QkT9vLkdIwHu7ix0aBcDeFg',
};
const CLOSED = Date.parse('2027-05-24T12:00:00Z');

describe('the season’s free agents who pay a player price, in a browser', () => {
  describe.each([
    { screen: 'phone', size: PHONE },
    { screen: 'desktop', size: DESKTOP },
  ])('on a $screen', ({ screen, size }) => {
    beforeEach(async () => {
      await setScreen(size);
      if (screen === 'phone') await useTouch();
    });

    it.each(SEASONS)('$season: passes axe and reflow', async ({ view, buttons }) => {
      const { page, list } = await openFreeAgents(EVERY_STATE, view);
      expect([...list().querySelectorAll('button')].map((button) => text(button))).toEqual(buttons);
      await expectNoAxeViolations(page);
      if (screen === 'phone') expectTouchTargets(list());
      await expectReflow();
    });

    it.each(SEASONS)('$season: a row keeps its height as it is paid', async ({ view }) => {
      const { answer, list } = await openFreeAgents(EVERY_STATE, view);
      const heights = () =>
        [...list().children].map((row) => Math.round(row.getBoundingClientRect().height));
      // The last row has no line under it.
      const [due, ...others] = heights().slice(0, -1);
      expect(others).toEqual([due, due, due]);

      await answer([DUE]);
      const [before] = heights();
      for (const { payment } of [PAID_OFFLINE, PROCESSING, PAID, REFUNDED]) {
        await answer([{ ...DUE, payment }]);
        expect(heights()).toEqual([before]);
      }
    });

    describe('once registration has closed', () => {
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ['Date'], now: CLOSED });
        return () => vi.useRealTimers();
      });

      /** Where the notice and each row are. */
      const boxes = (page: HTMLElement) =>
        [...page.querySelectorAll('app-free-agent-refund-notice, #free-agents-list > li')].map(
          (element) => {
            const { top, height } = element.getBoundingClientRect();
            return [Math.round(top), Math.round(height)];
          },
        );

      it('passes axe and reflow with the notice, each row, and a deleted account’s row', async () => {
        const { page, answer, list } = await openFreeAgents([]);
        await answer([OWED, PART_REFUNDED, PAID_OFFLINE, DUE], [DELETED]);
        expect(text(page.querySelector('app-free-agent-refund-notice [role="status"]'))).toContain(
          '2 free agents have paid',
        );
        expect(list().children).toHaveLength(5);
        await expectNoAxeViolations(page);
        if (screen === 'phone') expectTouchTargets(list());
        await expectReflow();
      });

      it('nothing moves as payments settle and Stripe reports refunds and disputes', async () => {
        const rowsWith = (...payments: { payment: object }[]) =>
          payments.map(({ payment }, index) => ({ ...[PAID, DUE][index], payment }));
        const { page, answer } = await openFreeAgents(rowsWith(PROCESSING, DUE), SEASON, [DELETED]);
        const before = boxes(page);
        expect(before).toHaveLength(4);
        for (const first of [OWED, PART_REFUNDED, DISPUTED, REFUNDED, PAID_OFFLINE]) {
          for (const second of [DUE, OWED, REFUNDED]) {
            await answer(rowsWith(first, second));
            expect(boxes(page), `${first.name}, ${second.name}`).toEqual(before);
          }
        }
      });
    });
  });

  // The two texts of the notice break into a different number of lines at these widths.
  it.each([
    { width: 420, height: 900, hasMore: false },
    { width: 1175, height: 900, hasMore: false },
    { width: 420, height: 900, hasMore: true },
    { width: 1175, height: 900, hasMore: true },
  ])(
    'no row moves when the last refund arrives, $width px wide, more waiting: $hasMore',
    async ({ width, height, hasMore }) => {
      vi.useFakeTimers({ toFake: ['Date'], now: CLOSED });
      onTestFinished(() => {
        vi.useRealTimers();
      });
      await setScreen({ width, height });
      const { page, answer } = await openFreeAgents([]);
      const top = () =>
        page.querySelector('#free-agents-list > li')!.getBoundingClientRect().top + scrollY;
      const tops: number[] = [];
      for (const rows of [
        [OWED, PART_REFUNDED],
        [REFUNDED, PART_REFUNDED],
        [REFUNDED, DISPUTED],
      ]) {
        await answer(rows, [], hasMore);
        tops.push(top());
      }
      expect(new Set(tops).size).toBe(1);
    },
  );
});
