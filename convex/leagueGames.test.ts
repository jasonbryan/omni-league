/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { LeagueGameValues } from './lib/leagueGameInput';
import {
  SLUGS,
  on,
  refusalOf,
  scheduleWorld,
  type ScheduleWorld,
  type TeamName,
} from './scheduleWorld.setup';
import type { Person } from './tournamentWorld.setup';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-02-10T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('building a schedule', () => {
  test('a game is saved as a draft and listed with its teams, location, and status', async () => {
    const world = await scheduleWorld();
    const gameId = await world.add('Shore Thing', 'Sunburnt', '2027-02-20');

    expect(await world.stored(gameId)).toMatchObject({
      organizationId: world.a,
      leagueId: world.league._id,
      seasonId: world.season,
      status: 'draft',
      createdAt: expect.any(Number) as number,
    });
    expect(await world.stored(gameId)).not.toHaveProperty('publishedAt');
    expect(await world.list()).toEqual([
      {
        gameId,
        date: '2027-02-20',
        startTime: '18:00',
        teamA: { teamId: world.teams['Shore Thing'], name: 'Shore Thing', confirmed: true },
        teamB: { teamId: world.teams.Sunburnt, name: 'Sunburnt', confirmed: false },
        locationId: world.league.locationIds[0],
        locationName: 'Alpha Beach',
        status: 'draft',
        result: null,
        reports: [],
      },
    ]);
  });

  test('games are listed in date and time order', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', '2027-03-08', '19:00');
    await world.add('Tide Pool', 'Driftline', '2027-03-08', '09:00');
    await world.add('Shore Thing', 'Tide Pool', '2027-03-01', '20:00');
    expect((await world.list()).map(({ date, startTime }) => `${date} ${startTime}`)).toEqual([
      '2027-03-01 20:00',
      '2027-03-08 09:00',
      '2027-03-08 19:00',
    ]);
  });

  test('each broken rule is refused with its words and its field', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', '2027-02-20');
    const game = world.gameOf('Tide Pool', 'Driftline', '2027-02-20');
    const refused = (values: Partial<LeagueGameValues>) =>
      refusalOf(
        world.organizer.mutation(api.leagueGames.create, {
          seasonId: world.season,
          ...game,
          ...values,
        }),
      );

    expect(await refused({ teamBId: game.teamAId })).toEqual({
      field: 'teamBId',
      code: 'sameTeam',
      message: 'Choose two different teams.',
    });
    expect(await refused({ teamAId: world.teams.Sandstorm })).toEqual({
      field: 'teamAId',
      code: 'teamBusy',
      message: 'Sandstorm already plays at 6:00 PM on Feb 20, 2027.',
    });
    expect(await refused({ date: '2027-02-09' })).toMatchObject({
      field: 'date',
      message: 'Choose today or a later date.',
    });
    expect(await refused({ date: '2027-06-01' })).toMatchObject({
      field: 'date',
      message: 'Choose a date on or before May 31, 2027.',
    });
    expect(await refused({ date: '' })).toMatchObject({ message: 'Enter the date.' });
    expect(await refused({ startTime: '' })).toMatchObject({ message: 'Enter the start time.' });
    expect(await refused({ startTime: '6pm' })).toMatchObject({ field: 'startTime' });
    expect(await world.list()).toHaveLength(1);
  });

  test('the 301st game is refused, added or restored', async () => {
    const world = await scheduleWorld();
    const game = world.gameOf('Shore Thing', 'Sandstorm', '2027-03-01');
    await world.t.run(async (ctx) => {
      for (let index = 0; index < 300; index++) {
        await ctx.db.insert('leagueGames', {
          ...world.gameOf('Tide Pool', 'Driftline', '2027-04-01'),
          organizationId: world.a,
          leagueId: world.league._id,
          seasonId: world.season,
          status: 'draft',
          createdAt: 1,
        });
      }
    });
    const limit = {
      code: 'seasonGamesLimit',
      message: 'This season has 300 games, the most it can hold. Delete a game to add another.',
    };
    const { organizer, season: seasonId } = world;
    expect(
      await refusalOf(organizer.mutation(api.leagueGames.create, { seasonId, ...game })),
    ).toEqual(limit);
    expect(
      await refusalOf(organizer.mutation(api.leagueGames.undoRemove, { seasonId, game })),
    ).toEqual(limit);
  });

  test('an edit is saved and undone, and a deleted draft comes back', async () => {
    const world = await scheduleWorld();
    const { organizer, season: seasonId } = world;
    const earlier = world.gameOf('Shore Thing', 'Sandstorm', '2027-02-20');
    const later = world.gameOf('Tide Pool', 'Sunburnt', '2027-03-05', '19:30');
    const gameId = await world.add('Shore Thing', 'Sandstorm', '2027-02-20');

    const saved = await organizer.mutation(api.leagueGames.update, { gameId, ...later });
    expect(saved).toEqual({ earlier, written: { ...later, status: 'draft' } });
    expect(await world.stored(gameId)).toMatchObject(later);
    await organizer.mutation(api.leagueGames.undoUpdate, { gameId, ...saved });
    expect(await world.stored(gameId)).toMatchObject(earlier);

    const { removed } = await organizer.mutation(api.leagueGames.remove, {
      gameId,
      shownStatus: 'draft',
    });
    expect(removed).toEqual({ ...earlier, status: 'draft' });
    expect(await world.list()).toEqual([]);
    const back = await organizer.mutation(api.leagueGames.undoRemove, { seasonId, game: earlier });
    expect(await world.stored(back.gameId)).toMatchObject({ ...earlier, status: 'draft' });
  });

  test('a game whose date has passed since can still be put back', async () => {
    const world = await scheduleWorld();
    const { organizer, season: seasonId } = world;
    const moved = await world.addPublished('Shore Thing', 'Sandstorm', '2027-02-20');
    const draft = await world.add('Tide Pool', 'Driftline', '2027-02-20');
    on('2027-02-21');

    const saved = await organizer.mutation(api.leagueGames.update, {
      gameId: moved,
      ...world.gameOf('Shore Thing', 'Sandstorm', '2027-03-05'),
    });
    await organizer.mutation(api.leagueGames.undoUpdate, { gameId: moved, ...saved });
    expect((await world.stored(moved))?.date).toBe('2027-02-20');

    const { removed } = await organizer.mutation(api.leagueGames.remove, {
      gameId: draft,
      shownStatus: 'draft',
    });
    const { status, ...game } = removed;
    expect(status).toBe('draft');
    const back = await organizer.mutation(api.leagueGames.undoRemove, { seasonId, game });
    expect(await world.stored(back.gameId)).toMatchObject({ date: '2027-02-20', status: 'draft' });
  });

  test('an undo never overwrites a later edit, or a publish', async () => {
    const world = await scheduleWorld();
    const gameId = await world.add('Shore Thing', 'Sandstorm', '2027-02-20');
    const first = await world.organizer.mutation(api.leagueGames.update, {
      gameId,
      ...world.gameOf('Shore Thing', 'Sandstorm', '2027-02-21'),
    });
    const changed = {
      code: 'changedSince',
      message: 'The game changed since this save, so it cannot be undone.',
    };
    const undo = () =>
      refusalOf(world.organizer.mutation(api.leagueGames.undoUpdate, { gameId, ...first }));

    await world.publish(1);
    expect(await undo()).toEqual(changed);
    await world.as(world.admin).mutation(api.leagueGames.update, {
      gameId,
      ...world.gameOf('Shore Thing', 'Sandstorm', '2027-02-22'),
    });
    expect(await undo()).toEqual(changed);
    expect((await world.stored(gameId))?.date).toBe('2027-02-22');
  });

  test('a past game takes a later date, or a new place alone', async () => {
    const world = await scheduleWorld();
    const second = await world.t.run(async (ctx) => {
      const locationId = await ctx.db.insert('locations', {
        organizationId: world.a,
        name: 'Bravo Beach',
        sortName: 'bravo beach',
        address: '2 Bravo St',
      });
      const locationIds = [...world.league.locationIds, locationId];
      await ctx.db.patch('leagues', world.league._id, { locationIds });
      return locationId;
    });
    const gameId = await world.add('Shore Thing', 'Sandstorm', '2027-02-20');
    on('2027-02-25');
    const update = (values: LeagueGameValues) =>
      world.organizer.mutation(api.leagueGames.update, { gameId, ...values });
    const game = world.gameOf('Shore Thing', 'Sandstorm', '2027-02-20');

    await update({ ...game, locationId: second });
    expect((await world.stored(gameId))?.locationId).toBe(second);
    expect(await refusalOf(update({ ...game, date: '2027-02-21' }))).toMatchObject({
      code: 'dateInPast',
    });
    await update({ ...game, date: '2027-03-02' });
    expect((await world.stored(gameId))?.date).toBe('2027-03-02');
  });
});

describe('publishing a schedule', () => {
  test('publishes the games of confirmed teams and holds the rest', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    await world.add('Tide Pool', 'Driftline', '2027-03-01');
    await world.add('Shore Thing', 'Tide Pool', '2027-03-08');
    const held = await world.add('Sandstorm', 'Sunburnt', '2027-03-08');

    expect(await world.publish(3)).toEqual({
      published: 3,
      heldTeamNames: ['Sunburnt'],
      heldPastCount: 0,
    });
    expect((await world.list()).map(({ status }) => status).sort()).toEqual([
      'draft',
      'published',
      'published',
      'published',
    ]);
    expect((await world.stored(held))?.status).toBe('draft');
    const [first] = await world.list();
    expect((await world.stored(first.gameId))?.publishedAt).toEqual(expect.any(Number));
  });

  test('holds a draft whose date has passed, which never becomes the earliest date', async () => {
    const world = await scheduleWorld();
    const past = await world.add('Shore Thing', 'Sandstorm', '2027-02-20');
    await world.add('Shore Thing', 'Sandstorm', '2027-03-05');
    on('2027-02-25');
    expect(await world.publish(1)).toEqual({ published: 1, heldTeamNames: [], heldPastCount: 1 });
    expect((await world.stored(past))?.status).toBe('draft');
    expect(await world.cutoff()).toBe('2027-03-05');
  });

  test('publishes nothing when the schedule changed since the count was shown', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    await world.add('Tide Pool', 'Driftline', '2027-03-01');
    expect(await refusalOf(world.publish(1))).toEqual({
      code: 'scheduleChanged',
      message: 'The schedule changed since you opened this. Check the games and publish again.',
    });
    expect((await world.list()).every(({ status }) => status === 'draft')).toBe(true);
    expect(await world.cutoff()).toBeUndefined();
  });

  test('publishes nothing when every draft is held', async () => {
    const world = await scheduleWorld();
    await world.add('Shore Thing', 'Sunburnt', '2027-03-01');
    await world.add('Shore Thing', 'Sandstorm', '2027-02-20');
    on('2027-02-25');
    expect(await world.publish(0)).toEqual({
      published: 0,
      heldTeamNames: ['Sunburnt'],
      heldPastCount: 1,
    });
    expect(await world.cutoff()).toBeUndefined();
  });

  test('waits for the season to be published', async () => {
    const world = await scheduleWorld();
    const { organizer, draftSeason: seasonId } = world;
    expect(
      await refusalOf(
        organizer.mutation(api.leagueGames.publishSchedule, { seasonId, expected: 0 }),
      ),
    ).toEqual({ code: 'seasonNotPublished', message: 'Publish the season first.' });
  });

  test('a published game takes a new team only once it is confirmed', async () => {
    const world = await scheduleWorld();
    const gameId = await world.addPublished('Shore Thing', 'Sandstorm', '2027-03-01');
    const update = (teamB: TeamName) =>
      world.organizer.mutation(api.leagueGames.update, {
        gameId,
        ...world.gameOf('Shore Thing', teamB, '2027-03-01'),
      });
    expect(await refusalOf(update('Sunburnt'))).toEqual({
      field: 'teamBId',
      code: 'teamNotConfirmed',
      message: "Sunburnt isn't confirmed yet.",
    });
    const { written } = await update('Tide Pool');
    expect(written.status).toBe('published');
    expect((await world.stored(gameId))?.teamBId).toBe(world.teams['Tide Pool']);
  });

  test('a published game stays published, and can be edited, when its team stops being confirmed', async () => {
    const world = await scheduleWorld();
    const gameId = await world.addPublished('Shore Thing', 'Sandstorm', '2027-03-01');
    await world.t.run((ctx) =>
      ctx.db.patch('teams', world.teams.Sandstorm, { confirmedAt: undefined }),
    );
    await world.organizer.mutation(api.leagueGames.update, {
      gameId,
      ...world.gameOf('Shore Thing', 'Sandstorm', '2027-03-01', '19:00'),
    });
    expect(await world.t.query(api.leagueGames.listPublic, SLUGS)).toMatchObject([
      { startTime: '19:00', teamBName: 'Sandstorm' },
    ]);
  });

  test('a delete is refused when the game was published after its row was shown', async () => {
    const world = await scheduleWorld();
    const gameId = await world.addPublished('Shore Thing', 'Sandstorm', '2027-02-20');

    expect(
      await refusalOf(
        world.organizer.mutation(api.leagueGames.remove, { gameId, shownStatus: 'draft' }),
      ),
    ).toEqual({
      code: 'changedBeforeDelete',
      message: 'This game changed, so it was not deleted.',
    });
    expect(await world.stored(gameId)).toMatchObject({ status: 'published' });
  });

  test('a published game is deleted for good', async () => {
    const world = await scheduleWorld();
    const gameId = await world.addPublished('Shore Thing', 'Sandstorm', '2027-02-20');
    const { removed } = await world.organizer.mutation(api.leagueGames.remove, {
      gameId,
      shownStatus: 'published',
    });
    expect(removed.status).toBe('published');
    expect(await world.t.query(api.leagueGames.listPublic, SLUGS)).toEqual([]);
  });
});

describe('the earliest published game date', () => {
  test('is set at publish, lowered by an earlier move, and raised by nothing', async () => {
    const world = await scheduleWorld();
    const gameId = await world.addPublished('Shore Thing', 'Sandstorm', '2027-02-20');
    expect(await world.cutoff()).toBe('2027-02-20');
    const move = (date: string) =>
      world.organizer.mutation(api.leagueGames.update, {
        gameId,
        ...world.gameOf('Shore Thing', 'Sandstorm', date),
      });
    await move('2027-03-05');
    expect(await world.cutoff()).toBe('2027-02-20');
    const moved = await move('2027-02-18');
    expect(await world.cutoff()).toBe('2027-02-18');
    await world.organizer.mutation(api.leagueGames.undoUpdate, { gameId, ...moved });
    expect(await world.cutoff()).toBe('2027-02-18');
    await world.organizer.mutation(api.leagueGames.remove, { gameId, shownStatus: 'published' });
    expect(await world.cutoff()).toBe('2027-02-18');
  });

  test('is absent with no game and with a draft alone, moved or not', async () => {
    const world = await scheduleWorld();
    expect(await world.cutoff()).toBeUndefined();
    const gameId = await world.add('Shore Thing', 'Sandstorm', '2027-02-20');
    await world.organizer.mutation(api.leagueGames.update, {
      gameId,
      ...world.gameOf('Shore Thing', 'Sandstorm', '2027-02-12'),
    });
    expect(await world.cutoff()).toBeUndefined();
  });

  test('bounds the undo of a published game, and not of a draft', async () => {
    const world = await scheduleWorld();
    const gameId = await world.addPublished('Shore Thing', 'Sandstorm', '2027-03-05');
    const undoTo = (id: Id<'leagueGames'>, status: 'draft' | 'published') => {
      const values = world.gameOf('Shore Thing', 'Sandstorm', '2027-03-05');
      return world.organizer.mutation(api.leagueGames.undoUpdate, {
        gameId: id,
        earlier: { ...values, date: '2027-02-12' },
        written: { ...values, status },
      });
    };
    await expect(undoTo(gameId, 'published')).rejects.toThrow('Not allowed');
    expect((await world.stored(gameId))?.date).toBe('2027-03-05');
    expect(await world.cutoff()).toBe('2027-03-05');

    await world.organizer.mutation(api.leagueGames.remove, { gameId, shownStatus: 'published' });
    const draft = await world.add('Shore Thing', 'Sandstorm', '2027-03-05');
    await undoTo(draft, 'draft');
    expect((await world.stored(draft))?.date).toBe('2027-02-12');
    expect(await world.cutoff()).toBe('2027-03-05');
  });
});

describe('who may build a schedule', () => {
  /** Every organizer function, with arguments an organizer of the season could send. */
  async function calls(world: ScheduleWorld, draft: boolean) {
    const seasonId = draft ? world.draftSeason : world.season;
    const [teamAId, teamBId] = draft
      ? world.draftTeams
      : [world.teams['Shore Thing'], world.teams.Sandstorm];
    const values = {
      teamAId,
      teamBId,
      date: '2027-03-01',
      startTime: '18:00',
      locationId: world.league.locationIds[0],
    };
    const { gameId } = await world.organizer.mutation(api.leagueGames.create, {
      seasonId,
      ...values,
    });
    type Caller = Pick<typeof world.t, 'query' | 'mutation'>;
    const edited = { ...values, startTime: '19:00' };
    const written = { ...edited, status: 'draft' as const };
    return [
      (who: Caller) => who.query(api.leagueGames.listForOrganizer, { seasonId }),
      (who: Caller) =>
        who.mutation(api.leagueGames.create, { seasonId, ...values, startTime: '09:00' }),
      (who: Caller) => who.mutation(api.leagueGames.update, { gameId, ...edited }),
      (who: Caller) =>
        who.mutation(api.leagueGames.undoUpdate, { gameId, earlier: values, written }),
      ...(draft
        ? []
        : [
            (who: Caller) =>
              who.mutation(api.leagueGames.publishSchedule, { seasonId, expected: 2 }),
          ]),
      (who: Caller) =>
        who.mutation(api.leagueGames.remove, {
          gameId,
          shownStatus: draft ? 'draft' : 'published',
        }),
      (who: Caller) => who.mutation(api.leagueGames.undoRemove, { seasonId, game: values }),
    ];
  }

  test.each([
    ['published', false],
    ['draft', true],
  ])('refuses everyone else on a %s season, and writes nothing', async (_name, draft) => {
    const world = await scheduleWorld();
    const organizerCalls = await calls(world, draft);
    const { as, t, player, captain, otherOrganizer, foreignAdmin } = world;
    const before = await t.run((ctx) => ctx.db.query('leagueGames').collect());
    for (const who of [player, captain, otherOrganizer, foreignAdmin] satisfies Person[]) {
      for (const call of organizerCalls) await expect(call(as(who))).rejects.toThrow('Not allowed');
    }
    for (const call of organizerCalls) await expect(call(t)).rejects.toThrow('Sign in required');
    if (draft) {
      const publish = { seasonId: world.draftSeason, expected: 0 };
      for (const who of [player, captain, otherOrganizer, foreignAdmin]) {
        await expect(as(who).mutation(api.leagueGames.publishSchedule, publish)).rejects.toThrow(
          'Not allowed',
        );
      }
      await expect(t.mutation(api.leagueGames.publishSchedule, publish)).rejects.toThrow(
        'Sign in required',
      );
    }
    expect(await t.run((ctx) => ctx.db.query('leagueGames').collect())).toEqual(before);
  });

  test.each(['admin', 'leagueOrganizer'] as const)('takes every call from the %s', async (who) => {
    const world = await scheduleWorld();
    for (const draft of [false, true]) {
      for (const call of await calls(world, draft)) {
        expect(await call(world.as(world[who]))).toBeDefined();
      }
    }
  });

  test('a team or a location from elsewhere is refused by every write', async () => {
    const world = await scheduleWorld();
    const { organizer, season: seasonId } = world;
    const game = world.gameOf('Shore Thing', 'Sandstorm', '2027-03-01');
    const gameId = await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    const strays: Partial<LeagueGameValues>[] = [
      { teamAId: world.tournamentTeam },
      { teamBId: world.otherSeasonTeam },
      { teamBId: world.foreignTeam },
      { locationId: world.foreignLocation },
    ];
    for (const stray of strays) {
      const values = { ...game, ...stray };
      const written = { ...game, status: 'draft' as const };
      for (const call of [
        organizer.mutation(api.leagueGames.create, { seasonId, ...values }),
        organizer.mutation(api.leagueGames.update, { gameId, ...values }),
        organizer.mutation(api.leagueGames.undoUpdate, { gameId, earlier: values, written }),
        organizer.mutation(api.leagueGames.undoRemove, { seasonId, game: values }),
      ]) {
        await expect(call).rejects.toThrow('Not allowed');
      }
    }
    expect(await world.stored(gameId)).toMatchObject(game);
    expect(await world.list()).toHaveLength(1);
  });
});

describe('the games of a team', () => {
  const set = (a: number, b: number) => ({ kind: 'sets' as const, sets: [{ a, b }] });

  /** Four published games of Shore Thing, the first two played, and one draft. */
  async function teamWorld() {
    const world = await scheduleWorld();
    const games = {
      first: await world.add('Shore Thing', 'Sandstorm', '2027-02-14'),
      second: await world.add('Driftline', 'Shore Thing', '2027-02-14', '19:00'),
      third: await world.add('Shore Thing', 'Tide Pool', '2027-02-21'),
      fourth: await world.add('Shore Thing', 'Driftline', '2027-02-28'),
    };
    await world.add('Sandstorm', 'Tide Pool', '2027-02-28');
    await world.publish(5);
    await world.add('Shore Thing', 'Sunburnt', '2027-03-07');
    on('2027-02-20');
    const enter = (gameId: Id<'leagueGames'>, score: ReturnType<typeof set>) =>
      world.organizer.mutation(api.leagueGames.enterResult, { gameId, score });
    await enter(games.first, set(21, 17));
    await enter(games.second, set(21, 19));
    const forTeam = (who: Pick<typeof world.t, 'query'>) =>
      who.query(api.leagueGames.forTeam, { teamId: world.teams['Shore Thing'] });
    return { ...world, games, forTeam };
  }

  test('come with no result first in date order, then with one, latest first, and no draft', async () => {
    const world = await teamWorld();
    const { sport, setsPerGame, games } = await world.forTeam(world.as(world.player));
    const { first, second, third, fourth } = world.games;
    expect({ sport, setsPerGame }).toEqual({ sport: 'beachVolleyball', setsPerGame: 1 });
    expect(games.map(({ gameId }) => gameId)).toEqual([third, fourth, second, first]);
    expect(games[0]).toEqual({
      gameId: third,
      date: '2027-02-21',
      startTime: '18:00',
      teams: [
        { teamId: world.teams['Shore Thing'], name: 'Shore Thing' },
        { teamId: world.teams['Tide Pool'], name: 'Tide Pool' },
      ],
      locationName: 'Alpha Beach',
      result: null,
    });
    expect(games[2]).toMatchObject({
      teams: [{ name: 'Driftline' }, { name: 'Shore Thing' }],
      result: { score: set(21, 19), winnerTeamId: world.teams.Driftline, forfeitTeamId: null },
    });
  });

  test('tell the captain alone what they reported, whether they can, and from when', async () => {
    const world = await teamWorld();
    on('2027-02-21');
    const { third } = world.games;
    const { reportedAt } = await world
      .as(world.captain)
      .mutation(api.leagueScoreReports.report, { gameId: third, score: set(21, 18) });
    await world
      .as(world.captains['Tide Pool'])
      .mutation(api.leagueScoreReports.report, { gameId: third, score: set(18, 21) });

    const seen = await world.forTeam(world.as(world.captain));
    expect(seen.captain).toEqual({ confirmed: true, reasons: [] });
    expect(seen.games.map(({ captain }) => captain)).toEqual([
      {
        report: { score: set(21, 18), reportedAt },
        canReport: true,
        reportFrom: '2027-02-21',
        opponentConfirmed: true,
      },
      { report: null, canReport: true, reportFrom: '2027-02-28', opponentConfirmed: true },
      { report: null, canReport: false, reportFrom: '2027-02-14', opponentConfirmed: true },
      { report: null, canReport: false, reportFrom: '2027-02-14', opponentConfirmed: true },
    ]);
    for (const who of [
      world.player,
      world.captains.Sandstorm,
      world.captains['Tide Pool'],
      world.leagueOrganizer,
      world.admin,
    ]) {
      const { games, ...team } = await world.forTeam(world.as(who));
      expect(team).not.toHaveProperty('captain');
      expect(games).toHaveLength(4);
      for (const game of games) expect(game).not.toHaveProperty('captain');
    }
  });

  test('cannot be reported while either team is not confirmed', async () => {
    const world = await teamWorld();
    const setConfirmed = (name: TeamName, confirmed: boolean) =>
      world.t.run((ctx) =>
        ctx.db.patch('teams', world.teams[name], { confirmedAt: confirmed ? 1 : undefined }),
      );
    await setConfirmed('Tide Pool', false);
    const first = await world.forTeam(world.as(world.captain));
    expect(first.games[0].captain).toMatchObject({ canReport: false, opponentConfirmed: false });
    expect(first.games[1].captain).toMatchObject({ canReport: true });

    await setConfirmed('Tide Pool', true);
    await setConfirmed('Shore Thing', false);
    const second = await world.forTeam(world.as(world.captain));
    expect(second.captain).toMatchObject({
      confirmed: false,
      reasons: [{ kind: 'players', text: 'Needs 2 more players' }, { kind: 'fees' }],
    });
    expect(second.games.some(({ captain }) => captain?.canReport)).toBe(false);
  });

  test('are kept from a visitor, someone on no team of the season, and another organization', async () => {
    const world = await teamWorld();
    const { as, t, stranger, foreignAdmin, otherOrganizer } = world;
    for (const who of [t, as(stranger), as(foreignAdmin), as(otherOrganizer)]) {
      expect(await refusalOf(world.forTeam(who))).toMatchObject({ code: 'FORBIDDEN' });
    }
    const tournamentTeam = as(world.captain).query(api.leagueGames.forTeam, {
      teamId: world.tournamentTeam,
    });
    expect(await refusalOf(tournamentTeam)).toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('the public schedule', () => {
  test('gives a signed-out visitor the published games in order, with names and no ids', async () => {
    const world = await scheduleWorld();
    await world.add('Tide Pool', 'Driftline', '2027-03-01', '19:00');
    await world.add('Shore Thing', 'Sandstorm', '2027-03-01', '18:00');
    await world.add('Shore Thing', 'Sunburnt', '2027-02-20');
    await world.publish(2);
    expect(await world.t.query(api.leagueGames.listPublic, SLUGS)).toEqual([
      {
        date: '2027-03-01',
        startTime: '18:00',
        teamAName: 'Shore Thing',
        teamBName: 'Sandstorm',
        locationName: 'Alpha Beach',
      },
      {
        date: '2027-03-01',
        startTime: '19:00',
        teamAName: 'Tide Pool',
        teamBName: 'Driftline',
        locationName: 'Alpha Beach',
      },
    ]);
  });

  test('is empty for an unknown season, a draft season or league, and drafts alone', async () => {
    const world = await scheduleWorld();
    const listPublic = (slugs: Partial<typeof SLUGS> = {}) =>
      world.t.query(api.leagueGames.listPublic, { ...SLUGS, ...slugs });
    const gameId = await world.add('Shore Thing', 'Sandstorm', '2027-03-01');
    expect(await listPublic()).toEqual([]);
    expect(await listPublic({ seasonSlug: 'no-such-season' })).toEqual([]);
    await world.publish(1);
    expect(await listPublic()).toHaveLength(1);

    const setStatus = (table: 'seasons' | 'leagues', status: 'draft' | 'published') =>
      world.t.run((ctx) =>
        table === 'seasons'
          ? ctx.db.patch('seasons', world.season, { status })
          : ctx.db.patch('leagues', world.league._id, { status }),
      );
    await setStatus('seasons', 'draft');
    expect(await listPublic()).toEqual([]);
    await setStatus('seasons', 'published');
    await setStatus('leagues', 'draft');
    expect(await listPublic()).toEqual([]);
    expect(await world.stored(gameId)).not.toBeNull();
  });
});
