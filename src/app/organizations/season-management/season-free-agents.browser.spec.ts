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
const REFUNDED = freeAgent('Theo Grant', { state: 'paid', adjustments: ['Refunded'] });

async function openFreeAgents(rows: object[]) {
  const o = await openSeason(SEASON);
  const answer = async (next: object[]) => {
    o.subscription(LIST)!.emit({ rows: next, hasMore: false });
    await o.flush();
    await settleLayout();
  };
  await answer(rows);
  const list = () => o.page.querySelector<HTMLElement>('#free-agents-list')!;
  return { ...o, answer, list };
}

describe('the season’s free agents who pay a player price, in a browser', () => {
  describe.each([
    { screen: 'phone', size: PHONE },
    { screen: 'desktop', size: DESKTOP },
  ])('on a $screen', ({ screen, size }) => {
    beforeEach(async () => {
      await setScreen(size);
      if (screen === 'phone') await useTouch();
    });

    it('passes axe and reflow with every payment state', async () => {
      const { page, list } = await openFreeAgents([DUE, PROCESSING, PAID, REFUNDED]);
      expect([...list().querySelectorAll('button')].map((button) => text(button))).toEqual([
        'Place on team',
        'Place on team',
      ]);
      await expectNoAxeViolations(page);
      if (screen === 'phone') expectTouchTargets(list());
      await expectReflow();
    });

    it('gives every row the same height, which it keeps as its payment settles', async () => {
      const { answer, list } = await openFreeAgents([DUE, PROCESSING, PAID, REFUNDED]);
      const heights = () =>
        [...list().children].map((row) => Math.round(row.getBoundingClientRect().height));
      // The last row has no line under it.
      const [due, processing, paid] = heights();
      expect([processing, paid]).toEqual([due, due]);

      await answer([{ ...DUE, payment: { state: 'processing' } }]);
      const [before] = heights();
      await answer([{ ...DUE, payment: { state: 'paid' } }]);
      expect(heights()).toEqual([before]);
      await answer([{ ...DUE, payment: { state: 'paid', adjustments: ['Refunded'] } }]);
      expect(heights()).toEqual([before]);
    });
  });
});
