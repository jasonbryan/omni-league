import { ConvexError } from 'convex/values';
import { ConvexOfflineError } from '../../core/data/convex';
import { text } from '../admin/testing/admin-harness';
import { setBrowserOnline } from '../admin/testing/offline-view';
import { COED } from '../league/testing/league-harness';
import { EMPTY_SEASON, LIST_GAMES, openSeason } from './testing/season-harness';
import { expectQuestion, goAhead } from '../admin/testing/question';
import { gameName } from './season-schedule-text';

const CONFIRM = 'leagueGames:confirmResult';
const ENTER = 'leagueGames:enterResult';
const FORFEIT = 'leagueGames:enterForfeit';
const CLEAR = 'leagueGames:clearResult';

const GAME_DAY = '2027-06-12';
const NOT_CONFIRMED = 'Waiting on Tide Pool: not confirmed';

const side = (teamId: string, name: string, confirmed = true) => ({ teamId, name, confirmed });
const DRIFTLINE = side('t_driftline', 'Driftline');
const TIDE_POOL = side('t_tide', 'Tide Pool');
const UNCONFIRMED = { ...TIDE_POOL, confirmed: false };

const set = (a: number, b: number) => ({ kind: 'sets', sets: [{ a, b }] });

const GAME = {
  gameId: 'g_1',
  date: GAME_DAY,
  startTime: '18:00',
  teamA: DRIFTLINE,
  teamB: TIDE_POOL,
  locationId: 'loc_bayside',
  locationName: 'Bayside Athletic Complex',
  status: 'published',
  result: null as unknown,
  reports: [] as unknown[],
};

const RESULT = {
  score: set(21, 17),
  winnerTeamId: 't_driftline',
  forfeitTeamId: null,
  resultEnteredAt: 100,
};
const FORFEITED = {
  score: set(21, 0),
  winnerTeamId: 't_driftline',
  forfeitTeamId: 't_tide',
  resultEnteredAt: 100,
};
const REPORT_A = { teamId: 't_driftline', score: set(21, 17), reportedAt: 11 };
const REPORT_B = { teamId: 't_tide', score: set(19, 21), reportedAt: 12 };

const saved = (
  winnerName: string | null,
  resultEnteredAt: number | null,
  previous: unknown = null,
) => ({
  winnerName,
  resultEnteredAt,
  previous,
});

describe('SeasonGameScore', () => {
  let o: Awaited<ReturnType<typeof openSeason>>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse(`${GAME_DAY}T18:00:00Z`));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const open = async (changes: object = {}, season: object = {}) => {
    o = await openSeason(
      { ...EMPTY_SEASON, teams: [], teamCount: 0, ...season },
      { games: [{ ...GAME, ...changes }], league: { ...COED, sport: 'beachVolleyball' } },
    );
  };
  const show = async (changes: object = {}) => {
    o.subscription(LIST_GAMES)!.emit([{ ...GAME, ...changes }]);
    await o.flush();
  };

  const row = () => o.page.querySelector<HTMLElement>('[data-slot="game"]')!;
  const score = () => o.page.querySelector<HTMLElement>('app-season-game-score')!;
  const played = () => text(row().querySelector('[data-slot="game-result"]')) ?? null;
  const reports = () => [...row().querySelectorAll('[data-slot="report"] > span')].map(text);
  const alert = () => row().querySelector<HTMLElement>('[data-slot="alert"]');
  const button = (label: string) =>
    [...row().querySelectorAll<HTMLButtonElement>('button')].find((each) =>
      text(each)!.startsWith(label),
    );
  const press = async (label: string) => {
    const pressed = button(label)!;
    pressed.focus();
    pressed.click();
    await o.flush();
  };
  const box = (id: string) => row().querySelector<HTMLInputElement>(`#result-g_1-${id}`)!;
  const type = (id: string, value: string) => {
    box(id).value = value;
    box(id).dispatchEvent(new Event('input'));
  };
  const calls = () => o.convex.calls.map(({ name, args }) => [name, args]);
  const answer = async (result: unknown, changes: object) => {
    o.convex.calls.at(-1)!.resolve(result);
    await show(changes);
  };
  const refuse = async (code: string, message: string) => {
    o.convex.calls.at(-1)!.reject(new ConvexError({ code, message }));
    await o.flush();
  };

  describe('what a row offers', () => {
    it('offers nothing about the score of a draft', async () => {
      await open({ status: 'draft' });
      expect(score()).toBeNull();
    });

    it('says only from which date the score can be entered, even with a team not confirmed', async () => {
      await open({ date: '2027-06-13', teamB: UNCONFIRMED });
      expect(text(score())).toBe('The score can be entered from Jun 13, 2027.');
    });

    it('counts the date as come only once it has everywhere', async () => {
      vi.setSystemTime(Date.parse(`${GAME_DAY}T11:59:00Z`));
      await open();
      expect(button('Enter result')).toBeUndefined();
    });

    it.each([
      [UNCONFIRMED, DRIFTLINE, NOT_CONFIRMED],
      [
        UNCONFIRMED,
        { ...DRIFTLINE, confirmed: false },
        'Waiting on Driftline and Tide Pool: not confirmed',
      ],
    ])('names the teams a game waits on', async (teamB, teamA, expected) => {
      await open({ teamA, teamB, reports: [REPORT_A] });
      expect(text(row().querySelector('[data-slot="score-blocked"]'))).toBe(expected);
      expect(reports()).toEqual(['Driftline reported Driftline 21–17 Tide Pool.']);
      expect(button('Confirm')).toBeUndefined();
      expect(button('Enter result')).toBeUndefined();
      expect(button('Correct score')).toBeUndefined();
    });

    it('keeps the result and Clear while a team is not confirmed', async () => {
      await open({ teamB: UNCONFIRMED, result: RESULT });
      expect(played()).toBe('Driftline 21–17 Tide Pool. Driftline won.');
      expect(text(score())).toContain(NOT_CONFIRMED);
      expect(button('Correct score')).toBeUndefined();
      expect(button('Clear')).toBeDefined();
    });

    it('shows a forfeit and a result in words', async () => {
      await open({ result: FORFEITED });
      expect(played()).toBe('Driftline 21–0 Tide Pool. Tide Pool forfeited. Driftline won.');
    });
  });

  describe('confirming a report', () => {
    it('a failure that answers while the game is being edited shows on the page, which cannot take focus', async () => {
      await open({ reports: [REPORT_A] });
      await press('Confirm');
      await press('Edit');
      const panel = document.querySelector<HTMLElement>('#game-form')!;
      expect(panel.contains(document.activeElement)).toBe(true);
      o.convex.calls[0].reject(new Error('Server Error'));
      await o.flush();
      expect(alert()).not.toBeNull();
      expect(alert()!.closest('[inert]')).not.toBeNull();
    });

    it('confirms the report on screen, says who won, and undoes it to no result', async () => {
      await open({ reports: [REPORT_A] });
      expect(text(score())).toContain('Reported');
      await press('Confirm');
      expect(calls()).toEqual([[CONFIRM, { gameId: 'g_1', teamId: 't_driftline', expected: 11 }]]);
      await answer(saved('Driftline', 200), {
        reports: [REPORT_A],
        result: { ...RESULT, resultEnteredAt: 200 },
      });
      expect(text(alert())).toBe('Report confirmed Driftline won. Undo');
      expect(document.activeElement).toBe(alert());
      expect(reports()).toEqual([]);

      await press('Undo');
      expect(calls()[1]).toEqual([CLEAR, { gameId: 'g_1', expected: 200 }]);
      await answer(saved(null, null, { score: set(21, 17) }), { reports: [REPORT_A] });
      expect(text(alert())).toBe('Result undone The game is waiting for a result again.');
    });

    it('shows both reports when they differ, and confirms the one chosen', async () => {
      await open({ reports: [REPORT_A, REPORT_B] });
      expect(text(score())).toContain('The two teams reported different scores.');
      expect(reports()).toEqual([
        'Driftline reported Driftline 21–17 Tide Pool.',
        'Tide Pool reported Driftline 19–21 Tide Pool.',
      ]);
      const [, second] = [...row().querySelectorAll<HTMLElement>('[data-slot="report"] button')];
      second.click();
      await o.flush();
      expect(calls()).toEqual([[CONFIRM, { gameId: 'g_1', teamId: 't_tide', expected: 12 }]]);
      expect(text(row().querySelectorAll('[data-slot="report"] button')[0])).toContain(
        'Confirm the',
      );
      expect(text(second)).toBe('Confirming…');
    });

    it('shows reports that agree once', async () => {
      await open({ reports: [REPORT_A, { ...REPORT_B, score: set(21, 17) }] });
      expect(reports()).toEqual(['Both teams reported Driftline 21–17 Tide Pool.']);
      expect(text(score())).not.toContain('different');
    });

    it('changes nothing offline, and says so', async () => {
      await open({ reports: [REPORT_A] });
      setBrowserOnline(false);
      await press('Confirm');
      expect(calls()).toEqual([]);
      expect(text(alert())).toContain(
        'The game is still reported. Try again when you’re connected.',
      );
      expect(document.activeElement).toBe(alert());
    });

    it('gives the server’s words for a refusal', async () => {
      await open({ reports: [REPORT_A] });
      await press('Confirm');
      await refuse('reportChanged', 'The report changed.');
      expect(text(alert())).toBe('The report could not be confirmed. The report changed.');
    });
  });

  describe('entering and correcting a result', () => {
    it('enters a first result, and undoes it to no result', async () => {
      await open();
      await press('Enter result');
      expect(document.activeElement).toBe(box('a1'));
      type('a1', '21');
      type('b1', '17');
      await press('Save result');
      expect(calls()).toEqual([[ENTER, { gameId: 'g_1', score: set(21, 17) }]]);
      await answer(saved('Driftline', 200), { result: { ...RESULT, resultEnteredAt: 200 } });
      expect(text(alert())).toBe('Result saved Driftline won. Undo');
      await press('Undo');
      expect(calls()[1]).toEqual([CLEAR, { gameId: 'g_1', expected: 200 }]);
    });

    it('asks for a score before it sends one', async () => {
      await open();
      await press('Enter result');
      await press('Save result');
      expect(calls()).toEqual([]);
      expect(document.activeElement).toBe(box('a1'));
      expect(box('a1').getAttribute('aria-invalid')).toBe('true');
    });

    it('enters a forfeit', async () => {
      await open();
      await press('Enter result');
      row().querySelector<HTMLElement>('#result-g_1-forfeit')!.click();
      await o.flush();
      await press('Save result');
      expect(calls()).toEqual([]);
      expect(text(row())).toContain('Choose the team that forfeits.');
      row().querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click();
      await press('Save result');
      expect(calls()).toEqual([[FORFEIT, { gameId: 'g_1', forfeitTeamId: 't_tide' }]]);
    });

    it('starts a correction from a lone report', async () => {
      await open({ reports: [REPORT_B] });
      await press('Correct score');
      expect([box('a1').value, box('b1').value]).toEqual(['19', '21']);
    });

    it('corrects the result the form opened on, and undoes it back to the earlier one', async () => {
      await open({ result: FORFEITED });
      await press('Correct score');
      row().querySelector<HTMLElement>('#result-g_1-forfeit')!.click();
      await o.flush();
      type('a1', '17');
      type('b1', '21');
      await press('Save correction');
      expect(calls()).toEqual([[ENTER, { gameId: 'g_1', score: set(17, 21), expected: 100 }]]);
      await answer(saved('Tide Pool', 200, { score: set(21, 0), forfeitTeamId: 't_tide' }), {
        result: { ...RESULT, winnerTeamId: 't_tide', resultEnteredAt: 200 },
      });
      expect(text(alert())).toBe('Result corrected Tide Pool won. Undo');
      await press('Undo');
      expect(calls()[1]).toEqual([
        FORFEIT,
        { gameId: 'g_1', forfeitTeamId: 't_tide', expected: 200 },
      ]);
      await answer(saved('Driftline', 300), { result: { ...FORFEITED, resultEnteredAt: 300 } });
      expect(text(alert())).toBe('Earlier result restored The game has its earlier result again.');
    });

    it('keeps the typed score offline and after a refusal, and says why', async () => {
      await open();
      await press('Enter result');
      type('a1', '21');
      type('b1', '17');
      setBrowserOnline(false);
      await press('Save result');
      expect(calls()).toEqual([]);
      expect(text(alert())).toContain('Your scores are still here.');
      setBrowserOnline(true);
      await press('Save result');
      await refuse('teamNotConfirmed', 'Tide Pool is not confirmed.');
      expect(text(alert())).toBe('The result could not be saved. Tide Pool is not confirmed.');
      expect(box('a1').value).toBe('21');
    });

    it('puts focus back on the button that opened the form', async () => {
      await open();
      await press('Enter result');
      await press('Cancel');
      expect(document.activeElement).toBe(button('Enter result'));
    });
  });

  describe('clearing a result', () => {
    const clear = async () => {
      await press('Clear');
      await goAhead(o);
    };

    it('asks first, and a dismissed question clears nothing', async () => {
      await open({ result: RESULT });
      await expectQuestion(
        o,
        () => press('Clear'),
        () => button('Clear'),
        {
          heading: 'Clear the result?',
          body: `The score of ${gameName(GAME)} is removed. You can undo this right after.`,
          action: 'Clear result',
        },
      );
    });

    it('clears the result on screen, and restores it', async () => {
      await open({ result: RESULT });
      await clear();
      expect(calls()).toEqual([[CLEAR, { gameId: 'g_1', expected: 100 }]]);
      await answer(saved(null, null, { score: set(21, 17) }), {});
      expect(text(alert())).toBe('Result cleared The game is waiting for a result again. Undo');
      await press('Undo');
      expect(calls()[1]).toEqual([ENTER, { gameId: 'g_1', score: set(21, 17) }]);
      await answer(saved('Driftline', 300), { result: { ...RESULT, resultEnteredAt: 300 } });
      expect(text(alert())).toBe('Result restored Driftline won.');
    });

    it('keeps Undo when it is refused for a team not confirmed, and drops it once someone else enters a result', async () => {
      await open({ result: RESULT });
      await clear();
      await answer(saved(null, null, { score: set(21, 17) }), {});
      await press('Undo');
      await refuse('teamNotConfirmed', 'Tide Pool is not confirmed.');
      expect(text(score())).toContain('The result could not be restored.');
      expect(button('Undo')).toBeDefined();
      await show({ result: { ...RESULT, resultEnteredAt: 400 } });
      expect(button('Undo')).toBeUndefined();
    });

    it('names a change of sets per game when that refuses the Undo of a clear', async () => {
      await open({ result: RESULT });
      await clear();
      await answer(saved(null, null, { score: set(21, 17) }), {});
      await press('Undo');
      await refuse('invalidScore', 'Enter the score of set 2.');
      expect(text(row().querySelector('[data-slot="score-failure"]'))).toBe(
        'The result could not be restored. Sets per game has changed since. Enter the result again.',
      );
      expect(button('Undo')).toBeDefined();
    });

    it('drops the status when the result it speaks of is gone', async () => {
      await open({ result: RESULT });
      await clear();
      await answer(saved(null, null, { score: set(21, 17) }), {});
      await press('Undo');
      await refuse('resultExists', 'This game has a result now.');
      expect(text(score())).not.toContain('Result cleared');
      expect(text(alert())).toContain('This game has a result now.');
    });

    it('changes nothing offline, and says so', async () => {
      await open({ result: RESULT });
      setBrowserOnline(false);
      await press('Clear');
      expect(calls()).toEqual([]);
      expect(text(alert())).toContain('The result is unchanged.');
      setBrowserOnline(true);
      await clear();
      o.convex.calls[0].reject(new ConvexOfflineError());
      await o.flush();
      expect(text(alert())).toContain('The result is unchanged.');
    });

    it('says a cleared game still has no result when its Undo cannot be sent', async () => {
      await open({ result: RESULT });
      await clear();
      await answer(saved(null, null, { score: set(21, 17) }), {});
      setBrowserOnline(false);
      await press('Undo');
      expect(calls()).toHaveLength(1);
      expect(text(score())).toContain('The game still has no result.');
      expect(button('Undo')).toBeDefined();
    });
  });

  it('takes a result of three sets in a season of three', async () => {
    await open({}, { setsPerGame: 3, setsPerGameLocked: false });
    await press('Enter result');
    expect([...row().querySelectorAll('legend')].map(text)).toEqual(['Set 1', 'Set 2', 'Set 3']);
    for (const [id, value] of Object.entries({
      a1: '21',
      b1: '18',
      a2: '18',
      b2: '21',
      a3: '15',
      b3: '10',
    })) {
      type(id, value);
    }
    await press('Save result');
    const sets = [
      { a: 21, b: 18 },
      { a: 18, b: 21 },
      { a: 15, b: 10 },
    ];
    expect(calls()).toEqual([[ENTER, { gameId: 'g_1', score: { kind: 'sets', sets } }]]);
  });
});
