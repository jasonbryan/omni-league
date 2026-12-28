/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { SETS_PER_GAME_MESSAGES, type Sport } from './lib/sports';
import { SLUGS, on, refusalOf, scheduleWorld, type ScheduleWorld } from './scheduleWorld.setup';

const DATE = '2027-02-20';
const set = (a: number, b: number) => ({ kind: 'sets' as const, sets: [{ a, b }] });
const threeSets = {
  kind: 'sets' as const,
  sets: [
    { a: 21, b: 18 },
    { a: 18, b: 21 },
    { a: 15, b: 10 },
  ],
};

const refused = (code: keyof typeof SETS_PER_GAME_MESSAGES) => ({
  code,
  message: SETS_PER_GAME_MESSAGES[code],
});

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-02-10T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

async function seasonWorld() {
  const world = await scheduleWorld();
  const save = (
    setsPerGame: 1 | 3,
    expected: 1 | 3,
    seasonId: Id<'seasons'> = world.season,
    who: Pick<typeof world.t, 'mutation'> = world.organizer,
  ) => who.mutation(api.seasons.setSetsPerGame, { seasonId, setsPerGame, expected });
  const view = async () => (await world.organizer.query(api.seasons.getOrganizerView, SLUGS))!;
  const chosen = async () =>
    (await world.t.run((ctx) => ctx.db.get('seasons', world.season)))!.setsPerGame;
  return { ...world, save, view, chosen };
}

async function playedToday(world: ScheduleWorld) {
  const gameId = await world.addPublished('Shore Thing', 'Tide Pool', DATE);
  on(DATE);
  return gameId;
}

const report = (world: ScheduleWorld, gameId: Id<'leagueGames'>, score = set(21, 18)) =>
  world
    .as(world.captains['Shore Thing'])
    .mutation(api.leagueScoreReports.report, { gameId, score });

const enter = (world: ScheduleWorld, gameId: Id<'leagueGames'>) =>
  world.organizer.mutation(api.leagueGames.enterResult, { gameId, score: set(21, 18) });

describe('choosing a season’s sets per game', () => {
  test('saves the choice, and Undo puts the earlier one back', async () => {
    const world = await seasonWorld();
    expect(await world.view()).toMatchObject({ setsPerGame: 1, setsPerGameLocked: false });

    const { previous } = await world.save(3, 1);
    expect(previous).toBe(1);
    expect(await world.chosen()).toBe(3);
    expect(await world.view()).toMatchObject({ setsPerGame: 3, setsPerGameLocked: false });

    expect(await world.save(previous, 3)).toEqual({ previous: 3 });
    expect(await world.view()).toMatchObject({ setsPerGame: 1 });
  });

  test('refuses a value another organizer has changed since the page showed it', async () => {
    const world = await seasonWorld();
    await world.save(3, 1);
    expect(await refusalOf(world.save(3, 1))).toEqual(refused('setsPerGameChanged'));
    expect(await refusalOf(world.save(1, 1))).toEqual(refused('setsPerGameChanged'));
    expect(await world.chosen()).toBe(3);
  });

  test('is locked by one score report, and an Undo sent after it is refused', async () => {
    const world = await seasonWorld();
    const gameId = await playedToday(world);
    const { previous } = await world.save(3, 1);
    await report(world, gameId, threeSets);
    expect(await world.view()).toMatchObject({ setsPerGame: 3, setsPerGameLocked: true });
    expect(await refusalOf(world.save(previous, 3))).toEqual(refused('setsPerGameLocked'));
    expect(await world.chosen()).toBe(3);
  });

  test('is locked by one game with a result and no report', async () => {
    const world = await seasonWorld();
    await enter(world, await playedToday(world));
    expect(await world.view()).toMatchObject({ setsPerGameLocked: true });
    expect(await refusalOf(world.save(3, 1))).toEqual(refused('setsPerGameLocked'));
  });

  test('unlocks when the only result of a season with no report is cleared', async () => {
    const world = await seasonWorld();
    const gameId = await playedToday(world);
    const { resultEnteredAt } = await enter(world, gameId);
    await world.organizer.mutation(api.leagueGames.clearResult, {
      gameId,
      expected: resultEnteredAt!,
    });
    expect(await world.view()).toMatchObject({ setsPerGameLocked: false });
    await world.save(3, 1);
    expect(await world.chosen()).toBe(3);
  });

  test.each(['soccer', 'softball'] satisfies Sport[])(
    'is not chosen for %s, whose view has no sets',
    async (sport) => {
      const world = await seasonWorld();
      await world.t.run((ctx) => ctx.db.patch('leagues', world.league._id, { sport }));
      expect(await refusalOf(world.save(3, 1))).toEqual(refused('setsPerGameNotChosen'));
      expect(await world.chosen()).toBeUndefined();
      const view = await world.view();
      expect(view).not.toHaveProperty('setsPerGame');
      expect(view).not.toHaveProperty('setsPerGameLocked');
    },
  );

  test('is refused to everyone but the league’s organizers, on a published and on a draft season', async () => {
    const world = await seasonWorld();
    const { as, captain, otherOrganizer, foreignAdmin } = world;
    for (const seasonId of [world.season, world.draftSeason]) {
      for (const who of [captain, otherOrganizer, foreignAdmin]) {
        await expect(world.save(3, 1, seasonId, as(who))).rejects.toThrow('Not allowed');
      }
      await expect(world.save(3, 1, seasonId, world.t)).rejects.toThrow('Sign in required');
    }
    expect(await world.chosen()).toBeUndefined();
  });

  test.each(['admin', 'leagueOrganizer'] as const)('the %s may', async (name) => {
    const world = await seasonWorld();
    for (const seasonId of [world.season, world.draftSeason]) {
      expect(await world.save(3, 1, seasonId, world.as(world[name]))).toEqual({ previous: 1 });
    }
  });
});
