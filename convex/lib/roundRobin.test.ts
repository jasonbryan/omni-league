import { describe, expect, test, vi } from 'vitest';
import { checkLeagueGame } from './leagueGameInput';
import {
  planRoundRobin,
  startingRoundRobin,
  type ScheduledGame,
  type RoundRobinPlan,
} from './roundRobin';
import type { RoundRobinSettings } from './roundRobinInput';
import { weekdayOf } from './trainingPattern';

const TODAY = '2027-02-10';
const MONDAY = 1;
const SEASON_END = '2027-05-31';

const teams = (count: number) =>
  Array.from({ length: count }, (_, index) => `t${String(index + 1).padStart(2, '0')}`);

const settings = (changes: Partial<RoundRobinSettings> = {}): RoundRobinSettings => ({
  weekdays: [MONDAY],
  startTimes: ['18:00'],
  gamesAtOnce: 1,
  locationIds: ['beach'],
  meetings: 1,
  firstDate: '2027-03-01',
  lastDate: SEASON_END,
  teamIds: teams(8),
  ...changes,
});

const plan = (changes: Partial<RoundRobinSettings> = {}, games: ScheduledGame[] = [], room = 1e6) =>
  planRoundRobin(settings(changes), { today: TODAY, games, room });

function planned(result: RoundRobinPlan) {
  if (result.kind !== 'games') throw new Error(`no games: ${result.kind}`);
  return result;
}

const pairOf = ({ teamAId, teamBId }: { teamAId: string; teamBId: string }) =>
  [teamAId, teamBId].sort().join(' v ');

function meetingsByPair(games: readonly { teamAId: string; teamBId: string }[]) {
  const counts = new Map<string, number>();
  for (const game of games) counts.set(pairOf(game), (counts.get(pairOf(game)) ?? 0) + 1);
  return counts;
}

/** Every game against every other game, as the server checks a game it is sent. */
function refusals(
  wanted: RoundRobinSettings,
  games: ReturnType<typeof planned>['games'],
  existing: ScheduledGame[] = [],
) {
  const others = [...existing, ...games].map((game, index) => ({ ...game, gameId: `g${index}` }));
  return games.flatMap((game, index) =>
    Object.values(
      checkLeagueGame(game, {
        today: TODAY,
        seasonEndDate: wanted.lastDate,
        teams: wanted.teamIds.map((teamId) => ({ teamId, name: teamId, confirmed: true })),
        locationIds: wanted.locationIds,
        games: others.filter((_, other) => other !== existing.length + index),
      }),
    ),
  );
}

const onDate = (games: readonly { date: string }[]) => [...new Set(games.map(({ date }) => date))];

describe('planRoundRobin', () => {
  test.each(Array.from({ length: 24 }, (_, index) => index + 2))(
    'makes every pair of %i teams meet as often as asked, in games the server would take',
    (count) => {
      for (const meetings of [1, 2]) {
        const wanted = settings({
          teamIds: teams(count),
          meetings,
          startTimes: ['18:00', '19:00'],
          gamesAtOnce: 3,
          lastDate: '2040-12-31',
        });
        const { games } = planned(planRoundRobin(wanted, { today: TODAY, games: [], room: 1e6 }));
        const byPair = meetingsByPair(games);
        expect(byPair.size).toBe((count * (count - 1)) / 2);
        expect(new Set(byPair.values())).toEqual(new Set([meetings]));
        expect(refusals(wanted, games)).toEqual([]);
      }
    },
  );

  test('counts and avoids the games already on the schedule', () => {
    const existing: ScheduledGame[] = [
      {
        teamAId: 't01',
        teamBId: 't02',
        date: '2027-03-01',
        startTime: '18:00',
        locationId: 'beach',
        status: 'published',
      },
    ];
    const wanted = settings({ teamIds: teams(6), startTimes: ['18:00', '19:00'] });
    const { games } = planned(planRoundRobin(wanted, { today: TODAY, games: existing, room: 1e6 }));
    expect(games).toHaveLength(14);
    expect(games.map(pairOf)).not.toContain('t01 v t02');
    expect(refusals(wanted, games, existing)).toEqual([]);
    expect(games.filter((game) => game.date === '2027-03-01')).toHaveLength(1);
  });

  test('gives no team two games at once, no location too many, and no day off the game days', () => {
    const wanted = settings({
      teamIds: teams(10),
      meetings: 2,
      weekdays: [MONDAY, 3],
      startTimes: ['20:00', '18:00'],
      gamesAtOnce: 2,
      locationIds: ['beach', 'park'],
      firstDate: '2027-03-03',
      lastDate: '2027-05-26',
    });
    const { games } = planned(planRoundRobin(wanted, { today: TODAY, games: [], room: 1e6 }));
    const busy = games.flatMap(({ teamAId, teamBId, date, startTime }) =>
      [teamAId, teamBId].map((team) => `${team} ${date} ${startTime}`),
    );
    expect(new Set(busy).size).toBe(busy.length);
    const places = new Map<string, number>();
    for (const { date, startTime, locationId } of games) {
      const key = `${date} ${startTime} ${locationId}`;
      places.set(key, (places.get(key) ?? 0) + 1);
    }
    expect(Math.max(...places.values())).toBe(2);
    for (const { date } of games) {
      expect([MONDAY, 3]).toContain(weekdayOf(date));
      expect(date >= '2027-03-03' && date <= '2027-05-26', date).toBe(true);
    }
    const order = games.map(({ date, startTime }) => `${date} ${startTime}`);
    expect(order).toEqual([...order].sort());
  });

  test('plays 8 teams over 7 Mondays, one game a day each, sharing both times evenly', () => {
    const { games, dayLimit } = planned(plan({ startTimes: ['18:00', '19:00'], gamesAtOnce: 2 }));
    expect(games).toHaveLength(28);
    expect(dayLimit).toBe(1);
    expect(onDate(games)).toEqual([
      '2027-03-01',
      '2027-03-08',
      '2027-03-15',
      '2027-03-22',
      '2027-03-29',
      '2027-04-05',
      '2027-04-12',
    ]);
    for (const team of teams(8)) {
      const own = games.filter((game) => game.teamAId === team || game.teamBId === team);
      expect(onDate(own)).toHaveLength(7);
      for (const time of ['18:00', '19:00']) {
        expect(own.filter((game) => game.startTime === time).length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  test('rests a different one of 5 teams on each of 5 days', () => {
    const { games } = planned(plan({ teamIds: teams(5), startTimes: ['18:00', '19:00'] }));
    expect(games).toHaveLength(10);
    const rested = onDate(games).map((date) => {
      const playing = games
        .filter((game) => game.date === date)
        .flatMap(({ teamAId, teamBId }) => [teamAId, teamBId]);
      return teams(5).filter((team) => !playing.includes(team));
    });
    expect(rested).toHaveLength(5);
    expect(new Set(rested.map((resting) => resting.join()))).toEqual(new Set(teams(5)));
  });

  test('raises the games a team plays in a day only when the games do not fit', () => {
    const wanted = {
      teamIds: teams(12),
      startTimes: ['17:00', '18:00', '19:00', '20:00'],
      gamesAtOnce: 3,
    };
    const roomy = planned(plan(wanted));
    expect(roomy.games).toHaveLength(66);
    expect(onDate(roomy.games)).toHaveLength(11);
    expect(roomy.dayLimit).toBe(1);

    const tight = planned(plan({ ...wanted, lastDate: '2027-04-19' }));
    expect(tight.games).toHaveLength(66);
    expect(onDate(tight.games).length).toBeLessThanOrEqual(8);
    expect(tight.dayLimit).toBe(2);
    expect(refusals(settings({ ...wanted, lastDate: '2027-04-19' }), tight.games)).toEqual([]);
    for (const team of teams(12)) {
      for (const date of onDate(tight.games)) {
        const today = tight.games.filter(
          (game) => game.date === date && (game.teamAId === team || game.teamBId === team),
        );
        expect(today.length).toBeLessThanOrEqual(2);
      }
    }
  });

  describe('with two or more start times', () => {
    const TIMES = ['18:00', '19:00', '20:00', '21:00'];
    type ScheduledSlot = Pick<ScheduledGame, 'date' | 'startTime'>;
    type Timed = Pick<ScheduledGame, 'teamAId' | 'teamBId' | 'startTime'>;
    const gamesAt = (team: string, time: string, games: readonly Timed[]) =>
      games.filter(
        ({ teamAId, teamBId, startTime }) =>
          startTime === time && [teamAId, teamBId].includes(team),
      ).length;
    /** The most games any team has at one start time more than another team has at it. */
    const unevenness = (teamIds: readonly string[], games: readonly Timed[]) =>
      Math.max(
        ...TIMES.map((time) => {
          const counts = teamIds.map((team) => gamesAt(team, time, games));
          return Math.max(...counts) - Math.min(...counts);
        }),
      );
    const onlyAtFirstTime = (teamIds: readonly string[], games: readonly Timed[]) =>
      teamIds.filter((team) => TIMES.slice(1).every((time) => gamesAt(team, time, games) === 0));
    const existingGame = (teams: string, date: string, startTime: string): ScheduledGame => {
      const [teamAId, teamBId] = teams.split(' v ');
      return { teamAId, teamBId, date, startTime, locationId: 'beach', status: 'published' };
    };
    const slotCounts = (games: readonly ScheduledSlot[]) => {
      const counts = new Map<string, number>();
      for (const { date, startTime } of games) {
        const slot = `${date} ${startTime}`;
        counts.set(slot, (counts.get(slot) ?? 0) + 1);
      }
      return counts;
    };
    /** With one game a day for each team, every day but the last plays as many games as it can, the earliest times first. */
    const fullestSlots = (games: readonly ScheduledSlot[], gamesADay: number, atOnce: number) =>
      new Map(
        onDate(games).flatMap((date, day) => {
          const today = Math.min(gamesADay, games.length - day * gamesADay);
          return TIMES.slice(0, Math.ceil(today / atOnce)).map(
            (time, index) => [`${date} ${time}`, Math.min(atOnce, today - index * atOnce)] as const,
          );
        }),
      );

    const FOUR_TEAMS_ONE_COURT_ONCE = { count: 4, gamesAtOnce: 1, meetings: 1 };
    const largestUnevenness = (count: number, gamesAtOnce: number, meetings: number) => {
      const { count: four, gamesAtOnce: one, meetings: once } = FOUR_TEAMS_ONE_COURT_ONCE;
      if (count === four && gamesAtOnce === one && meetings === once) return 2;
      return count <= 8 ? 1 : 2;
    };

    test.each(Array.from({ length: 23 }, (_, index) => index + 3))(
      'shares the start times among %i teams on the fewest game days, the earliest times filled first',
      (count) => {
        for (const timeCount of [2, 3, 4]) {
          for (const gamesAtOnce of [1, 2, 3, 4]) {
            for (const meetings of [1, 2]) {
              const { games, dayLimit } = planned(
                plan({
                  teamIds: teams(count),
                  startTimes: TIMES.slice(0, timeCount),
                  gamesAtOnce,
                  meetings,
                  lastDate: '2040-12-31',
                }),
              );
              const wanted = `${timeCount} times, ${gamesAtOnce} at once, ${meetings} meetings`;
              const gamesADay = Math.min(Math.floor(count / 2), timeCount * gamesAtOnce);
              const usesALaterTime = games.some(({ startTime }) => startTime !== TIMES[0]);
              const slots = games.map(({ date, startTime }) => `${date} ${startTime}`);
              expect(unevenness(teams(count), games), wanted).toBeLessThanOrEqual(
                largestUnevenness(count, gamesAtOnce, meetings),
              );
              if (usesALaterTime) expect(onlyAtFirstTime(teams(count), games), wanted).toEqual([]);
              expect(slotCounts(games), wanted).toEqual(
                fullestSlots(games, gamesADay, gamesAtOnce),
              );
              expect(dayLimit, wanted).toBe(1);
              expect(onDate(games).length, wanted).toBe(Math.ceil(games.length / gamesADay));
              expect(meetingsByPair(games).size, wanted).toBe((count * (count - 1)) / 2);
              expect(new Set(meetingsByPair(games).values()), wanted).toEqual(new Set([meetings]));
              expect(slots, wanted).toEqual([...slots].sort());
            }
          }
        }
      },
    );

    test('cannot share two times more evenly among 4 teams that play one game at once', () => {
      const days = [
        ['t01 v t02', 't03 v t04'],
        ['t01 v t03', 't02 v t04'],
        ['t01 v t04', 't02 v t03'],
      ];
      const orders = Array.from({ length: 2 ** days.length }, (_, order) =>
        days.flatMap((pairs, day) => {
          const first = (order >> day) & 1;
          return [
            existingGame(pairs[first], '2027-03-01', TIMES[0]),
            existingGame(pairs[1 - first], '2027-03-01', TIMES[1]),
          ];
        }),
      );
      expect(Math.min(...orders.map((games) => unevenness(teams(4), games)))).toBe(2);
    });

    test('shares the times when teams play more than once a day', () => {
      const wanted = settings({
        teamIds: teams(8),
        startTimes: TIMES,
        gamesAtOnce: 2,
        lastDate: '2027-03-22',
      });
      const { games, dayLimit } = planned(
        planRoundRobin(wanted, { today: TODAY, games: [], room: 1e6 }),
      );
      expect(dayLimit).toBe(2);
      expect(unevenness(teams(8), games)).toBeLessThanOrEqual(1);
      expect(refusals(wanted, games)).toEqual([]);
    });

    test('gives the later times to teams whose games on the schedule are at the first', () => {
      const existing = ['2027-01-18', '2027-01-25', '2027-02-01'].map((date) =>
        existingGame('t01 v t02', date, TIMES[0]),
      );
      const wanted = settings({ startTimes: TIMES.slice(0, 2), gamesAtOnce: 2 });
      const { games } = planned(
        planRoundRobin(wanted, { today: TODAY, games: existing, room: 1e6 }),
      );
      expect(games).toHaveLength(27);
      expect(refusals(wanted, games, existing)).toEqual([]);
      for (const team of ['t01', 't02']) {
        expect(gamesAt(team, TIMES[1], games), team).toBeGreaterThan(
          gamesAt(team, TIMES[0], games),
        );
      }
    });

    test('plays a single game at the first time', () => {
      const { games } = planned(plan({ teamIds: teams(2), startTimes: TIMES.slice(0, 2) }));
      expect(games).toMatchObject([{ date: '2027-03-01', startTime: TIMES[0] }]);
    });

    test('keeps every game on its day when other games hold the later time', () => {
      const existing = [existingGame('t03 v t04', '2027-03-01', TIMES[1])];
      const { games } = planned(
        plan({ teamIds: teams(2), startTimes: TIMES.slice(0, 2) }, existing),
      );
      expect(games).toMatchObject([{ date: '2027-03-01', startTime: TIMES[0] }]);
    });
  });

  test('raises the day limit past the games teams already have at other times', () => {
    const existing = ['2027-03-01', '2027-03-08'].map((date) => ({
      teamAId: 't01',
      teamBId: 't02',
      date,
      startTime: '10:00',
      locationId: 'beach',
      status: 'published' as const,
    }));
    const result = plan({ teamIds: teams(2), meetings: 3, lastDate: '2027-03-08' }, existing);
    expect(planned(result).dayLimit).toBe(2);
    expect(planned(result).games).toMatchObject([{ date: '2027-03-01', startTime: '18:00' }]);
  });

  test('searches the waiting games no more often with 50 locations than with 10', () => {
    const lookUps = (locationCount: number) => {
      const has = vi.spyOn(Set.prototype, 'has');
      const { games } = planned(
        plan({
          teamIds: teams(12),
          startTimes: ['17:00', '18:00', '19:00', '20:00'],
          locationIds: Array.from({ length: locationCount }, (_, index) => `court${index}`),
          lastDate: '2027-04-19',
        }),
      );
      const { length } = has.mock.calls;
      has.mockRestore();
      expect(games).toHaveLength(66);
      return length;
    };
    expect(lookUps(50)).toBe(lookUps(10));
  });

  const playedByFour = (): ScheduledGame[] =>
    planned(plan({ teamIds: teams(4), startTimes: ['18:00', '19:00'] })).games.map((game) => ({
      ...game,
      status: 'draft' as const,
    }));

  test('plans only the games of a team that joins', () => {
    const existing = playedByFour();
    const { games } = planned(
      plan({ teamIds: teams(5), startTimes: ['18:00', '19:00'] }, existing),
    );
    expect(games).toHaveLength(4);
    expect(games.every((game) => game.teamAId === 't05' || game.teamBId === 't05')).toBe(true);
    expect(existing).toEqual(playedByFour());
  });

  test('plans again the pair of a draft whose date has passed, and not of a published game', () => {
    const past = (status: 'draft' | 'published'): ScheduledGame[] => [
      {
        teamAId: 't01',
        teamBId: 't02',
        date: '2027-02-01',
        startTime: '18:00',
        locationId: 'beach',
        status,
      },
    ];
    expect(plan({ teamIds: teams(2) }, past('draft'))).toMatchObject({ kind: 'games' });
    expect(plan({ teamIds: teams(2) }, past('published'))).toEqual({ kind: 'complete' });
  });

  test('plans the same whatever order the teams are in', () => {
    const wanted = { teamIds: teams(7), startTimes: ['18:00', '19:00'] };
    expect(plan({ ...wanted, teamIds: [...teams(7)].reverse() })).toEqual(plan(wanted));
  });

  test('says how many games fit when not every pair can meet', () => {
    expect(plan()).toEqual({ kind: 'doNotFit', placed: 14, needed: 28, gameDays: 14 });
    expect(plan({ weekdays: [MONDAY], firstDate: '2027-03-02', lastDate: '2027-03-07' })).toEqual({
      kind: 'doNotFit',
      placed: 0,
      needed: 28,
      gameDays: 0,
    });
  });

  test('plans nothing when the season has no room for every game', () => {
    expect(plan({ teamIds: teams(27), lastDate: '2040-12-31' }, [], 300)).toEqual({
      kind: 'overRoom',
      needed: 351,
      room: 300,
    });
  });

  test('stops at the last game, however far the last date is', () => {
    const { games } = planned(plan({ teamIds: teams(2), lastDate: '9999-12-31' }));
    expect(games).toHaveLength(1);
  });
});

describe('startingRoundRobin', () => {
  const start = {
    today: TODAY,
    startDate: '2027-03-01',
    endDate: SEASON_END,
    locationIds: ['beach', 'park'],
  };
  const game = (teamAId: string, teamBId: string, changes: Partial<ScheduledGame> = {}) => ({
    teamAId,
    teamBId,
    date: '2027-03-03',
    startTime: '19:00',
    locationId: 'park',
    status: 'draft' as const,
    ...changes,
  });

  test('takes the start date’s weekday, an empty time, and every location with no game', () => {
    expect(startingRoundRobin({ ...start, games: [] })).toEqual({
      weekdays: [MONDAY],
      startTimes: [''],
      gamesAtOnce: 1,
      locationIds: ['beach', 'park'],
      meetings: 1,
      firstDate: '2027-03-01',
      lastDate: SEASON_END,
    });
  });

  test('takes what the season’s games use', () => {
    const games = [
      game('a', 'b'),
      game('c', 'd'),
      game('a', 'b', { date: '2027-03-08', startTime: '18:00' }),
      game('a', 'c', { date: '2027-03-08', startTime: '18:00' }),
    ];
    expect(startingRoundRobin({ ...start, today: '2027-03-05', games })).toMatchObject({
      weekdays: [MONDAY, 3],
      startTimes: ['18:00', '19:00'],
      gamesAtOnce: 2,
      locationIds: ['park'],
      meetings: 1,
      firstDate: '2027-03-05',
    });
  });

  test('asks each pair to play as often as the pair that has met least, up to 4 times', () => {
    const times = (count: number) =>
      Array.from({ length: count }, (_, week) => game('a', 'b', { date: `2027-03-0${week + 1}` }));
    const meetings = (games: ScheduledGame[]) => startingRoundRobin({ ...start, games }).meetings;
    expect(meetings(times(2))).toBe(2);
    expect(meetings(times(6))).toBe(4);
    expect(meetings([...times(2), game('a', 'c')])).toBe(1);
  });
});
