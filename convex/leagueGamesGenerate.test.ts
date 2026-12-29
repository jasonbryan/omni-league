/// <reference types="vite/client" />
import type { FunctionArgs } from 'convex/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { LeagueGameValues } from './lib/leagueGameInput';
import { planRoundRobin } from './lib/roundRobin';
import type { RoundRobinSettings } from './lib/roundRobinInput';
import { SLUGS, on, refusalOf, scheduleWorld, type ScheduleWorld } from './scheduleWorld.setup';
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

const DRAFTS_CHANGED = {
  code: 'draftsChanged',
  message: 'The draft games changed, so none were deleted. Check them and try again.',
};

const SEASON_FULL = {
  code: 'seasonGamesLimit',
  message: 'This season has 300 games, the most it can hold. Delete a game to add another.',
};

const valuesOf = ({ teamAId, teamBId, date, startTime, locationId }: LeagueGameValues) => ({
  teamAId,
  teamBId,
  date,
  startTime,
  locationId,
});

async function insertDrafts(world: ScheduleWorld, count: number, date: string) {
  const values = world.gameOf('Tide Pool', 'Driftline', date);
  await world.t.run(async (ctx) => {
    for (let index = 0; index < count; index++) {
      await ctx.db.insert('leagueGames', {
        ...values,
        organizationId: world.a,
        leagueId: world.league._id,
        seasonId: world.season,
        status: 'draft',
        createdAt: 1,
      });
    }
  });
}

const allOf = (world: ScheduleWorld) =>
  world.t.run(async (ctx) => ({
    games: await ctx.db.query('leagueGames').collect(),
    reports: await ctx.db.query('leagueScoreReports').collect(),
    statLines: await ctx.db.query('statLines').collect(),
  }));

const removeDrafts = (world: ScheduleWorld, expected: number) =>
  world.organizer.mutation(api.leagueGames.removeDrafts, { seasonId: world.season, expected });

const restore = (world: ScheduleWorld, games: LeagueGameValues[]) =>
  world.organizer.mutation(api.leagueGames.undoRemoveDrafts, { seasonId: world.season, games });

describe('deleting every draft of a season', () => {
  /** Six published games, the first with a result, a report, and a stat line, then 28 drafts. */
  async function playedSeason() {
    const world = await scheduleWorld();
    const published: Id<'leagueGames'>[] = [];
    for (let day = 1; day <= 6; day++) {
      published.push(await world.add('Shore Thing', 'Sandstorm', `2027-03-0${day}`));
    }
    await world.publish(6);
    await world.t.run(async (ctx) => {
      const [gameId] = published;
      const teamId = world.teams['Shore Thing'];
      await ctx.db.patch('leagueGames', gameId, {
        score: { kind: 'sets', sets: [{ a: 21, b: 17 }] },
        winnerTeamId: teamId,
        resultEnteredAt: 1,
      });
      await ctx.db.insert('leagueScoreReports', {
        organizationId: world.a,
        seasonId: world.season,
        gameId,
        teamId,
        reportedByUserId: world.captain.userId,
        score: { kind: 'sets', sets: [{ a: 21, b: 17 }] },
        reportedAt: 1,
      });
      const entry = (await ctx.db.query('rosterEntries').collect()).find(
        (row) => row.teamId === teamId,
      )!;
      await ctx.db.insert('statLines', {
        organizationId: world.a,
        seasonId: world.season,
        gameId,
        teamId,
        rosterEntryId: entry._id,
        values: { aces: 1 },
        enteredByUserId: world.captain.userId,
        enteredAt: 1,
      });
    });
    const drafts: LeagueGameValues[] = [];
    for (let day = 1; day <= 28; day++) {
      const date = `2027-04-${String(day).padStart(2, '0')}`;
      const values = world.gameOf('Tide Pool', 'Driftline', date);
      await world.add('Tide Pool', 'Driftline', date);
      drafts.push(values);
    }
    return { ...world, published, drafts };
  }

  test('deletes the drafts and keeps the published games with all they hold', async () => {
    const world = await playedSeason();
    const before = await allOf(world);

    const { removed } = await removeDrafts(world, 28);

    expect(removed).toEqual(world.drafts);
    const after = await allOf(world);
    expect(after.games).toEqual(before.games.filter(({ status }) => status === 'published'));
    expect(after.games).toHaveLength(6);
    expect(after.reports).toEqual(before.reports);
    expect(after.statLines).toEqual(before.statLines);
  });

  test('leaves the drafts of another season', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    await expect(
      world.organizer.mutation(api.leagueGames.removeDrafts, {
        seasonId: world.draftSeason,
        expected: 0,
      }),
    ).resolves.toEqual({ removed: [] });
    expect(await world.list()).toHaveLength(1);
  });

  test('undo adds them back as drafts, one with a passed date too', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', '2027-02-11');
    await world.add('Tide Pool', 'Driftline', '2027-03-08', '19:00');
    const { removed } = await removeDrafts(world, 2);
    on('2027-02-20');

    await restore(world, removed);

    const listed = await world.list();
    expect(listed.map(({ status }) => status)).toEqual(['draft', 'draft']);
    const { games } = await allOf(world);
    expect(games.map(valuesOf)).toEqual(removed);
    expect(await world.cutoff()).toBeUndefined();
  });

  test('restores none when a team has since been booked at one of the times', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Tide Pool', '2027-03-01');
    await world.add('Sandstorm', 'Driftline', '2027-03-08');
    const { removed } = await removeDrafts(world, 2);
    const other = await world.add('Sandstorm', 'Sunburnt', '2027-03-08');

    expect(await refusalOf(restore(world, removed))).toMatchObject({
      code: 'teamBusy',
      message: 'Sandstorm already plays at 6:00 PM on Mar 8, 2027.',
    });
    expect((await world.list()).map(({ gameId }) => gameId)).toEqual([other]);
  });

  test('restores none when the season has no room for all of them', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    await world.add('Shore Thing', 'Sandstorm', '2027-03-08');
    const { removed } = await removeDrafts(world, 2);
    await insertDrafts(world, 299, '2027-04-01');

    expect(await refusalOf(restore(world, removed))).toEqual(SEASON_FULL);
    expect((await allOf(world)).games).toHaveLength(299);
  });

  test('deletes and restores as many games as a season holds, within one transaction’s limits', async () => {
    const world = await scheduleWorld({ transactionLimits: true });
    const teams = Object.values(world.teams);
    await world.t.run(async (ctx) => {
      for (let index = 0; index < 300; index++) {
        const day = new Date(Date.UTC(2027, 2, 1) + Math.floor(index / 2) * 86_400_000);
        await ctx.db.insert('leagueGames', {
          teamAId: teams[(index % 2) * 2],
          teamBId: teams[(index % 2) * 2 + 1],
          date: day.toISOString().slice(0, 10),
          startTime: '18:00',
          locationId: world.league.locationIds[0],
          organizationId: world.a,
          leagueId: world.league._id,
          seasonId: world.season,
          status: 'draft',
          createdAt: 1,
        });
      }
      await ctx.db.patch('seasons', world.season, { endDate: '2027-12-31' });
    });

    const { removed } = await removeDrafts(world, 300);
    expect((await allOf(world)).games).toEqual([]);
    await restore(world, removed);

    expect((await allOf(world)).games).toHaveLength(300);
  });

  test('deletes nothing when a draft was added, deleted, or published since', async () => {
    const world = await scheduleWorld();
    const first = await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    await world.add('Shore Thing', 'Sandstorm', '2027-03-08');

    const added = await world.add('Tide Pool', 'Driftline', '2027-03-01');
    expect(await refusalOf(removeDrafts(world, 2))).toEqual(DRAFTS_CHANGED);

    await world.organizer.mutation(api.leagueGames.remove, {
      gameId: added,
      shownStatus: 'draft',
    });
    await world.organizer.mutation(api.leagueGames.remove, {
      gameId: first,
      shownStatus: 'draft',
    });
    expect(await refusalOf(removeDrafts(world, 2))).toEqual(DRAFTS_CHANGED);

    await world.add('Tide Pool', 'Driftline', '2027-03-01');
    await world.publish(2);
    expect(await refusalOf(removeDrafts(world, 2))).toEqual(DRAFTS_CHANGED);
    expect(await world.list()).toHaveLength(2);
  });

  test('refuses a team or a location from elsewhere, and more games than a season holds', async () => {
    const world = await scheduleWorld();
    const good = world.gameOf('Shore Thing', 'Sandstorm', '2027-03-01');
    const second = world.gameOf('Tide Pool', 'Driftline', '2027-03-01');
    for (const bad of [
      { ...second, teamAId: world.otherSeasonTeam },
      { ...second, teamBId: world.foreignTeam },
      { ...second, locationId: world.foreignLocation },
    ]) {
      await expect(restore(world, [good, bad])).rejects.toThrow('Not allowed');
    }
    await expect(
      restore(
        world,
        Array.from({ length: 301 }, () => good),
      ),
    ).rejects.toThrow('Not allowed');
    expect(await world.list()).toEqual([]);
  });
});

describe('who may delete every draft and undo it', () => {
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
    const world = await scheduleWorld();
    const game = world.gameOf('Shore Thing', 'Sandstorm', '2027-03-01');
    await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    const person = who(world);
    const caller = person ? world.as(person) : world.t;
    const refusal = person ? 'Not allowed' : 'Sign in required';

    await expect(
      caller.mutation(api.leagueGames.removeDrafts, { seasonId: world.season, expected: 1 }),
    ).rejects.toThrow(refusal);
    expect(await world.list()).toHaveLength(1);

    await removeDrafts(world, 1);
    await expect(
      caller.mutation(api.leagueGames.undoRemoveDrafts, {
        seasonId: world.season,
        games: [game],
      }),
    ).rejects.toThrow(refusal);
    expect(await world.list()).toEqual([]);
  });

  test.each([
    ['an org admin', (world: ScheduleWorld) => world.admin],
    ['the assigned league organizer', (world: ScheduleWorld) => world.leagueOrganizer],
  ])('lets %s', async (_, who) => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    const caller = world.as(who(world));
    const { removed } = await caller.mutation(api.leagueGames.removeDrafts, {
      seasonId: world.season,
      expected: 1,
    });
    await caller.mutation(api.leagueGames.undoRemoveDrafts, {
      seasonId: world.season,
      games: removed,
    });
    expect(await world.list()).toHaveLength(1);
  });
});
