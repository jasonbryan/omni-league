import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { ConvexError } from 'convex/values';
import type { Id } from '../../../convex/_generated/dataModel';
import { LEAGUE_RESULT_MESSAGES } from '../../../convex/lib/leagueResults';
import { api } from '../core/data/convex';
import { plantSavedCopy } from '../core/data/convex/testing/saved-copy';
import { MainFocusRecord } from '../core/replaced-focus';
import { openAdmin, text } from '../organizations/admin/testing/admin-harness';
import { setBrowserOnline } from '../organizations/admin/testing/offline-view';
import { TeamGamesPanel } from './team-games-panel';
import { TEAM_GAMES } from './testing/team-games';

const REPORT = 'leagueScoreReports:report';
const STANDINGS_QUERY = 'leagueStandings:forSeason';
const SLUGS = {
  orgSlug: 'gulf-coast-sport-social',
  leagueSlug: 'sunday-reverse-coed-4s',
  seasonSlug: 'summer-2027',
};
const STANDINGS_HREF =
  '/organizations/gulf-coast-sport-social/leagues/sunday-reverse-coed-4s/seasons/summer-2027#standings';
const TODAY = '2027-06-12';
const TOMORROW = '2027-06-13';
const REPORTED_NOTE =
  'The organizer confirms it before it counts in the standings. Report again to change it until then.';

@Component({
  imports: [TeamGamesPanel],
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
  protected readonly slugs = SLUGS;
}

@Component({ template: '' })
class Elsewhere {}

const set = (a: number, b: number) => ({ kind: 'sets', sets: [{ a, b }] });
const SHORE = { teamId: 't_shore', name: 'Shore Thing' };
const TIDE = { teamId: 't_tide', name: 'Tide Pool' };

const GAME = {
  gameId: 'g_1',
  date: TODAY,
  startTime: '18:00',
  teams: [SHORE, TIDE],
  locationName: 'Bayside Athletic Complex',
  result: null as unknown,
};

const captained = (game: { date: string }, changes: object = {}) => ({
  ...game,
  captain: {
    report: null,
    canReport: true,
    reportFrom: game.date,
    opponentConfirmed: true,
    ...changes,
  },
});

const result = (winnerTeamId: string | null, more: object = {}) => ({
  score: set(21, 17),
  winnerTeamId,
  forfeitTeamId: null,
  resultEnteredAt: 1,
  ...more,
});

const CONFIRMED = { confirmed: true, reasons: [] };
const REPORT_ROW = { score: set(21, 18), reportedAt: 5 };

const answerOf = (games: readonly unknown[], captain?: object) => ({
  sport: 'beachVolleyball',
  setsPerGame: 1,
  games,
  ...(captain && { captain }),
});

describe('TeamGamesPanel', () => {
  let o: Awaited<ReturnType<typeof openAdmin>>;

  beforeEach(() => {
    // Standings are a public query, so an answer one test saved would seed the next.
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse(`${TODAY}T18:00:00Z`));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.dispatchEvent(new Event('online'));
    localStorage.clear();
  });

  const show = async (answer: unknown) => {
    o.subscription(TEAM_GAMES)!.emit(answer);
    await o.flush();
  };
  const open = async (answer?: unknown) => {
    o = await openAdmin(
      [
        { path: 'host', component: Host },
        { path: '**', component: Elsewhere },
      ],
      '/host',
    );
    await o.flush();
    if (answer !== undefined) await show(answer);
  };

  const panel = () => o.page.querySelector<HTMLElement>('section#games')!;
  const rows = () => [...panel().querySelectorAll<HTMLElement>('[data-slot="game"]')];
  const wait = () => text(panel().querySelector('[data-slot="report-wait"]')) ?? null;
  const results = () => rows().map((row) => text(row.querySelector('[data-slot="game-result"]')));
  const alert = () => panel().querySelector<HTMLElement>('[data-slot="alert"]');
  const button = (label: string) =>
    [...panel().querySelectorAll<HTMLButtonElement>('button')].find((each) => text(each) === label);
  const press = async (label: string) => {
    button(label)!.click();
    await o.flush();
  };
  const box = (name: string) => panel().querySelector<HTMLInputElement>(`#report-g_1-${name}`)!;
  const type = (name: string, value: string) => {
    box(name).value = value;
    box(name).dispatchEvent(new Event('input'));
  };
  const calls = () => o.convex.calls.map(({ name, args }) => [name, args]);

  describe('states', () => {
    it('asks for the team’s games, and shows a skeleton until they answer', async () => {
      await open();
      expect(o.subscription(TEAM_GAMES)!.args).toEqual({ teamId: 't_shore' });
      expect(text(panel().querySelector('[role="status"]'))).toBe('Loading the games.');
      expect(panel().querySelector('[data-slot="games-skeleton"]')).not.toBeNull();
    });

    it('says who publishes the schedule when there is no game', async () => {
      await open(answerOf([], CONFIRMED));
      expect(text(panel())).toContain('No games yet. Your organizer publishes the schedule.');
    });

    it('offers Try again when the games do not load', async () => {
      await open();
      o.subscription(TEAM_GAMES)!.fail(new Error('connect ECONNREFUSED'));
      await o.flush();
      expect(text(alert())).toContain("Couldn't load your games.");
      expect(alert()!.querySelector('a')!.getAttribute('href')).toBe('/app/teams/t_shore');
    });

    it('says the games need a connection when there is no answer, and keeps an answer it has', async () => {
      await open();
      setBrowserOnline(false);
      o.convex.setConnected(false);
      await o.flush();
      expect(text(panel())).toContain("The games show when you're connected.");
      await show(answerOf([GAME]));
      expect(rows()).toHaveLength(1);
    });
  });

  describe('for everyone who reads it', () => {
    it('lists the games in the order they answer, with the results in words and nothing to report', async () => {
      await open(
        answerOf([
          GAME,
          { ...GAME, gameId: 'g_2', result: result('t_shore') },
          {
            ...GAME,
            gameId: 'g_3',
            result: result(null, { score: { kind: 'goals', a: 1, b: 1 } }),
          },
          { ...GAME, gameId: 'g_4', result: result('t_shore', { forfeitTeamId: 't_tide' }) },
        ]),
      );
      expect(text(rows()[0])).toBe(
        'Sat, Jun 12, 2027 · 6:00 PM · Bayside Athletic Complex Shore Thing v Tide Pool',
      );
      expect(results()).toEqual([
        undefined,
        '21–17. Shore Thing won.',
        '1–1. The game ended in a tie.',
        'Tide Pool forfeited. Shore Thing won.',
      ]);
      expect(panel().querySelector('form')).toBeNull();
    });

    it('offers the stat lines of a game with a played result only', async () => {
      const played = { ...GAME, gameId: 'g_2', result: result('t_shore') };
      const forfeited = result('t_shore', { forfeitTeamId: 't_tide' });
      await open(answerOf([GAME, played, { ...GAME, gameId: 'g_3', result: forfeited }]));
      expect(rows().map((row) => text(row.querySelector('app-game-stat-lines button')))).toEqual([
        undefined,
        'Stat lines of Shore Thing v Tide Pool, Jun 12, 2027',
        undefined,
      ]);
      rows()[1].querySelector<HTMLButtonElement>('app-game-stat-lines button')!.click();
      await o.flush();
      expect(o.subscription('statLines:forGame')!.args).toEqual({ gameId: 'g_2' });
      o.subscription('statLines:forGame')!.fail(new Error('boom'));
      await o.flush();
      expect(alert()!.querySelector('a')!.getAttribute('href')).toBe('/app/teams/t_shore');
    });
  });

  describe('for the captain', () => {
    it('reports a score, and says the organizer confirms it', async () => {
      await open(answerOf([captained(GAME)], CONFIRMED));
      expect(panel().querySelector('form')!.getAttribute('aria-label')).toBe(
        'Report the score of Shore Thing v Tide Pool, Jun 12, 2027',
      );
      type('a1', '21');
      type('b1', '18');
      await press('Report score');
      expect(calls()).toEqual([[REPORT, { gameId: 'g_1', score: set(21, 18) }]]);
      o.convex.calls[0].resolve({ reportedAt: 5 });
      await show(answerOf([captained(GAME, { report: REPORT_ROW })], CONFIRMED));
      expect(text(alert())).toBe(
        'Score reported The organizer confirms it before it counts in the standings.',
      );
      expect(text(rows()[0])).toContain('Your report: Shore Thing 21–18 Tide Pool.');
      expect(text(rows()[0])).toContain(REPORTED_NOTE);
    });

    it('sends a changed score', async () => {
      await open(answerOf([captained(GAME, { report: REPORT_ROW })], CONFIRMED));
      await press('Change score');
      expect([box('a1').value, box('b1').value]).toEqual(['21', '18']);
      type('b1', '16');
      await press('Report score');
      expect(calls()).toEqual([[REPORT, { gameId: 'g_1', score: set(21, 16) }]]);
    });

    it('shows the result in place of the report', async () => {
      const played = captained({ ...GAME, result: result('t_shore') } as typeof GAME, {
        report: REPORT_ROW,
        canReport: false,
      });
      await open(answerOf([played], CONFIRMED));
      expect(results()).toEqual(['21–17. Shore Thing won.']);
      expect(text(rows()[0])).not.toContain('Reported');
      expect(button('Change score')).toBeUndefined();
    });

    it('says from which date a later game takes a report, whoever is not confirmed', async () => {
      const later = captained(
        { ...GAME, date: TOMORROW },
        {
          canReport: false,
          opponentConfirmed: false,
        },
      );
      await open(answerOf([later], CONFIRMED));
      expect(wait()).toBe('You can report this score from Jun 13, 2027.');
      expect(panel().querySelector('form')).toBeNull();
    });

    it('takes a report only once the date has come everywhere', async () => {
      vi.setSystemTime(Date.parse(`${TODAY}T11:59:00Z`));
      await open(answerOf([captained(GAME)], CONFIRMED));
      expect(wait()).toBe('You can report this score from Jun 12, 2027.');
    });

    it('says why the captain’s own team is not confirmed', async () => {
      const reasons = [{ kind: 'players_due', text: 'Fee due for 1 player' }];
      await open(answerOf([captained(GAME, { canReport: false })], { confirmed: false, reasons }));
      expect(wait()).toBe('Scores can be reported once Shore Thing is confirmed.');
      expect(text(rows()[0])).toContain('Fee due for 1 player');
      expect(panel().querySelector('form')).toBeNull();
    });

    it('names an opponent that is not confirmed, and keeps the report it has', async () => {
      const waiting = { report: REPORT_ROW, canReport: false, opponentConfirmed: false };
      await open(answerOf([captained(GAME, waiting)], CONFIRMED));
      expect(wait()).toBe('Scores can be reported once Tide Pool is confirmed.');
      expect(text(rows()[0])).toContain('Your report: Shore Thing 21–18 Tide Pool.');
      expect(button('Change score')).toBeUndefined();
    });

    it('keeps the typed score offline and after a refusal, and says why', async () => {
      await open(answerOf([captained(GAME)], CONFIRMED));
      type('a1', '21');
      type('b1', '18');
      setBrowserOnline(false);
      await press('Report score');
      expect(calls()).toEqual([]);
      expect(text(alert())).toContain('Your scores are still here.');
      expect(document.activeElement).toBe(alert());

      setBrowserOnline(true);
      await press('Report score');
      const message = LEAGUE_RESULT_MESSAGES.reportsWaitFor('Tide Pool');
      o.convex.calls[0].reject(new ConvexError({ code: 'opponentNotConfirmed', message }));
      await o.flush();
      expect(text(alert())).toBe(`The score could not be reported. ${message}`);
      expect(box('a1').value).toBe('21');
    });

    describe('when the game stops taking a report under the form', () => {
      const WAITING = captained(GAME, { canReport: false, opponentConfirmed: false });
      const message = LEAGUE_RESULT_MESSAGES.reportsWaitFor('Tide Pool');
      const refuse = async () => {
        o.convex.calls[0].reject(new ConvexError({ code: 'opponentNotConfirmed', message }));
        await o.flush();
      };

      beforeEach(async () => {
        await open(answerOf([captained(GAME)], CONFIRMED));
        o.page.id = 'main';
        TestBed.inject(MainFocusRecord).listen();
        type('a1', '21');
        type('b1', '18');
        button('Report score')!.focus();
        await press('Report score');
      });

      const expectTypedScoreBack = async () => {
        await show(answerOf([captained(GAME)], CONFIRMED));
        expect([box('a1').value, box('b1').value]).toEqual(['21', '18']);
        expect(alert()).toBeNull();
      };

      it('keeps the typed score for when it takes one again, and moves focus from the refusal to the panel', async () => {
        await refuse();
        expect(document.activeElement).toBe(alert());
        await show(answerOf([WAITING], CONFIRMED));
        expect(panel().querySelector('form')).toBeNull();
        expect(wait()).toBe(message);
        expect(text(rows()[0])).not.toContain('Your report');
        expect(document.activeElement).toBe(panel());
        await expectTypedScoreBack();
      });

      it('shows no old refusal when the refusal comes after the answer', async () => {
        await show(answerOf([WAITING], CONFIRMED));
        expect(document.activeElement).toBe(panel());
        await refuse();
        expect(alert()).toBeNull();
        await expectTypedScoreBack();
      });

      it('leaves focus where the captain has moved it', async () => {
        await refuse();
        const elsewhere = document.createElement('button');
        o.page.append(elsewhere);
        elsewhere.focus();
        await show(answerOf([WAITING], CONFIRMED));
        expect(document.activeElement).toBe(elsewhere);
      });

      it('moves focus to the panel when a result takes the place of the form', async () => {
        await refuse();
        await show(
          answerOf(
            [
              captained({ ...GAME, result: result('t_shore') } as typeof GAME, {
                canReport: false,
              }),
            ],
            CONFIRMED,
          ),
        );
        expect(results()).toEqual(['21–17. Shore Thing won.']);
        expect(document.activeElement).toBe(panel());
      });
    });

    it('shows a tie the sport refuses under the score', async () => {
      await open(answerOf([captained(GAME)], CONFIRMED));
      type('a1', '21');
      type('b1', '21');
      await press('Report score');
      expect(calls()).toEqual([]);
      expect(panel().querySelector('[data-slot="field-error"]')).not.toBeNull();
      expect(box('a1').getAttribute('aria-invalid')).toBe('true');
    });
  });

  describe('the season place', () => {
    const STANDINGS = {
      columns: [],
      rows: [
        { place: 1, name: 'Shore Thing', cells: [] },
        { place: 2, name: 'Driftline', cells: [] },
        { place: 2, name: 'Tide Pool', cells: [] },
        { place: 4, name: 'Sandstorm', cells: [] },
      ],
      hasResult: true,
      note: '',
    };
    const place = () => panel().querySelector<HTMLElement>('[data-slot="season-place"]');
    const link = () => place()?.querySelector('a');
    const answerStandings = async (standings: unknown) => {
      o.subscription(STANDINGS_QUERY)!.emit(standings);
      await o.flush();
    };

    it('asks for the standings of the team’s season', async () => {
      await open();
      expect(o.subscription(STANDINGS_QUERY)!.args).toEqual(SLUGS);
    });

    it.each([
      ['the captain', answerOf([captained(GAME)], CONFIRMED)],
      ['a teammate who is not captain', answerOf([GAME])],
    ])('reads 1st of 4 for %s, with a link to the public standings', async (_who, games) => {
      await open(games);
      await answerStandings(STANDINGS);
      expect(text(place()!.querySelector('span'))).toBe('1st of 4');
      expect(link()!.getAttribute('href')).toBe(STANDINGS_HREF);
      expect(text(link())).toBe('See standings');
    });

    it('opens the public page at #standings when its link is pressed', async () => {
      await open(answerOf([GAME]));
      await answerStandings(STANDINGS);
      link()!.click();
      await o.flush();
      expect(TestBed.inject(Router).url).toBe(STANDINGS_HREF);
    });

    it.each(['Driftline', 'Tide Pool'])('reads Tied for 2nd of 4 on %s’s page', async (name) => {
      await open(answerOf([GAME]));
      (o.harness.routeDebugElement!.componentInstance as Host).teamName.set(name);
      await answerStandings(STANDINGS);
      expect(text(place()!.querySelector('span'))).toBe('Tied for 2nd of 4');
    });

    it('shows no place from a saved copy of the standings until they answer', async () => {
      const older = { ...STANDINGS, rows: [...STANDINGS.rows].reverse() };
      plantSavedCopy(api.leagueStandings.forSeason, SLUGS, older, Date.now() - 60_000);
      await open(answerOf([GAME]));
      expect(place()).toBeNull();
      expect(rows()).toHaveLength(1);
      await answerStandings(STANDINGS);
      expect(text(place()!.querySelector('span'))).toBe('1st of 4');
    });

    it('shows no place while the season has no result', async () => {
      await open(answerOf([GAME]));
      await answerStandings({ ...STANDINGS, hasResult: false });
      expect(place()).toBeNull();
    });

    it('shows the place from the table for a team with no result of its own', async () => {
      await open(answerOf([GAME]));
      await answerStandings(STANDINGS);
      expect(panel().querySelector('[data-slot="game-result"]')).toBeNull();
      expect(text(place()!.querySelector('span'))).toBe('1st of 4');
    });

    it.each([
      ['while they load', null],
      [
        'when they fail',
        () => {
          o.subscription(STANDINGS_QUERY)!.fail(new Error('Server Error'));
        },
      ],
      [
        'when there are none',
        () => {
          o.subscription(STANDINGS_QUERY)!.emit(null);
        },
      ],
      [
        'when no row is the team’s',
        () => {
          o.subscription(STANDINGS_QUERY)!.emit({ ...STANDINGS, rows: STANDINGS.rows.slice(1) });
        },
      ],
    ])('shows no place and no error %s, and keeps the games', async (_label, answer) => {
      await open(answerOf([GAME]));
      answer?.();
      await o.flush();
      expect(place()).toBeNull();
      expect(alert()).toBeNull();
      expect(rows()).toHaveLength(1);
    });
  });

  describe('sets per game', () => {
    const open3 = () => open({ ...answerOf([captained(GAME)], CONFIRMED), setsPerGame: 3 });
    const legends = () => [...panel().querySelectorAll('legend')].map(text);
    const error = (set: number) =>
      text(panel().querySelector(`#report-g_1-set${set}-error`)) ?? null;

    it('shows three sets in a season of three, the third only if each team won one', async () => {
      await open3();
      expect(legends()).toEqual(['Set 1', 'Set 2', 'Set 3']);
      expect(text(panel().querySelector('#report-g_1-set3-note'))).toBe(
        'Only if each team won a set.',
      );
    });

    it('refuses one set there under Set 2, and sends nothing', async () => {
      await open3();
      type('a1', '21');
      type('b1', '18');
      await press('Report score');
      expect(error(2)).toBe('Enter the score of set 2.');
      expect(calls()).toEqual([]);
    });

    it('shows a refusal about a set the form lacks under Set 1, at the first box', async () => {
      await open(answerOf([captained(GAME)], CONFIRMED));
      type('a1', '21');
      type('b1', '18');
      await press('Report score');
      o.convex.calls.at(-1)!.reject(
        new ConvexError({
          code: 'invalidScore',
          field: 'set2',
          message: 'Enter the score of set 2.',
        }),
      );
      await o.flush();
      expect(legends()).toEqual(['Set 1']);
      expect(error(1)).toBe('Enter the score of set 2.');
      expect(document.activeElement).toBe(box('a1'));
    });
  });
});
