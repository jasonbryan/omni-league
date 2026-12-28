/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { Sport, Score } from './lib/sports';
import { SLUGS, on, scheduleWorld, type TeamName } from './scheduleWorld.setup';

const set = (a: number, b: number): Score => ({ kind: 'sets', sets: [{ a, b }] });
const ROUND_1 = '2027-02-20';
const ROUND_2 = '2027-02-27';
const NOTE_END = 'Teams still level share a place and are listed by name.';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-02-10T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

type Pairing = readonly [TeamName, TeamName, string];

const ROUNDS: readonly Pairing[] = [
  ['Shore Thing', 'Sandstorm', ROUND_1],
  ['Driftline', 'Tide Pool', ROUND_1],
  ['Sandstorm', 'Driftline', ROUND_2],
  ['Shore Thing', 'Tide Pool', ROUND_2],
];

/** The published games of two rounds, on the day of the second, with no result. */
async function season(pairings: readonly Pairing[] = ROUNDS) {
  const world = await scheduleWorld();
  const { organizer, teams, t } = world;
  const gameIds: Id<'leagueGames'>[] = [];
  for (const [index, [first, second, date]] of pairings.entries()) {
    gameIds.push(await world.add(first, second, date, `${10 + index}:00`));
  }
  await world.publish(pairings.length);
  on(ROUND_2);
  const standings = () => t.query(api.leagueStandings.forSeason, SLUGS);
  return {
    ...world,
    gameIds,
    standings,
    table: async () =>
      (await standings())!.rows.map((row) => [row.place, row.name, ...row.cells].join(' ')),
    enter: (game: number, score: Score) =>
      organizer.mutation(api.leagueGames.enterResult, { gameId: gameIds[game], score }),
    forfeit: (game: number, team: TeamName) =>
      organizer.mutation(api.leagueGames.enterForfeit, {
        gameId: gameIds[game],
        forfeitTeamId: teams[team],
      }),
    playAs: (sport: Sport) => t.run((ctx) => ctx.db.patch('leagues', world.league._id, { sport })),
  };
}

const ROUND_1_TABLE = [
  '1 Shore Thing 1 1 0 100% +4',
  '2 Driftline 1 1 0 100% +2',
  '3 Tide Pool 1 0 1 0% -2',
  '4 Sandstorm 1 0 1 0% -4',
];

async function roundOnePlayed() {
  const world = await season();
  await world.enter(0, set(21, 17));
  await world.enter(1, set(21, 19));
  return world;
}

describe('which games count', () => {
  test('the results of round 1 rank the teams, and a report alone does not count', async () => {
    const world = await roundOnePlayed();
    await world
      .as(world.captains.Sandstorm)
      .mutation(api.leagueScoreReports.report, { gameId: world.gameIds[2], score: set(21, 15) });

    const answer = await world.standings();
    expect(answer!.columns.map(({ short }) => short)).toEqual(['P', 'W', 'L', 'Win %', '+/-']);
    expect(answer!.hasResult).toBe(true);
    expect(answer!.note.endsWith(NOTE_END)).toBe(true);
    expect(await world.table()).toEqual(ROUND_1_TABLE);
  });

  test('a confirmed report counts, head-to-head orders the level teams, and a cleared result drops out', async () => {
    const world = await roundOnePlayed();
    const { reportedAt } = await world
      .as(world.captains.Sandstorm)
      .mutation(api.leagueScoreReports.report, { gameId: world.gameIds[2], score: set(21, 15) });
    const saved = await world.organizer.mutation(api.leagueGames.confirmResult, {
      gameId: world.gameIds[2],
      teamId: world.teams.Sandstorm,
      expected: reportedAt,
    });
    expect((await world.standings())!.rows.map(({ place, name }) => `${place} ${name}`)).toEqual([
      '1 Shore Thing',
      '2 Sandstorm',
      '3 Driftline',
      '4 Tide Pool',
    ]);

    await world.organizer.mutation(api.leagueGames.clearResult, {
      gameId: world.gameIds[2],
      expected: saved.resultEnteredAt!,
    });
    expect(await world.table()).toEqual(ROUND_1_TABLE);
  });

  test('teams with no result are ranked as any other row, sharing a place and listed by name', async () => {
    const world = await season();
    await world.enter(0, set(21, 17));
    expect(await world.table()).toEqual([
      '1 Shore Thing 1 1 0 100% +4',
      '2 Driftline 0 0 0 0% 0',
      '2 Tide Pool 0 0 0 0% 0',
      '4 Sandstorm 1 0 1 0% -4',
    ]);
  });

  test.each([
    ['beachVolleyball', ['1 1 0 100% +21', '1 0 1 0% -21']],
    ['soccer', ['1 1 0 0 +3 3', '1 0 0 1 -3 0']],
    ['softball', ['1 1 0 0 100%', '1 0 1 0 0%']],
  ] as const)('a forfeit counts at its stored score in %s', async (sport, [winner, loser]) => {
    const world = await season([['Shore Thing', 'Sandstorm', ROUND_1]]);
    await world.playAs(sport);
    await world.forfeit(0, 'Sandstorm');
    expect(await world.table()).toEqual([`1 Shore Thing ${winner}`, `2 Sandstorm ${loser}`]);
    const stored = await world.stored(world.gameIds[0]);
    expect(stored!.score).toMatchObject(
      {
        beachVolleyball: { sets: [{ a: 21, b: 0 }] },
        soccer: { a: 3, b: 0 },
        softball: { a: 7, b: 0 },
      }[sport],
    );
  });
});

describe('which teams are listed', () => {
  test('a team in a draft game alone is left out, and a team with a published game is listed with zeros', async () => {
    const world = await season([['Shore Thing', 'Sandstorm', ROUND_1]]);
    on('2027-02-10');
    await world.add('Sunburnt', 'Tide Pool', ROUND_2);
    expect(await world.table()).toEqual(['1 Sandstorm 0 0 0 0% 0', '1 Shore Thing 0 0 0 0% 0']);
    expect((await world.standings())!.hasResult).toBe(false);
  });

  test('a season with no published game has no rows', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', ROUND_1);
    expect(await world.t.query(api.leagueStandings.forSeason, SLUGS)).toMatchObject({
      rows: [],
      hasResult: false,
    });
  });
});

describe('access and shape', () => {
  test('answers a signed-out visitor for a published season, with no ids', async () => {
    const world = await roundOnePlayed();
    const answer = await world.standings();
    expect(Object.keys(answer!).sort()).toEqual(['columns', 'hasResult', 'note', 'rows']);
    expect(Object.keys(answer!.rows[0]).sort()).toEqual(['cells', 'name', 'place']);
    const written = JSON.stringify(answer);
    for (const id of [...Object.values(world.teams), ...world.gameIds, world.season]) {
      expect(written).not.toContain(id);
    }
  });

  test.each([
    ['an unknown organization', { ...SLUGS, orgSlug: 'nowhere' }],
    ['an unknown league', { ...SLUGS, leagueSlug: 'nowhere' }],
    ['an unknown season', { ...SLUGS, seasonSlug: 'nowhere' }],
    ['a slug that is not one', { ...SLUGS, seasonSlug: 'Not a slug' }],
    ['a draft season', { ...SLUGS, seasonSlug: 'draft-season' }],
  ])('answers nothing for %s', async (_case, slugs) => {
    const world = await roundOnePlayed();
    expect(await world.t.query(api.leagueStandings.forSeason, slugs)).toBeNull();
  });

  test('answers nothing for a season of a draft league', async () => {
    const world = await roundOnePlayed();
    await world.t.run((ctx) => ctx.db.patch('leagues', world.league._id, { status: 'draft' }));
    expect(await world.standings()).toBeNull();
  });

  test('answers a season of a published league alone, not another organization’s', async () => {
    const world = await roundOnePlayed();
    expect(
      await world.t.query(api.leagueStandings.forSeason, { ...SLUGS, orgSlug: 'org-b' }),
    ).toBeNull();
    expect(
      (await world.t.query(api.leagueStandings.forSeason, {
        ...SLUGS,
        seasonSlug: 'fall-season',
      }))!.rows,
    ).toEqual([]);
  });
});
