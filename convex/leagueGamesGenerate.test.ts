/// <reference types="vite/client" />
import type { FunctionArgs } from 'convex/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { planRoundRobin } from './lib/roundRobin';
import type { RoundRobinSettings } from './lib/roundRobinInput';
import { SLUGS, refusalOf, scheduleWorld, type ScheduleWorld } from './scheduleWorld.setup';
import type { Person } from './tournamentWorld.setup';

const TODAY_MS = Date.parse('2027-02-10T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ now: TODAY_MS });
});

afterEach(() => {
  vi.useRealTimers();
});

const SCHEDULE_MOVED = {
  code: 'scheduleMoved',
  message: 'The schedule changed, so no games were made. Check the games below and try again.',
};

async function generateWorld() {
  const world = await scheduleWorld();
  const { organizer, season: seasonId, league, teams } = world;
  const settings = (
    changes: Partial<RoundRobinSettings<Id<'teams'>, Id<'locations'>>> = {},
  ): RoundRobinSettings<Id<'teams'>, Id<'locations'>> => ({
    weekdays: [1],
    startTimes: ['18:00', '19:00'],
    gamesAtOnce: 1,
    locationIds: [league.locationIds[0]],
    meetings: 1,
    firstDate: '2027-03-01',
    lastDate: '2027-05-31',
    teamIds: Object.values(teams),
    ...changes,
  });
  const wireOf = (wanted: ReturnType<typeof settings>) => ({
    ...wanted,
    weekdays: [...wanted.weekdays],
    startTimes: [...wanted.startTimes],
    locationIds: [...wanted.locationIds],
    teamIds: [...wanted.teamIds],
  });
  /** What the page shows, planned from what it is given. */
  const shown = async (wanted = settings()) => {
    const games = await world.list();
    const plan = planRoundRobin(wanted, {
      today: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString().slice(0, 10),
      games: games.map(({ teamA, teamB, date, startTime, locationId, status }) => ({
        teamAId: teamA.teamId,
        teamBId: teamB.teamId,
        date,
        startTime,
        locationId,
        status,
      })),
      room: 300 - games.length,
    });
    return plan.kind === 'games' ? plan.games : [];
  };
  const generate = async (wanted = settings(), expected?: Awaited<ReturnType<typeof shown>>) =>
    organizer.mutation(api.leagueGames.generate, {
      seasonId,
      settings: wireOf(wanted),
      expected: expected ?? (await shown(wanted)),
    });
  return { ...world, settings, wireOf, shown, generate };
}

type Made = FunctionArgs<typeof api.leagueGames.undoGenerate>['made'];

describe('generating a round robin', () => {
  test('saves the games the page showed as drafts, which nobody else sees', async () => {
    const world = await generateWorld();
    const expected = await world.shown();
    expect(expected).toHaveLength(10);

    const { made } = await world.generate(world.settings(), expected);

    expect(made).toMatchObject(expected);
    const listed = await world.list();
    expect(listed.map(({ gameId }) => gameId)).toEqual(made.map(({ gameId }) => gameId));
    expect(new Set(listed.map(({ status }) => status))).toEqual(new Set(['draft']));
    expect(await world.t.query(api.leagueGames.listPublic, SLUGS)).toEqual([]);
    const seen = await world
      .as(world.captain)
      .query(api.leagueGames.forTeam, { teamId: world.teams['Shore Thing'] });
    expect(seen.games).toEqual([]);
    expect(await world.cutoff()).toBeUndefined();
  });

  test('its drafts are edited, deleted, and published as any draft is', async () => {
    const world = await generateWorld();
    const { made } = await world.generate();
    const [first, second] = made;
    await world.organizer.mutation(api.leagueGames.update, {
      gameId: first.gameId,
      ...world.gameOf('Shore Thing', 'Sandstorm', '2027-05-10', '20:00'),
    });
    await world.organizer.mutation(api.leagueGames.remove, {
      gameId: second.gameId,
      shownStatus: 'draft',
    });
    const held = (await world.list()).filter(({ teamA, teamB }) =>
      [teamA, teamB].some(({ confirmed }) => !confirmed),
    ).length;
    expect(await world.publish(9 - held)).toMatchObject({ published: 9 - held });
  });

  test('adds only the games a team that joins is missing', async () => {
    const world = await generateWorld();
    const { Sunburnt, ...four } = world.teams;
    await world.generate(world.settings({ teamIds: Object.values(four) }));
    const earlier = await world.list();

    const { made } = await world.generate();

    expect(made).toHaveLength(4);
    for (const game of made) expect([game.teamAId, game.teamBId]).toContain(Sunburnt);
    expect(await world.list()).toEqual(expect.arrayContaining(earlier));
  });

  test('the second of two organizers who saw the same games makes nothing', async () => {
    const world = await generateWorld();
    const expected = await world.shown();
    await world.generate(world.settings(), expected);

    expect(await refusalOf(world.generate(world.settings(), expected))).toEqual(SCHEDULE_MOVED);
    expect(await world.list()).toHaveLength(10);
  });

  test('writes nothing when the games sent differ from its own, or there are none', async () => {
    const world = await generateWorld();
    const expected = await world.shown();
    const [first, ...rest] = expected;
    for (const sent of [
      [],
      rest,
      [...rest, first],
      [{ ...first, date: '2027-05-03' }, ...rest],
      [{ ...first, teamAId: first.teamBId, teamBId: first.teamAId }, ...rest],
    ]) {
      expect(await refusalOf(world.generate(world.settings(), sent))).toEqual(SCHEDULE_MOVED);
    }
    const tooShort = world.settings({ lastDate: '2027-03-01' });
    expect(await refusalOf(world.generate(tooShort, []))).toEqual(SCHEDULE_MOVED);
    expect(await world.list()).toEqual([]);
  });

  test('writes nothing when the season has no room for every game', async () => {
    const world = await generateWorld();
    await world.t.run(async (ctx) => {
      for (let index = 0; index < 291; index++) {
        await ctx.db.insert('leagueGames', {
          ...world.gameOf('Tide Pool', 'Driftline', '2027-02-11'),
          organizationId: world.a,
          leagueId: world.league._id,
          seasonId: world.season,
          status: 'draft',
          createdAt: 1,
        });
      }
    });
    expect(await refusalOf(world.generate(world.settings({ meetings: 2 })))).toEqual(
      SCHEDULE_MOVED,
    );
    expect(await world.list()).toHaveLength(291);
  });

  test.each([
    ['weekdays', { weekdays: [] }, 'Choose at least one game day.'],
    ['startTimes', { startTimes: ['18:00', '18:00'] }, 'This time is already in the list.'],
    ['gamesAtOnce', { gamesAtOnce: 21 }, 'Enter a whole number from 1 to 20.'],
    ['locationIds', { locationIds: [] }, 'Choose at least one location.'],
    ['firstDate', { firstDate: '2027-02-09' }, 'Choose today or a later date.'],
    [
      'lastDate',
      { lastDate: '2027-02-28' },
      'Choose a date on or after the first game date, Mar 1, 2027.',
    ],
    ['lastDate', { lastDate: '2027-06-01' }, 'Choose a date on or before May 31, 2027.'],
    ['teamIds', { teamIds: [] }, 'Choose at least two teams.'],
  ])('refuses a broken %s rule and writes nothing', async (field, changes, message) => {
    const world = await generateWorld();
    const expected = await world.shown();
    expect(await refusalOf(world.generate(world.settings(changes), expected))).toEqual({
      code: 'invalidSettings',
      field,
      message,
    });
    expect(await world.list()).toEqual([]);
  });

  test('refuses a team or a location from elsewhere, and settings no form sends', async () => {
    const world = await generateWorld();
    const expected = await world.shown();
    const { teams, league } = world;
    const own = Object.values(teams);
    for (const changes of [
      { teamIds: [...own, world.otherSeasonTeam] },
      { teamIds: [...own, world.foreignTeam] },
      { teamIds: [own[0], own[0]] },
      { locationIds: [world.foreignLocation] },
      { locationIds: [league.locationIds[0], league.locationIds[0]] },
      { meetings: 0 },
      { meetings: 5 },
      { meetings: 1.5 },
      { startTimes: Array.from({ length: 11 }, (_, hour) => `${10 + hour}:00`) },
    ]) {
      await expect(world.generate(world.settings(changes), expected)).rejects.toThrow(
        'Not allowed',
      );
    }
    expect(await world.list()).toEqual([]);
  });
});

describe('undoing a generated round robin', () => {
  const undo = (world: Awaited<ReturnType<typeof generateWorld>>, made: Made) =>
    world.organizer.mutation(api.leagueGames.undoGenerate, { seasonId: world.season, made });

  test('removes every game it made and keeps the ones there before', async () => {
    const world = await generateWorld();
    const earlier = await world.add('Shore Thing', 'Sandstorm', '2027-02-20');
    const { made } = await world.generate();

    expect(await undo(world, made)).toEqual({
      removedIds: made.map(({ gameId }) => gameId),
      keptCount: 0,
    });
    expect((await world.list()).map(({ gameId }) => gameId)).toEqual([earlier]);
  });

  test('keeps a game edited or published since, and skips one already deleted', async () => {
    const world = await generateWorld();
    const { made } = await world.generate();
    const [edited, published, deleted] = made;
    await world.organizer.mutation(api.leagueGames.update, {
      gameId: edited.gameId,
      ...world.gameOf('Shore Thing', 'Sandstorm', '2027-05-10', '20:00'),
    });
    await world.t.run((ctx) =>
      ctx.db.patch('leagueGames', published.gameId, { status: 'published' }),
    );
    await world.organizer.mutation(api.leagueGames.remove, {
      gameId: deleted.gameId,
      shownStatus: 'draft',
    });

    const result = await undo(world, made);

    expect(result.keptCount).toBe(2);
    expect(result.removedIds).toHaveLength(7);
    expect((await world.list()).map(({ gameId }) => gameId).sort()).toEqual(
      [edited.gameId, published.gameId].sort(),
    );
  });

  test('refuses a game of another season, and more games than a season holds', async () => {
    const world = await generateWorld();
    const { made } = await world.generate();
    await expect(
      world.organizer.mutation(api.leagueGames.undoGenerate, {
        seasonId: world.draftSeason,
        made,
      }),
    ).rejects.toThrow('Not allowed');
    await expect(
      undo(
        world,
        Array.from({ length: 301 }, () => made[0]),
      ),
    ).rejects.toThrow('Not allowed');
    expect(await world.list()).toHaveLength(10);
  });
});

describe('who may generate and undo', () => {
  test.each([
    ['a captain', (world: ScheduleWorld) => world.captain],
    ['a player', (world: ScheduleWorld) => world.player],
    [
      'a league organizer not assigned to the league',
      (world: ScheduleWorld) => world.otherOrganizer,
    ],
    ['an org admin of another organization', (world: ScheduleWorld) => world.foreignAdmin],
    ['a signed-out visitor', () => null],
  ] as [string, (world: ScheduleWorld) => Person | null][])('refuses %s', async (_, who) => {
    const world = await generateWorld();
    const expected = await world.shown();
    const person = who(world);
    const caller = person ? world.as(person) : world.t;
    const args = {
      seasonId: world.season,
      settings: world.wireOf(world.settings()),
      expected,
    };
    const refusal = person ? 'Not allowed' : 'Sign in required';
    await expect(caller.mutation(api.leagueGames.generate, args)).rejects.toThrow(refusal);
    expect(await world.list()).toEqual([]);

    const { made } = await world.generate();
    await expect(
      caller.mutation(api.leagueGames.undoGenerate, { seasonId: world.season, made }),
    ).rejects.toThrow(refusal);
    expect(await world.list()).toHaveLength(10);
  });

  test('an org admin may, as the assigned league organizer may', async () => {
    const world = await generateWorld();
    const admin = world.as(world.admin);
    const { made } = await admin.mutation(api.leagueGames.generate, {
      seasonId: world.season,
      settings: world.wireOf(world.settings()),
      expected: await world.shown(),
    });
    expect(made).toHaveLength(10);
    expect(
      await admin.mutation(api.leagueGames.undoGenerate, { seasonId: world.season, made }),
    ).toMatchObject({ keptCount: 0 });
  });
});
