/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { insertDraftGame, publishGames } from './lib/leagueGameWrites';
import { insertTeamWithCaptain } from './lib/rosterWrites';
import type { Score, Sport } from './lib/sports';
import {
  accept,
  checkoutEvent,
  deliver,
  inviteTo,
  paymentWorld,
  removeFromTeam,
  rosteredEntry,
  stubPaymentEnv,
  NOW,
  type PaymentWorld,
} from './paymentWorld.setup';
import { SLUGS, on, refusalOf, scheduleWorld, type ScheduleWorld } from './scheduleWorld.setup';

const set = (a: number, b: number): Score => ({ kind: 'sets', sets: [{ a, b }] });

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-02-10T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const rows = ({ t }: Pick<ScheduleWorld, 't'>) =>
  t.run((ctx) => ctx.db.query('leagueScoreReports').collect());

/** Shore Thing v Tide Pool, published and dated today. */
async function playedToday() {
  const world = await scheduleWorld();
  const gameId = await world.addPublished('Shore Thing', 'Tide Pool', '2027-02-20');
  on('2027-02-20');
  const report = (score: Score, team: 'Shore Thing' | 'Tide Pool' = 'Shore Thing') =>
    world.as(world.captains[team]).mutation(api.leagueScoreReports.report, { gameId, score });
  const setConfirmed = (team: 'Shore Thing' | 'Tide Pool', confirmed: boolean) =>
    world.t.run((ctx) =>
      ctx.db.patch('teams', world.teams[team], { confirmedAt: confirmed ? 1 : undefined }),
    );
  return { ...world, gameId, report, setConfirmed };
}

describe('reporting a score', () => {
  test('is saved for the captain’s own team, seen by the organizer, and not public', async () => {
    const world = await playedToday();
    const { reportedAt } = await world.report(set(21, 18));

    expect(await rows(world)).toMatchObject([
      {
        organizationId: world.a,
        seasonId: world.season,
        gameId: world.gameId,
        teamId: world.teams['Shore Thing'],
        reportedByUserId: world.captain.userId,
        score: set(21, 18),
        reportedAt,
      },
    ]);
    expect(await world.list()).toMatchObject([
      {
        result: null,
        reports: [{ teamId: world.teams['Shore Thing'], score: set(21, 18), reportedAt }],
      },
    ]);
    const [shown] = await world.t.query(api.leagueGames.listPublic, SLUGS);
    expect(Object.keys(shown).sort()).toEqual([
      'date',
      'locationName',
      'startTime',
      'teamAName',
      'teamBName',
    ]);
  });

  test('replaces the team’s earlier report with a later time, beside the other team’s own', async () => {
    const world = await playedToday();
    const first = await world.report(set(21, 18));
    const second = await world.report(set(21, 19));
    expect(second.reportedAt).toBeGreaterThan(first.reportedAt);
    await world.report(set(19, 21), 'Tide Pool');

    expect(await rows(world)).toHaveLength(2);
    expect((await world.list())[0].reports).toMatchObject([
      { teamId: world.teams['Shore Thing'], score: set(21, 19) },
      { teamId: world.teams['Tide Pool'], score: set(19, 21) },
    ]);
  });

  test('waits for the game’s date', async () => {
    const world = await playedToday();
    on('2027-02-19');
    expect(await refusalOf(world.report(set(21, 18)))).toEqual({
      code: 'notYetPlayed',
      message: 'This game is on Feb 20, 2027. Its score can be entered from that date.',
    });
    expect(await rows(world)).toEqual([]);
  });

  test('is refused for a draft game', async () => {
    const world = await scheduleWorld();
    const gameId = await world.add('Shore Thing', 'Tide Pool', '2027-02-10');
    const report = world
      .as(world.captain)
      .mutation(api.leagueScoreReports.report, { gameId, score: set(21, 18) });
    expect(await refusalOf(report)).toEqual({
      code: 'notPublished',
      message: 'This game is not published yet.',
    });
  });

  test('is refused once the game has a result', async () => {
    const world = await playedToday();
    await world.organizer.mutation(api.leagueGames.enterResult, {
      gameId: world.gameId,
      score: set(21, 18),
    });
    expect(await refusalOf(world.report(set(21, 18)))).toEqual({
      code: 'reportsClosed',
      message: 'This game has a result, so it takes no more score reports.',
    });
  });

  test('takes a season’s game alone', async () => {
    const world = await playedToday();
    const tournamentGame = await world.t.run((ctx) =>
      ctx.db.insert('tournamentGames', {
        tournamentId: world.gulf,
        stage: 'bracket',
        round: 1,
        slot: 1,
        teamIds: [null, null],
      }),
    );
    const gameId = tournamentGame as unknown as Id<'leagueGames'>;
    await expect(
      world
        .as(world.captain)
        .mutation(api.leagueScoreReports.report, { gameId, score: set(21, 18) }),
    ).rejects.toThrow('Validator error');
  });

  test.each([
    ['soccer', { kind: 'goals', a: 1, b: 1 }],
    ['softball', { kind: 'runs', a: 4, b: 4 }],
  ] satisfies [Sport, Score][])('takes a tie in %s', async (sport, score) => {
    const world = await playedToday();
    await world.t.run((ctx) => ctx.db.patch('leagues', world.league._id, { sport }));
    await world.report(score);
    expect(await rows(world)).toMatchObject([{ score }]);
  });

  test('refuses a tie in beach volleyball, under its set', async () => {
    const world = await playedToday();
    expect(await refusalOf(world.report(set(21, 21)))).toEqual({
      code: 'invalidScore',
      field: 'set1',
      message: 'Set 1 is tied. A set needs a winner.',
    });
  });

  test('is refused to everyone but the captains of the game', async () => {
    const world = await playedToday();
    const { as, t, gameId } = world;
    const args = { gameId, score: set(21, 18) };
    for (const who of [world.player, world.captains.Sandstorm, world.leagueOrganizer, world.admin])
      await expect(as(who).mutation(api.leagueScoreReports.report, args)).rejects.toThrow(
        'Not allowed',
      );
    await expect(t.mutation(api.leagueScoreReports.report, args)).rejects.toThrow(
      'Sign in required',
    );
    expect(await rows(world)).toEqual([]);
  });
});

describe('a team that is not confirmed', () => {
  test('refuses its captain, then the other captain, and takes a report again once confirmed', async () => {
    const world = await playedToday();
    await world.setConfirmed('Tide Pool', false);
    expect(await refusalOf(world.report(set(21, 18)))).toEqual({
      code: 'opponentNotConfirmed',
      message: 'Scores can be reported once Tide Pool is confirmed.',
    });
    expect(await refusalOf(world.report(set(21, 18), 'Tide Pool'))).toEqual({
      code: 'teamNotConfirmed',
      message: 'Scores can be reported once Tide Pool is confirmed.',
    });
    await world.setConfirmed('Shore Thing', false);
    expect(await refusalOf(world.report(set(21, 18)))).toMatchObject({
      code: 'teamNotConfirmed',
      message: 'Scores can be reported once Shore Thing is confirmed.',
    });

    await world.setConfirmed('Shore Thing', true);
    await world.setConfirmed('Tide Pool', true);
    await world.report(set(21, 18));
    expect(await rows(world)).toHaveLength(1);
  });

  /** Sand Sharks, whose paid team payment carried 4 entries, dated to play Tide Pool the day a fifth player joins. */
  async function lateAddition() {
    vi.setSystemTime(NOW);
    stubPaymentEnv();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const world = await paymentWorld({
      teamPriceCents: 40_000,
      playerPriceCents: 6_000,
      minimumRosterSize: 4,
      rostered: 4,
    });
    await world.start();
    await pay(world);
    await payPlayerPrices(world);
    const gameId = await world.t.run(async (ctx) => {
      const season = (await ctx.db.get('seasons', world.season))!;
      const opponent = await insertTeamWithCaptain(ctx, season, {
        name: 'Tide Pool',
        captainUserId: world.rival.userId,
      });
      await ctx.db.patch('teams', opponent, { confirmedAt: 1 });
      const league = (await ctx.db.get('leagues', season.leagueId))!;
      const date = '2030-05-20';
      const id = await insertDraftGame(ctx, season, {
        teamAId: world.teamId,
        teamBId: opponent,
        date,
        startTime: '18:00',
        locationId: league.locationIds[0],
      });
      await publishGames(ctx, season._id, [{ gameId: id, date }]);
      return id;
    });
    const team = () => world.t.run((ctx) => ctx.db.get('teams', world.teamId));
    expect((await team())?.confirmedAt).toBeDefined();
    await accept(world, world.player, await inviteTo(world, world.player));
    const report = () =>
      world
        .as(world.captain)
        .mutation(api.leagueScoreReports.report, { gameId, score: set(21, 18) });
    return { world, report };
  }

  /** Every player's own $60.00, which the team payment does not cover. */
  const payPlayerPrices = async (world: PaymentWorld) => {
    const players = await world.t.run(async (ctx) => {
      const entries = await ctx.db.query('rosterEntries').collect();
      return Promise.all(
        entries.map(async ({ _id, userId }) => ({
          entryId: _id,
          user: (await ctx.db.get('users', userId))!,
        })),
      );
    });
    for (const { entryId, user } of players) {
      await world.startPlayer(user, entryId);
      await pay(world);
    }
  };

  const pay = async (world: PaymentWorld) =>
    deliver(world, checkoutEvent((await world.payments()).at(-1)!, 'completed'));

  test('is one with an unpaid late addition, whose captain reads what is due', async () => {
    const { world, report } = await lateAddition();
    expect(await refusalOf(report())).toEqual({
      code: 'teamNotConfirmed',
      message: 'Scores can be reported once Sand Sharks is confirmed.',
    });
    const { captain, games } = await world
      .as(world.captain)
      .query(api.leagueGames.forTeam, { teamId: world.teamId });
    expect(captain).toMatchObject({
      confirmed: false,
      reasons: [{ text: 'Fee due for 1 player' }],
    });
    expect(games[0].captain?.canReport).toBe(false);
  });

  test.each([
    ['is removed', (world: PaymentWorld) => removeFromTeam(world, world.player)],
    [
      'has paid',
      async (world: PaymentWorld) => {
        await world.startPlayer(world.player, (await rosteredEntry(world, world.player))._id);
        await pay(world);
      },
    ],
  ])('reports again once the late addition %s', async (_name, settle) => {
    const { world, report } = await lateAddition();
    await settle(world);
    await report();
    expect(await rows(world)).toHaveLength(1);
  });
});

describe('reporting a score in a season of three sets', () => {
  const sets = (...scores: [number, number][]): Score => ({
    kind: 'sets',
    sets: scores.map(([a, b]) => ({ a, b })),
  });

  test('refuses one set, takes three, and gives the captain’s form the season’s sets', async () => {
    const world = await playedToday();
    await world.organizer.mutation(api.seasons.setSetsPerGame, {
      seasonId: world.season,
      setsPerGame: 3,
      expected: 1,
    });
    const teamId = world.teams['Shore Thing'];
    const seen = () => world.as(world.captain).query(api.leagueGames.forTeam, { teamId });
    expect(await seen()).toMatchObject({ setsPerGame: 3 });

    expect(await refusalOf(world.report(sets([21, 18])))).toEqual({
      code: 'invalidScore',
      field: 'set2',
      message: 'Enter the score of set 2.',
    });
    expect(await rows(world)).toEqual([]);
    const score = sets([21, 18], [18, 21], [15, 10]);
    await world.report(score);
    expect(await rows(world)).toMatchObject([{ score }]);
  });
});
