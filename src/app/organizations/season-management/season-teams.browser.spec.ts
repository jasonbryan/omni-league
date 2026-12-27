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
import { setBrowserOnline } from '../admin/testing/offline-view';
import { EMPTY_SEASON, openLoadingSeason, openSeason } from './testing/season-harness';

const PLAYERS = { kind: 'players', text: 'Needs 2 more players' };

const team = (name: string, rosterCount: number, reasons: object[] = []) => ({
  teamId: `tm_${name}`,
  name,
  captainName: 'Tasha Greene',
  rosterCount,
  pendingInviteCount: 1,
  confirmed: reasons.length === 0,
  reasons,
});

const TEAMS = [
  team('Block Party', 2, [PLAYERS]),
  team('Dig Dynasty', 4, [{ kind: 'team_price_processing', text: 'Team price processing' }]),
  {
    ...team('Dune Patrol', 4),
    teamPriceAdjustment: 'Team price: Partly refunded ($20.00) · Disputed',
  },
  team('Net Results', 5, [{ kind: 'fees', text: 'Fee due for 1 player' }]),
  { ...team('Rally Cats', 4), teamPrice: 'paid_offline' },
  {
    ...team('Sand Sharks', 2, [PLAYERS, { kind: 'team_price_due', text: 'Team price due' }]),
    teamPrice: 'due',
  },
];

const SEASON = {
  ...EMPTY_SEASON,
  teams: TEAMS,
  teamCount: TEAMS.length,
  teamPriceCents: 40_000,
  pricesLocked: true,
};

async function offline() {
  const o = await openSeason(SEASON);
  setBrowserOnline(false);
  await o.flush();
  return o;
}

const STATES = [
  { state: 'every row state', open: () => openSeason(SEASON), count: '2 of 6 teams confirmed' },
  { state: 'loading', open: openLoadingSeason, count: undefined },
  { state: 'offline', open: offline, count: '2 of 6 teams confirmed' },
];

describe('the season’s teams in a browser', () => {
  afterEach(() => vi.restoreAllMocks());

  describe.each(STATES)('$state', ({ open, count }) => {
    it.each([
      ['a phone', PHONE],
      ['a desktop', DESKTOP],
    ])('passes axe on %s, with no sideways scroll at 320px', async (_name, screen) => {
      await setScreen(screen);
      const { page } = await open();
      await settleLayout();
      expect(text(page.querySelector('[data-testid="confirmed-count"]'))).toBe(count);
      await expectNoAxeViolations(page);
      await expectReflow();
    });
  });

  it('gives the buttons on the rows 44px targets on a phone', async () => {
    await setScreen(PHONE);
    await useTouch();
    const { page } = await openSeason(SEASON);
    await settleLayout();
    const teams = page.querySelector<HTMLElement>('#teams-list')!;
    expect([...teams.querySelectorAll('button')].map((button) => text(button))).toEqual([
      'Mark paid offline for Sand Sharks',
    ]);
    expectTouchTargets(teams);
  });
});
