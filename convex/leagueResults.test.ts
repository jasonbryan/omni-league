/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import type { Score } from './lib/sports';
import { SLUGS, on, refusalOf, scheduleWorld, type ScheduleWorld } from './scheduleWorld.setup';

const set = (a: number, b: number): Score => ({ kind: 'sets', sets: [{ a, b }] });
const DATE = '2027-02-20';
const DAY_BEFORE = '2027-02-19';

const RESULT_EXISTS = {
  code: 'resultExists',
  message: 'This game has a result already. Correct it instead.',
};
const RESULT_CHANGED = {
  code: 'resultChanged',
  message: 'Someone else changed this result first. The game shows their result now.',
};
const REPORT_CHANGED = {
  code: 'reportChanged',
  message: 'The team reported a different score first. The game shows it now.',
};
const HAS_RESULT = {
  code: 'gameHasResult',
  message: 'This game has a result. Clear the result first.',
};

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-02-10T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Shore Thing v Tide Pool, published and dated today, with the calls an organizer's page sends. */
async function playedToday(options: Parameters<typeof scheduleWorld>[0] = {}) {
  const world = await scheduleWorld(options);
  const { organizer, teams } = world;
  const gameId = await world.addPublished('Shore Thing', 'Tide Pool', DATE);
  on(DATE);
  const args = <Rest extends object>(rest: Rest, expected?: number) => ({
    gameId,
    ...rest,
    ...(expected !== undefined && { expected }),
  });
  return {
    ...world,
    gameId,
    report: (score: Score, team: 'Shore Thing' | 'Tide Pool') =>
      world.as(world.captains[team]).mutation(api.leagueScoreReports.report, { gameId, score }),
    confirm: (team: 'Shore Thing' | 'Tide Pool', expected: number) =>
      organizer.mutation(api.leagueGames.confirmResult, { gameId, teamId: teams[team], expected }),
    enter: (score: Score, expected?: number) =>
      organizer.mutation(api.leagueGames.enterResult, args({ score }, expected)),
    forfeit: (team: 'Shore Thing' | 'Tide Pool', expected?: number) =>
      organizer.mutation(
        api.leagueGames.enterForfeit,
        args({ forfeitTeamId: teams[team] }, expected),
      ),
    clear: (expected: number) =>
      organizer.mutation(api.leagueGames.clearResult, { gameId, expected }),
    result: async () => (await world.list())[0].result,
    reports: () => world.t.run((ctx) => ctx.db.query('leagueScoreReports').collect()),
    move: (date: string) =>
      organizer.mutation(api.leagueGames.update, {
        gameId,
        ...world.gameOf('Shore Thing', 'Tide Pool', date),
      }),
    setConfirmed: (team: 'Shore Thing' | 'Tide Pool', confirmed: boolean) =>
      world.t.run((ctx) =>
        ctx.db.patch('teams', teams[team], { confirmedAt: confirmed ? 1 : undefined }),
      ),
  };
}

describe('confirming a report', () => {
  test('makes its score the result, for everyone to see, and is undone', async () => {
    const world = await playedToday();
    const { reportedAt } = await world.report(set(18, 21), 'Tide Pool');
    const saved = await world.confirm('Tide Pool', reportedAt);

    expect(saved).toEqual({
      winnerName: 'Tide Pool',
      resultEnteredAt: expect.any(Number) as number,
      previous: null,
    });
    expect(await world.stored(world.gameId)).toMatchObject({
      score: set(18, 21),
      winnerTeamId: world.teams['Tide Pool'],
      resultEnteredBy: world.leagueOrganizer.userId,
    });
    expect(await world.t.query(api.leagueGames.listPublic, SLUGS)).toMatchObject([
      { score: set(18, 21), winner: 1 },
    ]);

    await world.clear(saved.resultEnteredAt!);
    expect(await world.result()).toBeNull();
    const cleared = await world.stored(world.gameId);
    for (const field of ['score', 'winnerTeamId', 'resultEnteredAt', 'resultEnteredBy']) {
      expect(cleared).not.toHaveProperty(field);
    }
    expect(await world.reports()).toHaveLength(1);
  });

  test('acts only on the report the organizer saw', async () => {
    const world = await playedToday();
    const first = await world.report(set(21, 18), 'Shore Thing');
    await world.report(set(21, 19), 'Shore Thing');
    expect(await refusalOf(world.confirm('Shore Thing', first.reportedAt))).toEqual(REPORT_CHANGED);
    expect(await refusalOf(world.confirm('Tide Pool', first.reportedAt))).toEqual(REPORT_CHANGED);
    expect(await world.result()).toBeNull();
  });

  test('is refused once the game has a result', async () => {
    const world = await playedToday();
    const { reportedAt } = await world.report(set(21, 18), 'Shore Thing');
    await world.enter(set(21, 10));
    expect(await refusalOf(world.confirm('Shore Thing', reportedAt))).toEqual(RESULT_EXISTS);
    expect(await world.result()).toMatchObject({ score: set(21, 10) });
  });
});

describe('entering, correcting, and clearing a result', () => {
  test('each write answers what it replaced, which its undo puts back', async () => {
    const world = await playedToday();
    await world.report(set(21, 18), 'Shore Thing');
    const first = await world.enter(set(21, 18));
    expect(first).toMatchObject({ winnerName: 'Shore Thing', previous: null });

    const corrected = await world.enter(set(17, 21), first.resultEnteredAt!);
    expect(corrected).toMatchObject({ winnerName: 'Tide Pool', previous: { score: set(21, 18) } });
    expect(corrected.resultEnteredAt).toBeGreaterThan(first.resultEnteredAt!);
    const restored = await world.enter(corrected.previous!.score, corrected.resultEnteredAt!);
    expect(await world.result()).toMatchObject({
      score: set(21, 18),
      winnerTeamId: world.teams['Shore Thing'],
    });

    const cleared = await world.clear(restored.resultEnteredAt!);
    expect(cleared).toEqual({
      winnerName: null,
      resultEnteredAt: null,
      previous: { score: set(21, 18) },
    });
    expect(await world.reports()).toHaveLength(1);
    await world.enter(cleared.previous!.score);
    expect(await world.result()).toMatchObject({ score: set(21, 18) });
  });

  test('a forfeit is the sport’s score for the other team, public as a side alone, and undone as a forfeit', async () => {
    const world = await playedToday();
    const forfeited = await world.forfeit('Shore Thing');
    expect(forfeited).toMatchObject({ winnerName: 'Tide Pool', previous: null });
    expect(await world.result()).toMatchObject({
      score: set(0, 21),
      winnerTeamId: world.teams['Tide Pool'],
      forfeitTeamId: world.teams['Shore Thing'],
    });
    const [shown] = await world.t.query(api.leagueGames.listPublic, SLUGS);
    expect(shown).toMatchObject({ forfeit: 0, winner: 1 });
    expect(shown).not.toHaveProperty('score');

    const corrected = await world.enter(set(21, 12), forfeited.resultEnteredAt!);
    expect(corrected.previous).toEqual({
      score: set(0, 21),
      forfeitTeamId: world.teams['Shore Thing'],
    });
    expect(await world.stored(world.gameId)).not.toHaveProperty('forfeitTeamId');
    await world.forfeit('Shore Thing', corrected.resultEnteredAt!);
    expect(await world.result()).toMatchObject({ forfeitTeamId: world.teams['Shore Thing'] });
  });

  test('a forfeit by a team that is not in the game is refused', async () => {
    const world = await playedToday();
    const { gameId, teams } = world;
    await expect(
      world.organizer.mutation(api.leagueGames.enterForfeit, {
        gameId,
        forfeitTeamId: teams.Sandstorm,
      }),
    ).rejects.toThrow('Not allowed');
  });

  test('a tie has no winner in soccer, and is refused in beach volleyball', async () => {
    const world = await playedToday();
    expect(await refusalOf(world.enter(set(21, 21)))).toMatchObject({
      code: 'invalidScore',
      field: 'set1',
    });
    await world.t.run((ctx) => ctx.db.patch('leagues', world.league._id, { sport: 'soccer' }));
    const saved = await world.enter({ kind: 'goals', a: 1, b: 1 });
    expect(saved.winnerName).toBeNull();
    expect(await world.result()).toMatchObject({ winnerTeamId: null, forfeitTeamId: null });
    const [shown] = await world.t.query(api.leagueGames.listPublic, SLUGS);
    expect(shown.score).toEqual({ kind: 'goals', a: 1, b: 1 });
    expect(shown).not.toHaveProperty('winner');
  });

  test('none overwrites a result the organizer did not see', async () => {
    const world = await playedToday();
    const seen = (await world.enter(set(21, 18))).resultEnteredAt!;
    expect(await refusalOf(world.enter(set(21, 10)))).toEqual(RESULT_EXISTS);
    expect(await refusalOf(world.forfeit('Tide Pool'))).toEqual(RESULT_EXISTS);

    // Another organizer corrects it.
    const latest = (await world.enter(set(21, 19), seen)).resultEnteredAt!;
    for (const stale of [
      () => world.enter(set(21, 10), seen),
      () => world.forfeit('Tide Pool', seen),
      () => world.clear(seen),
    ]) {
      expect(await refusalOf(stale())).toEqual(RESULT_CHANGED);
    }
    expect(await world.result()).toMatchObject({ score: set(21, 19), resultEnteredAt: latest });

    await world.clear(latest);
    expect(await refusalOf(world.clear(latest))).toEqual(RESULT_CHANGED);
    expect(await refusalOf(world.enter(set(21, 10), latest))).toEqual(RESULT_CHANGED);
  });
});

describe('a game that takes no score yet', () => {
  /** Every result an organizer can add. */
  const adds = (world: Awaited<ReturnType<typeof playedToday>>) => [
    () => world.confirm('Shore Thing', 1),
    () => world.enter(set(21, 18)),
    () => world.forfeit('Tide Pool'),
  ];

  test('is a draft, or one dated tomorrow', async () => {
    const world = await playedToday();
    on(DAY_BEFORE);
    for (const add of adds(world)) {
      expect(await refusalOf(add())).toEqual({
        code: 'notYetPlayed',
        message: 'This game is on Feb 20, 2027. Its score can be entered from that date.',
      });
    }
    await world.t.run((ctx) => ctx.db.patch('leagueGames', world.gameId, { status: 'draft' }));
    for (const day of [DAY_BEFORE, DATE]) {
      on(day);
      for (const add of adds(world)) {
        expect(await refusalOf(add())).toEqual({
          code: 'notPublished',
          message: 'This game is not published yet.',
        });
      }
    }
  });

  test.each(['Shore Thing', 'Tide Pool'] as const)(
    'has a team that is not confirmed: %s',
    async (name) => {
      const world = await playedToday();
      const { reportedAt } = await world.report(set(21, 18), 'Shore Thing');
      const { resultEnteredAt } = await world.enter(set(21, 18));
      await world.setConfirmed(name, false);
      const waiting = { code: 'teamNotConfirmed', message: `${name} isn't confirmed yet.` };
      expect(await refusalOf(world.enter(set(21, 10), resultEnteredAt!))).toEqual(waiting);

      const { previous } = await world.clear(resultEnteredAt!);
      expect(await world.result()).toBeNull();
      expect(await refusalOf(world.enter(previous!.score))).toEqual(waiting);
      expect(await refusalOf(world.confirm('Shore Thing', reportedAt))).toEqual(waiting);
      expect(await refusalOf(world.forfeit('Tide Pool'))).toEqual(waiting);

      await world.setConfirmed(name, true);
      await world.enter(previous!.score);
      expect(await world.result()).toMatchObject({ score: set(21, 18) });
    },
  );
});

describe('what a scored game keeps', () => {
  const swapTeams = (world: ScheduleWorld, gameId: Id<'leagueGames'>) => [
    { gameId, ...world.gameOf('Sandstorm', 'Tide Pool', DATE) },
    { gameId, ...world.gameOf('Tide Pool', 'Shore Thing', DATE) },
  ];

  test('its teams, each on its side, once it has a report or a result', async () => {
    const world = await playedToday();
    const { organizer, gameId } = world;
    await world.report(set(21, 18), 'Shore Thing');
    for (const values of swapTeams(world, gameId)) {
      expect(await refusalOf(organizer.mutation(api.leagueGames.update, values))).toEqual({
        field: 'teamAId',
        code: 'gameHasReports',
        message: 'This game has a score report, so its teams cannot change.',
      });
    }
    await world.enter(set(21, 18));
    for (const values of swapTeams(world, gameId)) {
      expect(await refusalOf(organizer.mutation(api.leagueGames.update, values))).toEqual({
        field: 'teamAId',
        ...HAS_RESULT,
      });
    }
  });

  test('its teams, when an undo would change them', async () => {
    const world = await playedToday();
    const { organizer, gameId } = world;
    const saved = await organizer.mutation(api.leagueGames.update, {
      gameId,
      ...world.gameOf('Shore Thing', 'Sandstorm', DATE),
    });
    await world
      .as(world.captain)
      .mutation(api.leagueScoreReports.report, { gameId, score: set(21, 18) });
    expect(
      await refusalOf(organizer.mutation(api.leagueGames.undoUpdate, { gameId, ...saved })),
    ).toMatchObject({ code: 'gameHasReports' });
    expect(await world.stored(gameId)).toMatchObject({ teamBId: world.teams.Sandstorm });
  });

  test('its place on the schedule, while it has a result', async () => {
    const world = await playedToday();
    await world.enter(set(21, 18));
    const remove = world.organizer.mutation(api.leagueGames.remove, {
      gameId: world.gameId,
      shownStatus: 'published',
    });
    expect(await refusalOf(remove)).toEqual(HAS_RESULT);
    expect(await world.stored(world.gameId)).not.toBeNull();
  });

  test('no report once it is deleted, and another game keeps its own', async () => {
    const world = await playedToday();
    const other = await world.addPublished('Sandstorm', 'Driftline', DATE);
    const { as, captains, gameId } = world;
    await world.report(set(21, 18), 'Shore Thing');
    await world.report(set(18, 21), 'Tide Pool');
    await as(captains.Sandstorm).mutation(api.leagueScoreReports.report, {
      gameId: other,
      score: set(21, 18),
    });
    await world.organizer.mutation(api.leagueGames.remove, { gameId, shownStatus: 'published' });
    expect((await world.reports()).map((report) => report.gameId)).toEqual([other]);
  });

  /** Shore Thing v Tide Pool with a stat line of Shore Thing's captain, and its result cleared since. */
  async function clearedWithStatLines() {
    const world = await playedToday({ fees: true });
    const { gameId, t, teams, captain } = world;
    const { resultEnteredAt } = await world.enter(set(21, 18));
    const statLines = () => t.run((ctx) => ctx.db.query('statLines').collect());
    const saveLine = async (id: Id<'leagueGames'>) => {
      const entry = await t.run(async (ctx) =>
        (await ctx.db.query('rosterEntries').collect()).find(
          (row) => row.teamId === teams['Shore Thing'] && row.userId === captain.userId,
        ),
      );
      await world.as(captain).mutation(api.statLines.save, {
        gameId: id,
        teamId: teams['Shore Thing'],
        lines: [{ rosterEntryId: entry!._id, values: { aces: 1 } }],
      });
    };
    await saveLine(gameId);
    return { ...world, resultEnteredAt: resultEnteredAt!, statLines, saveLine };
  }

  const HAS_STAT_LINES = {
    field: 'teamAId',
    code: 'gameHasStatLines',
    message: 'This game has stat lines, so its teams cannot change.',
  };

  test('its teams, once it has stat lines, with the result cleared and no report', async () => {
    const world = await clearedWithStatLines();
    const { organizer, gameId } = world;
    await world.clear(world.resultEnteredAt);
    for (const values of swapTeams(world, gameId)) {
      expect(await refusalOf(organizer.mutation(api.leagueGames.update, values))).toEqual(
        HAS_STAT_LINES,
      );
    }
    const { teamAId, teamBId, date, startTime, locationId, status } = (await world.stored(gameId))!;
    const undo = organizer.mutation(api.leagueGames.undoUpdate, {
      gameId,
      earlier: world.gameOf('Shore Thing', 'Sandstorm', DATE),
      written: { teamAId, teamBId, date, startTime, locationId, status },
    });
    expect(await refusalOf(undo)).toEqual(HAS_STAT_LINES);
    await world.move('2027-02-21');
    expect(await world.stored(gameId)).toMatchObject({ date: '2027-02-21' });
  });

  test('no stat line once it is deleted, and another game keeps its own', async () => {
    const world = await clearedWithStatLines();
    const other = await world.addPublished('Shore Thing', 'Sandstorm', DATE, '20:00');
    await world.organizer.mutation(api.leagueGames.enterResult, {
      gameId: other,
      score: set(21, 18),
    });
    await world.saveLine(other);
    await world.clear(world.resultEnteredAt);
    await world.organizer.mutation(api.leagueGames.remove, {
      gameId: world.gameId,
      shownStatus: 'published',
    });
    expect((await world.statLines()).map(({ gameId }) => gameId)).toEqual([other]);
  });

  test('its report and result when it moves to a later date, where only a clear is taken', async () => {
    const world = await playedToday();
    await world.report(set(21, 18), 'Shore Thing');
    const { resultEnteredAt } = await world.enter(set(21, 18));
    await world.move('2027-02-21');
    expect(await world.result()).toMatchObject({ score: set(21, 18) });
    expect(await world.reports()).toHaveLength(1);
    expect(await refusalOf(world.enter(set(21, 10), resultEnteredAt!))).toMatchObject({
      code: 'notYetPlayed',
    });
    await world.clear(resultEnteredAt!);
    expect(await world.result()).toBeNull();
  });
});

describe('who may decide a result', () => {
  /** Each organizer call on the game, the first three on a game with no result, the last on one with it. */
  const calls = (world: ScheduleWorld, gameId: Id<'leagueGames'>, teamId: Id<'teams'>) => {
    type Caller = Pick<typeof world.t, 'mutation'>;
    const score = set(21, 18);
    return [
      (who: Caller) => who.mutation(api.leagueGames.confirmResult, { gameId, teamId, expected: 1 }),
      (who: Caller) => who.mutation(api.leagueGames.enterResult, { gameId, score }),
      (who: Caller) =>
        who.mutation(api.leagueGames.enterForfeit, { gameId, forfeitTeamId: teamId }),
      (who: Caller) => who.mutation(api.leagueGames.clearResult, { gameId, expected: 1 }),
    ];
  };

  const draftSeasonGame = async (world: ScheduleWorld) => {
    const [teamAId, teamBId] = world.draftTeams;
    const { gameId } = await world.organizer.mutation(api.leagueGames.create, {
      seasonId: world.draftSeason,
      ...world.gameOf('Shore Thing', 'Tide Pool', DATE),
      teamAId,
      teamBId,
    });
    return [gameId, teamAId] as const;
  };

  test('nobody but the league’s organizers, on a game of a published or a draft season', async () => {
    const world = await playedToday();
    const targets = [
      [world.gameId, world.teams['Shore Thing']] as const,
      await draftSeasonGame(world),
    ];
    for (const target of targets) {
      for (const call of calls(world, ...target)) {
        const { as, captain, otherOrganizer, foreignAdmin } = world;
        for (const who of [captain, otherOrganizer, foreignAdmin]) {
          await expect(call(as(who))).rejects.toThrow('Not allowed');
        }
        await expect(call(world.t)).rejects.toThrow('Sign in required');
      }
    }
    expect(await world.result()).toBeNull();
  });

  test.each(['admin', 'leagueOrganizer'] as const)('the %s may', async (name) => {
    const world = await playedToday();
    const { gameId, teams } = world;
    const who = world.as(world[name]);
    const { reportedAt: expected } = await world.report(set(21, 18), 'Shore Thing');
    const teamId = teams['Shore Thing'];
    const first = await who.mutation(api.leagueGames.confirmResult, { gameId, teamId, expected });
    const second = await who.mutation(api.leagueGames.enterResult, {
      gameId,
      score: set(21, 10),
      expected: first.resultEnteredAt!,
    });
    const third = await who.mutation(api.leagueGames.enterForfeit, {
      gameId,
      forfeitTeamId: teamId,
      expected: second.resultEnteredAt!,
    });
    await who.mutation(api.leagueGames.clearResult, { gameId, expected: third.resultEnteredAt! });
    expect(await world.result()).toBeNull();
  });
});

describe('a season of three sets', () => {
  const sets = (...scores: [number, number][]): Score => ({
    kind: 'sets',
    sets: scores.map(([a, b]) => ({ a, b })),
  });
  const SECOND_SET_MISSING = {
    code: 'invalidScore',
    field: 'set2',
    message: 'Enter the score of set 2.',
  };

  async function bestOfThree() {
    const world = await playedToday();
    await world.organizer.mutation(api.seasons.setSetsPerGame, {
      seasonId: world.season,
      setsPerGame: 3,
      expected: 1,
    });
    return world;
  }

  test('takes a result of two or three sets, not of one', async () => {
    const world = await bestOfThree();
    expect(await refusalOf(world.enter(sets([21, 18])))).toEqual(SECOND_SET_MISSING);
    const score = sets([21, 18], [18, 21], [15, 10]);
    await world.enter(score);
    expect(await world.result()).toMatchObject({ score, winnerTeamId: world.teams['Shore Thing'] });
  });

  test('stores a forfeit as two sets', async () => {
    const world = await bestOfThree();
    await world.forfeit('Shore Thing');
    expect(await world.result()).toMatchObject({
      score: sets([0, 21], [0, 21]),
      winnerTeamId: world.teams['Tide Pool'],
    });
  });

  test('confirms a report of three sets', async () => {
    const world = await bestOfThree();
    const score = sets([21, 18], [18, 21], [15, 10]);
    const { reportedAt } = await world.report(score, 'Shore Thing');
    await world.confirm('Shore Thing', reportedAt);
    expect(await world.result()).toMatchObject({ score });
  });
});
