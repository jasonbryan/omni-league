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

const ROWS = (['due', 'processing', 'paid'] as const).map((teamPrice) => ({
  teamId: `tm_${teamPrice}` as Id<'teams'>,
  name: `Sand Crabs ${teamPrice}`,
  captainName: 'Casey Player',
  rosterCount: 1,
  pendingInviteCount: 0,
  teamPrice,
}));

const TOURNAMENT: TeamsTournament = {
  status: 'published',
  maximumTeams: 16,
  minimumRosterSize: 2,
  teamCount: ROWS.length,
  teamPriceCents: 8_000,
};

function draw(view: TeamsView) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(TournamentTeams);
  fixture.componentRef.setInput('tournament', TOURNAMENT);
  fixture.componentRef.setInput('retryHref', '/');
  const show = (next: TeamsView) => {
    fixture.componentRef.setInput('view', next);
    fixture.detectChanges();
  };
  show(view);
  return { page: fixture.nativeElement as HTMLElement, show };
}

const READY: TeamsView = { status: 'ready', teams: { rows: ROWS, teamCount: ROWS.length } };

const SCREENS = [
  { on: 'a phone', screen: PHONE },
  { on: 'a desktop', screen: DESKTOP },
];

describe('the teams of a tournament with a team price in a browser', () => {
  it.each(SCREENS)('passes axe with every team price state on $on', async ({ screen }) => {
    await setScreen(screen);
    await useTouch();
    const { page } = draw(READY);
    await settleLayout();
    const lines = [...page.querySelectorAll('[data-slot="team-price"]')].map((line) => text(line));
    expect(lines).toEqual(['Team price due', 'Team price processing', 'Team price paid']);
    await expectNoAxeViolations(page);
    expectTouchTargets(page);
    await expectReflow();
  });

  it.each(SCREENS)('keeps its height when the teams arrive on $on', async ({ screen }) => {
    await setScreen(screen);
    const { page, show } = draw({ status: 'loading' });
    await settleLayout();
    const list = () => page.querySelector('section')!.lastElementChild!.getBoundingClientRect();
    const { top, height } = list();
    show(READY);
    await settleLayout();
    expect([list().top, list().height]).toEqual([top, height]);
  });
});
