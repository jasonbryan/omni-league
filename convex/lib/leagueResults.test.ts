import { describe, expect, test } from 'vitest';
import {
  checkLeagueScore,
  gameTakesNoScore,
  outcomeOfForfeit,
  outcomeOfScore,
  reportWaitsFor,
} from './leagueResults';
import type { Score } from './sports';

const set = (a: number, b: number): Score => ({ kind: 'sets', sets: [{ a, b }] });
const TEAMS = ['shore', 'tide'] as const;

describe('when a game takes a score', () => {
  const on = (date: string, status: 'draft' | 'published' = 'published') =>
    gameTakesNoScore({ date, status }, '2027-02-20');

  test('from its own date', () => {
    expect(on('2027-02-19')).toBeNull();
    expect(on('2027-02-20')).toBeNull();
    expect(on('2027-02-21')).toEqual({
      code: 'notYetPlayed',
      message: 'This game is on Feb 21, 2027. Its score can be entered from that date.',
    });
  });

  test('never as a draft, whatever its date', () => {
    for (const date of ['2027-02-19', '2027-02-21']) {
      expect(on(date, 'draft')).toEqual({
        code: 'notPublished',
        message: 'This game is not published yet.',
      });
    }
  });
});

describe('whom a report waits for', () => {
  const team = (name: string, confirmed: boolean) => ({ name, confirmed });

  test.each([
    [true, true, null],
    [false, true, ['teamNotConfirmed', 'Shore Thing']],
    [true, false, ['opponentNotConfirmed', 'Tide Pool']],
    [false, false, ['teamNotConfirmed', 'Shore Thing']],
  ] as const)('own team confirmed %s, opponent %s', (own, opponent, expected) => {
    const waits = reportWaitsFor(team('Shore Thing', own), team('Tide Pool', opponent));
    expect(waits).toEqual(
      expected && {
        code: expected[0],
        message: `Scores can be reported once ${expected[1]} is confirmed.`,
      },
    );
  });
});

describe('the score', () => {
  test('may be tied in soccer and softball, and not in beach volleyball', () => {
    expect(checkLeagueScore('soccer', 1, { kind: 'goals', a: 1, b: 1 })).toBeNull();
    expect(checkLeagueScore('softball', 1, { kind: 'runs', a: 4, b: 4 })).toBeNull();
    expect(checkLeagueScore('beachVolleyball', 1, set(21, 21))).toEqual({
      field: 'set1',
      message: 'Set 1 is tied. A set needs a winner.',
    });
  });

  test('is one set in beach volleyball', () => {
    expect(checkLeagueScore('beachVolleyball', 1, set(21, 18))).toBeNull();
    const two: Score = { kind: 'sets', sets: [1, 2].map(() => ({ a: 21, b: 18 })) };
    expect(checkLeagueScore('beachVolleyball', 1, two)).not.toBeNull();
  });

  test('names the winner by side, and nobody for a tie', () => {
    expect(outcomeOfScore(TEAMS, set(21, 18)).winnerTeamId).toBe('shore');
    expect(outcomeOfScore(TEAMS, set(18, 21)).winnerTeamId).toBe('tide');
    expect(outcomeOfScore(TEAMS, { kind: 'goals', a: 1, b: 1 })).toEqual({
      score: { kind: 'goals', a: 1, b: 1 },
    });
  });

  test('of a forfeit is the sport’s, for the other team', () => {
    expect(outcomeOfForfeit('beachVolleyball', 1, TEAMS, 'shore')).toEqual({
      score: set(0, 21),
      winnerTeamId: 'tide',
      forfeitTeamId: 'shore',
    });
    expect(outcomeOfForfeit('soccer', 1, TEAMS, 'tide')).toEqual({
      score: { kind: 'goals', a: 3, b: 0 },
      winnerTeamId: 'shore',
      forfeitTeamId: 'tide',
    });
    expect(outcomeOfForfeit('soccer', 1, TEAMS as readonly [string, string], 'reef')).toBeNull();
  });
});
