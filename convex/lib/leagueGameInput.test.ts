import { describe, expect, test } from 'vitest';
import {
  LEAGUE_GAME_FIELDS,
  LEAGUE_GAME_MESSAGES,
  checkLeagueGame,
  firstLeagueGameError,
  formatGameDate,
  formatGameDay,
  formatGameTime,
  planPublish,
  type GameToPublish,
  type LeagueGameContext,
  type LeagueGameEntry,
} from './leagueGameInput';

const ENTRY: LeagueGameEntry = {
  teamAId: 'shore',
  teamBId: 'sand',
  date: '2027-02-20',
  startTime: '18:00',
  locationId: 'beach',
};
const OTHER = { gameId: 'g1', teamAId: 'tide', teamBId: 'sand', date: '2027-02-20' };
const CONTEXT: LeagueGameContext = {
  today: '2027-02-10',
  seasonEndDate: '2027-05-31',
  teams: [
    { teamId: 'shore', name: 'Shore Thing', confirmed: true },
    { teamId: 'sand', name: 'Sandstorm', confirmed: true },
    { teamId: 'tide', name: 'Tide Pool', confirmed: true },
    { teamId: 'sun', name: 'Sunburnt', confirmed: false },
  ],
  locationIds: ['beach'],
  games: [],
};

const messages = (entry: Partial<LeagueGameEntry>, context: Partial<LeagueGameContext> = {}) =>
  Object.fromEntries(
    Object.entries(checkLeagueGame({ ...ENTRY, ...entry }, { ...CONTEXT, ...context })).map(
      ([field, error]) => [field, error.message],
    ),
  );

describe('checkLeagueGame', () => {
  test('takes a game before the season starts, on today, and on the last day', () => {
    for (const date of ['2027-02-10', '2027-02-20', '2027-05-31']) {
      expect(messages({ date })).toEqual({});
    }
  });

  test('takes a draft with a team that is not confirmed', () => {
    expect(messages({ teamBId: 'sun' })).toEqual({});
  });

  test('asks for each empty field', () => {
    expect(messages({ teamAId: '', teamBId: '', date: '', startTime: '', locationId: '' })).toEqual(
      {
        teamAId: 'Choose a team.',
        teamBId: 'Choose a team.',
        date: 'Enter the date.',
        startTime: 'Enter the start time.',
        locationId: 'Choose a location.',
      },
    );
  });

  test('says what each bad value needs', () => {
    expect(messages({ teamBId: 'shore' })).toEqual({ teamBId: 'Choose two different teams.' });
    expect(messages({ date: '2027-02-09' })).toEqual({ date: 'Choose today or a later date.' });
    expect(messages({ date: '2027-06-01' })).toEqual({
      date: 'Choose a date on or before May 31, 2027.',
    });
    expect(messages({ date: '2027-02-30' })).toEqual({ date: 'Enter a real date.' });
    expect(messages({ startTime: '6 PM' })).toEqual({ startTime: 'Enter a time such as 6:00 PM.' });
    expect(messages({ locationId: 'elsewhere' })).toEqual({ locationId: 'Choose a location.' });
  });

  test('names a team that already plays then, on either side of the other game', () => {
    const games = [{ ...OTHER, startTime: '18:00' }];
    expect(messages({}, { games })).toEqual({
      teamBId: 'Sandstorm already plays at 6:00 PM on Feb 20, 2027.',
    });
    expect(messages({ startTime: '19:00' }, { games })).toEqual({});
    expect(messages({ date: '2027-02-21' }, { games })).toEqual({});
    expect(messages({}, { games, stored: { ...games[0], status: 'draft' } })).toEqual({});
  });

  test('leaves an unchanged past date alone, and an undo’s', () => {
    const stored = { ...OTHER, date: '2027-02-01', startTime: '18:00', status: 'draft' as const };
    expect(messages({ date: '2027-02-01' }, { stored })).toEqual({});
    expect(messages({ date: '2027-02-02' }, { stored })).toEqual({
      date: 'Choose today or a later date.',
    });
    expect(messages({ date: '2027-02-02' }, { stored, restoring: true })).toEqual({});
  });

  test('a published game takes a new team only once it is confirmed', () => {
    const stored = { ...OTHER, startTime: '18:00', status: 'published' as const };
    expect(messages({ teamAId: 'sun' }, { stored })).toEqual({
      teamAId: "Sunburnt isn't confirmed yet.",
    });
    expect(messages({ teamAId: 'sun' }, { stored, restoring: true })).toEqual({});
    expect(messages({ teamAId: 'sun' }, { stored: { ...stored, teamAId: 'sun' } })).toEqual({});
  });

  test('gives the first error in the order of the form', () => {
    const errors = checkLeagueGame({ ...ENTRY, locationId: '', date: '' }, CONTEXT);
    expect(firstLeagueGameError(errors)?.field).toBe('date');
    expect(firstLeagueGameError({})).toBeNull();
    expect(LEAGUE_GAME_FIELDS[0]).toBe('teamAId');
  });
});

describe('dates and times', () => {
  test('read as stored, with a plain space before AM and PM', () => {
    expect(formatGameDate('2027-02-20')).toBe('Feb 20, 2027');
    expect(formatGameDay('2027-02-20')).toBe('Sat, Feb 20, 2027');
    expect(['00:05', '12:00', '18:00'].map(formatGameTime)).toEqual([
      '12:05 AM',
      '12:00 PM',
      '6:00 PM',
    ]);
  });

  test('the limit names its number', () => {
    expect(LEAGUE_GAME_MESSAGES.seasonGamesLimit).toBe(
      'This season has 300 games, the most it can hold. Delete a game to add another.',
    );
  });
});

describe('planPublish', () => {
  const team = (name: string, confirmed = true) => ({ name, confirmed });
  const game = (fields: Partial<GameToPublish>): GameToPublish => ({
    status: 'draft',
    date: '2027-03-01',
    teamA: team('Shore Thing'),
    teamB: team('Sandstorm'),
    ...fields,
  });

  test('publishes the drafts still to come between confirmed teams, and counts each held one once', () => {
    const ready = game({});
    const today = game({ date: '2027-02-10' });
    const waiting = game({ teamA: team('Tide Pool', false), teamB: team('Sunburnt', false) });
    const past = game({ date: '2027-02-09', teamB: team('Driftline', false) });
    expect(
      planPublish([ready, today, waiting, past, game({ status: 'published' })], '2027-02-10'),
    ).toEqual({
      publish: [ready, today],
      heldForTeams: [waiting],
      heldTeamNames: ['Sunburnt', 'Tide Pool'],
      heldPast: [past],
    });
  });
});
