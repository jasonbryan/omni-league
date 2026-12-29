import { describe, expect, test } from 'vitest';
import {
  checkRoundRobinSettings,
  firstRoundRobinError,
  type RoundRobinSettings,
} from './roundRobinInput';

const SETTINGS: RoundRobinSettings = {
  weekdays: [1],
  startTimes: ['18:00'],
  gamesAtOnce: 1,
  locationIds: ['beach'],
  meetings: 1,
  firstDate: '2027-03-01',
  lastDate: '2027-05-31',
  teamIds: ['a', 'b'],
};

const check = (changes: Partial<RoundRobinSettings>) =>
  firstRoundRobinError(
    checkRoundRobinSettings(
      { ...SETTINGS, ...changes },
      { today: '2027-02-10', seasonEndDate: '2027-05-31' },
    ),
  );

describe('checkRoundRobinSettings', () => {
  test('accepts settings that can be planned', () => {
    expect(check({})).toBeNull();
    expect(check({ firstDate: '2027-02-10', lastDate: '2027-02-10', gamesAtOnce: 20 })).toBeNull();
  });

  test.each<[Partial<RoundRobinSettings>, string, string]>([
    [{ weekdays: [] }, 'weekdays', 'Choose at least one game day.'],
    [{ weekdays: [7] }, 'weekdays', 'Choose at least one game day.'],
    [{ startTimes: [] }, 'startTimes', 'Enter the start time.'],
    [{ startTimes: [''] }, 'startTimes', 'Enter the start time.'],
    [{ startTimes: ['6pm'] }, 'startTimes', 'Enter a time such as 6:00 PM.'],
    [{ startTimes: ['18:00', '18:00'] }, 'startTimes', 'This time is already in the list.'],
    [{ gamesAtOnce: 0 }, 'gamesAtOnce', 'Enter a whole number from 1 to 20.'],
    [{ gamesAtOnce: 21 }, 'gamesAtOnce', 'Enter a whole number from 1 to 20.'],
    [{ gamesAtOnce: 1.5 }, 'gamesAtOnce', 'Enter a whole number from 1 to 20.'],
    [{ gamesAtOnce: Number.NaN }, 'gamesAtOnce', 'Enter a whole number from 1 to 20.'],
    [{ locationIds: [] }, 'locationIds', 'Choose at least one location.'],
    [{ firstDate: '' }, 'firstDate', 'Enter the date.'],
    [{ firstDate: '2027-02-30' }, 'firstDate', 'Enter a real date.'],
    [{ firstDate: '2027-02-09' }, 'firstDate', 'Choose today or a later date.'],
    [{ firstDate: '2027-06-01' }, 'firstDate', 'Choose a date on or before May 31, 2027.'],
    [{ lastDate: '' }, 'lastDate', 'Enter the date.'],
    [
      { lastDate: '2027-02-28' },
      'lastDate',
      'Choose a date on or after the first game date, Mar 1, 2027.',
    ],
    [{ lastDate: '2027-06-01' }, 'lastDate', 'Choose a date on or before May 31, 2027.'],
    [{ teamIds: ['a'] }, 'teamIds', 'Choose at least two teams.'],
  ])('refuses %o', (changes, field, message) => {
    expect(check(changes)).toEqual({ field, message });
  });

  test('puts a repeated time under the later of the two', () => {
    const errors = checkRoundRobinSettings(
      { ...SETTINGS, startTimes: ['18:00', '19:00', '18:00'] },
      { today: '2027-02-10', seasonEndDate: '2027-05-31' },
    );
    expect(errors.startTimes).toEqual([null, null, 'This time is already in the list.']);
  });
});
