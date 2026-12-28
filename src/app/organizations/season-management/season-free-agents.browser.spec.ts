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

async function openFreeAgents(rows: object[], view: object = SEASON) {
  const o = await openSeason(view);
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
  });
});
