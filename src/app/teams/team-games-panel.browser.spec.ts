import { Component, signal } from '@angular/core';
import type { Id } from '../../../convex/_generated/dataModel';
import { expectReflow, isUncovered } from '../core/testing/browser/accessible';
import { setScreen, settleLayout, useTouch } from '../core/testing/browser/screen';
import { openAdmin } from '../organizations/admin/testing/admin-harness';
import { TeamGamesPanel } from './team-games-panel';
import { TEAM_GAMES } from './testing/team-games';

@Component({
  imports: [TeamGamesPanel],
  host: { class: 'block p-4' },
  template: `<app-team-games-panel
    [teamId]="teamId"
    path="/app/teams/t_shore"
    [teamName]="teamName()"
    [seasonSlugs]="slugs"
  />`,
})
class Host {
  protected readonly teamId = 't_shore' as Id<'teams'>;
  readonly teamName = signal('Shore Thing');
  protected readonly slugs = {
    orgSlug: 'gulf-coast-sport-social',
    leagueSlug: 'sunday-reverse-coed-4s',
    seasonSlug: 'summer-2027',
  };
}

/** A table of `teams` rows with Shore Thing in `place`, shared with the next row when `shared`. */
function standingsWith(teams: number, place: number, shared: boolean) {
  const rows = Array.from({ length: teams }, (_, index) => {
    const own = index + 1;
    return {
      place: shared && own === place + 1 ? place : own,
      name: own === place ? 'Shore Thing' : `Team ${own}`,
      cells: [],
    };
  });
  return { columns: [], rows, hasResult: true, note: '' };
}

const PLACES = [
  { words: '1st of 4', standings: standingsWith(4, 1, false) },
  { words: 'Tied for 2nd of 4', standings: standingsWith(4, 2, true) },
  { words: 'Tied for 10th of 12', standings: standingsWith(12, 10, true) },
];

describe('TeamGamesPanel in a browser', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  describe.each([320, 360])('on a %ipx phone', (width) => {
    it.each(PLACES)('keeps the header’s height when $words arrives', async (each) => {
      await setScreen({ width, height: 640 });
      await useTouch();
      const o = await openAdmin([{ path: 'host', component: Host }], '/host');
      await o.flush();
      o.subscription(TEAM_GAMES)!.emit({ sport: 'beachVolleyball', setsPerGame: 1, games: [] });
      await o.flush();
      await settleLayout();
      const header = o.page.querySelector<HTMLElement>('#games-heading')!.parentElement!;
      const before = header.getBoundingClientRect().height;

      o.subscription('leagueStandings:forSeason')!.emit(each.standings);
      await o.flush();
      await settleLayout();

      const place = header.querySelector<HTMLElement>('[data-slot="season-place"]')!;
      expect(place.querySelector('span')!.textContent.trim()).toBe(each.words);
      expect(header.getBoundingClientRect().height).toBe(before);
      const link = place.querySelector('a')!;
      expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expect(isUncovered(link)).toBe(true);
    });
  });

  it('does not scroll sideways at 320px', async () => {
    const o = await openAdmin([{ path: 'host', component: Host }], '/host');
    await o.flush();
    o.subscription(TEAM_GAMES)!.emit({ sport: 'beachVolleyball', setsPerGame: 1, games: [] });
    o.subscription('leagueStandings:forSeason')!.emit(standingsWith(12, 10, true));
    await o.flush();
    await expectReflow();
  });
});
