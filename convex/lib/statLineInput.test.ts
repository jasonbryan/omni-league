import { afterEach, describe, expect, test, vi } from 'vitest';
import { STAT_FIELDS, type Sport } from './sports';
import {
  STAT_LINE_MESSAGES,
  checkStatValues,
  gameTakesNoStatLines,
  shownStatValues,
  statFieldsOf,
  statLinesLockAt,
  statValueError,
} from './statLineInput';

const WHOLE_NUMBER = 'Use a whole number from 0 to 99.';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the fields of each sport', () => {
  test.each<[Sport, [string, string][]]>([
    [
      'beachVolleyball',
      [
        ['aces', 'Aces'],
        ['kills', 'Kills'],
        ['blocks', 'Blocks'],
        ['digs', 'Digs'],
      ],
    ],
    [
      'soccer',
      [
        ['goals', 'Goals'],
        ['assists', 'Assists'],
        ['saves', 'Saves'],
      ],
    ],
    [
      'softball',
      [
        ['atBats', 'At bats'],
        ['hits', 'Hits'],
        ['runs', 'Runs'],
        ['rbis', 'RBIs'],
      ],
    ],
  ])('%s', (sport, fields) => {
    expect(statFieldsOf(sport).map(({ key, label }) => [key, label])).toEqual(fields);
  });
});

describe('a value', () => {
  test.each([0, 7, 99])('%d is taken', (value) => {
    expect(statValueError(value)).toBeNull();
  });

  test.each([100, -1, 2.5, NaN, Infinity])('%d is refused', (value) => {
    expect(statValueError(value)).toBe(WHOLE_NUMBER);
  });
});

describe('the values of a line', () => {
  const fields = statFieldsOf('beachVolleyball');

  test('may leave any field out', () => {
    expect(checkStatValues(fields, {})).toBeNull();
    expect(checkStatValues(fields, { aces: 3, digs: 0 })).toBeNull();
  });

  test('name the field that is not a whole number from 0 to 99', () => {
    expect(checkStatValues(fields, { aces: 3, kills: 100 })).toEqual({
      code: 'invalidStatValue',
      message: WHOLE_NUMBER,
      field: 'kills',
    });
  });

  test.each(['goals', 'toString', ''])('hold no field of another sport: "%s"', (key) => {
    expect(checkStatValues(fields, { [key]: 1 })).toEqual({
      code: 'unknownStatField',
      message: STAT_LINE_MESSAGES.unknownStatField,
    });
  });

  test('are shown without one whose field has left the list', () => {
    expect(shownStatValues(fields, { aces: 3, spikes: 9 })).toEqual({ aces: 3 });
  });

  test('are none for a sport with an empty list', () => {
    vi.spyOn(STAT_FIELDS, 'soccer', 'get').mockReturnValue([]);
    const none = statFieldsOf('soccer');
    expect(none).toEqual([]);
    expect(checkStatValues(none, {})).toBeNull();
    expect(checkStatValues(none, { goals: 1 })).toMatchObject({ code: 'unknownStatField' });
    expect(shownStatValues(none, { goals: 1 })).toEqual({});
  });
});

describe('a game', () => {
  test('takes stat lines with a played result alone', () => {
    expect(gameTakesNoStatLines(null)).toEqual({
      code: 'noResult',
      message: 'Stat lines open once the game has a score.',
    });
    expect(gameTakesNoStatLines({ forfeitTeamId: 'team' })).toEqual({
      code: 'forfeit',
      message: 'A forfeited game has no stat lines.',
    });
    expect(gameTakesNoStatLines({ forfeitTeamId: null })).toBeNull();
    expect(gameTakesNoStatLines({})).toBeNull();
  });
});

describe('when the lines lock', () => {
  const at = (iso: string) => Date.parse(iso);
  const iso = (ms: number) => new Date(ms).toISOString();
  const lockOf = (resultEnteredAt: string, organizes: boolean) =>
    iso(
      statLinesLockAt({
        resultEnteredAt: at(resultEnteredAt),
        seasonEndDate: '2027-05-31',
        organizes,
      }),
    );

  test('for the captain, 7 days after the result was entered', () => {
    expect(lockOf('2027-03-01T18:00:00Z', false)).toBe('2027-03-08T18:00:00.000Z');
  });

  test('for an organizer, when the season’s end date has passed at UTC−12', () => {
    expect(lockOf('2027-03-01T18:00:00Z', true)).toBe('2027-06-01T12:00:00.000Z');
  });

  test('for an organizer too, 7 days after a result entered as the season ends or later', () => {
    expect(lockOf('2027-05-28T18:00:00Z', true)).toBe('2027-06-04T18:00:00.000Z');
    expect(lockOf('2027-06-10T09:00:00Z', true)).toBe('2027-06-17T09:00:00.000Z');
    expect(lockOf('2027-06-10T09:00:00Z', false)).toBe('2027-06-17T09:00:00.000Z');
  });
});
