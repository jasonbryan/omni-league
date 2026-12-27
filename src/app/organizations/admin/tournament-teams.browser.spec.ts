import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Id } from '../../../../convex/_generated/dataModel';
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
import { text } from './testing/admin-harness';
import { TournamentTeams, type TeamsTournament, type TeamsView } from './tournament-teams';

type Row = Extract<TeamsView, { status: 'ready' }>['teams']['rows'][number];

const NEEDS_ONE = { kind: 'players', text: 'Needs 1 more player' } as const;
const FEES = { kind: 'fees', text: 'Fee due for 1 player' } as const;

const row = (name: string, more: Partial<Row> = {}): Row => ({
  teamId: `tm_${name}` as Id<'teams'>,
  name,
  captainName: 'Casey Player',
  rosterCount: 2,
  pendingInviteCount: 0,
  confirmed: (more.reasons ?? []).length === 0,
  reasons: [],
  ...more,
});

/** Without a pending invite or a refund, which each add a line that nothing announces beforehand. */
const PRICED_ROWS = [
  row('Sand Crabs', {
    teamPrice: 'due',
    rosterCount: 1,
    reasons: [NEEDS_ONE, { kind: 'team_price_due', text: 'Team price due' }],
  }),
  row('Dig Dynasty', {
    teamPrice: 'processing',
    reasons: [{ kind: 'team_price_processing', text: 'Team price processing' }],
  }),
  row('Net Results', { teamPrice: 'paid' }),
  row('Sunrise Setters', { teamPrice: 'paid', reasons: [FEES] }),
];
const FREE_ROWS = [row('Sand Crabs'), row('Dig Dynasty', { rosterCount: 1, reasons: [NEEDS_ONE] })];
const PLAYER_PRICED_ROWS = [row('Sand Crabs'), row('Dig Dynasty', { reasons: [FEES] })];
const EVERY_ROW = [
  ...PRICED_ROWS,
  row('Beach Bombers', {
    teamPrice: 'paid',
    teamPriceAdjustment: 'Team price: Partly refunded ($20.00) · Disputed',
    pendingInviteCount: 2,
  }),
];

const TOURNAMENT: TeamsTournament = {
  status: 'published',
  maximumTeams: 16,
  minimumRosterSize: 2,
  teamCount: EVERY_ROW.length,
  teamPriceCents: 8_000,
  playerPriceCents: 4_000,
};

function draw(view: TeamsView, tournament: TeamsTournament = TOURNAMENT) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(TournamentTeams);
  fixture.componentRef.setInput('tournament', tournament);
  fixture.componentRef.setInput('retryHref', '/');
  const show = (next: TeamsView) => {
    fixture.componentRef.setInput('view', next);
    fixture.detectChanges();
  };
  show(view);
  return { page: fixture.nativeElement as HTMLElement, show };
}

const ready = (rows: Row[]): TeamsView => ({
  status: 'ready',
  teams: { rows, teamCount: rows.length },
});

const SCREENS = [
  { on: 'a phone', screen: PHONE },
  { on: 'a desktop', screen: DESKTOP },
];

describe('the teams of a tournament in a browser', () => {
  it.each(SCREENS)('passes axe with a team in every state on $on', async ({ screen }) => {
    await setScreen(screen);
    await useTouch();
    const { page } = draw(ready(EVERY_ROW));
    await settleLayout();
    expect(text(page.querySelector('[data-testid="confirmed-count"]'))).toBe(
      '2 of 5 teams confirmed',
    );
    await expectNoAxeViolations(page);
    expectTouchTargets(page);
    await expectReflow();
  });

  it.each(SCREENS)('passes axe while the teams load on $on', async ({ screen }) => {
    await setScreen(screen);
    const { page } = draw({ status: 'loading' });
    await settleLayout();
    await expectNoAxeViolations(page);
  });

  const { teamPriceCents, playerPriceCents, ...FREE } = TOURNAMENT;
  describe.each([
    { prices: 'both prices', tournament: TOURNAMENT, rows: PRICED_ROWS },
    {
      prices: 'a team price',
      tournament: { ...FREE, teamPriceCents },
      rows: PRICED_ROWS.slice(0, 3),
    },
    {
      prices: 'a player price',
      tournament: { ...FREE, playerPriceCents },
      rows: PLAYER_PRICED_ROWS,
    },
    { prices: 'no price', tournament: FREE, rows: FREE_ROWS },
  ])('with $prices', ({ tournament, rows }) => {
    it.each(SCREENS)('keeps its height when the teams arrive on $on', async ({ screen }) => {
      await setScreen(screen);
      const { page, show } = draw({ status: 'loading' }, { ...tournament, teamCount: rows.length });
      await settleLayout();
      const heights = () =>
        [...page.querySelector('section')!.children]
          .filter((child) => !child.matches('.sr-only'))
          .map((child) => child.getBoundingClientRect())
          .map(({ top, height }) => [top, height]);
      const before = heights();
      expect(before).toHaveLength(3);
      show(ready(rows));
      await settleLayout();
      expect(heights()).toEqual(before);
    });
  });
});
