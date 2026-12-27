/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { addRosterEntry, insertTournamentTeamWithCaptain } from './lib/rosterWrites';
import { gameHasResult } from './lib/tournamentBracket';
import {
  checkoutEvent,
  deliver,
  paymentWorld,
  setMaxTeams,
  stubPaymentEnv,
} from './paymentWorld.setup';
import { TOURNAMENT_SLUGS } from './tournamentWorld.setup';

/** The day after the Gulf Coast Beach Open's registration deadline, 2030-05-20. */
const AFTER_DEADLINE = Date.parse('2030-05-21T12:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ now: AFTER_DEADLINE });
  stubPaymentEnv();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const refusalOf = (failure: unknown) =>
  failure instanceof ConvexError ? (failure.data as Record<string, unknown>) : failure;

const TEAM_PRICE = { teamPriceCents: 8_000 } as const;
const PLAYER_PRICE = { teamPriceCents: null, playerPriceCents: 4_000 } as const;

interface Options {
  /** Sand Sharks and the teams from "Team 2" up. */
  teamCount: number;
  structure?: 'bracket' | 'pools';
  prices?: typeof TEAM_PRICE | typeof PLAYER_PRICE;
}

type World = Awaited<ReturnType<typeof world>>;

/** Teams of two in registration order, each with every price due. */
async function world({ teamCount, structure = 'pools', prices = TEAM_PRICE }: Options) {
  const base = await paymentWorld({ parent: 'tournament', ...prices, rostered: 2 });
  await setMaxTeams(base, 16);
  const others = await base.t.run(async (ctx) => {
    await ctx.db.patch('tournaments', base.gulf, { structure });
    const person = (name: string) =>
      ctx.db.insert('users', { authUserId: `auth-${name}`, name, adultConfirmedAt: 1 });
    const ids: Id<'teams'>[] = [];
    for (let number = 2; number <= teamCount; number++) {
      const captainUserId = await person(`captain-${number}`);
      const teamId = await insertTournamentTeamWithCaptain(
        ctx,
        (await ctx.db.get('tournaments', base.gulf))!,
        { name: `Team ${number}`, captainUserId },
      );
      await addRosterEntry(ctx, (await ctx.db.get('teams', teamId))!, {
        userId: await person(`partner-${number}`),
        source: 'invite',
        addedByUserId: captainUserId,
      });
      ids.push(teamId);
    }
    return ids;
  });
  return { ...base, sharks: base.teamId, teamIds: [base.teamId, ...others], prices };
}

const admin = (w: World) => w.as(w.admin);

/** The organizer marks every price of the team that is still due paid offline. */
async function confirm(w: World, teamId: Id<'teams'>) {
  if (w.prices.teamPriceCents !== null) {
    await admin(w).mutation(api.payments.markOffline, { teamId });
    return;
  }
  const { roster } = (await admin(w).query(api.teams.getForMember, { teamId }))!;
  for (const { rosterEntryId, viewerCanMarkOffline } of roster) {
    if (viewerCanMarkOffline) await admin(w).mutation(api.payments.markOffline, { rosterEntryId });
  }
}

/** Every team confirmed, in a tournament with a player price, so a late addition can leave one unpaid. */
async function confirmedWorld(options: Omit<Options, 'prices'>) {
  const w = await world({ ...options, prices: PLAYER_PRICE });
  for (const teamId of w.teamIds) await confirm(w, teamId);
  return w;
}

/** A player joins Sand Sharks and does not pay, so the team stops being confirmed. */
const joinUnpaid = (w: World) => w.join(w.player);

const split = (w: World, poolCount = 2) =>
  admin(w).mutation(api.tournamentGames.splitPools, { tournamentId: w.gulf, poolCount });
const createPoolGames = (w: World, replace?: true) =>
  admin(w).mutation(api.tournamentGames.createPoolGames, {
    tournamentId: w.gulf,
    ...(replace && { replace }),
  });
const createBracket = (w: World, replace?: true) =>
  admin(w).mutation(api.tournamentGames.createBracket, {
    tournamentId: w.gulf,
    ...(replace && { replace }),
  });
const setup = async (w: World) =>
  (await admin(w).query(api.tournamentGames.getSetup, TOURNAMENT_SLUGS))!;
const pools = async (w: World) =>
  (await admin(w).query(api.tournamentGames.getPools, TOURNAMENT_SLUGS))!;
const poolBracket = async (w: World) =>
  (await admin(w).query(api.tournamentGames.getPoolBracket, TOURNAMENT_SLUGS))!;
const publicPage = async (w: World) =>
  (await w.t.query(api.tournaments.getPublicPage, TOURNAMENT_SLUGS))!;

const stored = (w: World) =>
  w.t.run(async (ctx) => ({
    games: await ctx.db.query('tournamentGames').collect(),
    teams: await ctx.db.query('teams').collect(),
    tournaments: await ctx.db.query('tournaments').collect(),
  }));
const games = async (w: World) => (await stored(w)).games;
const teamsInGames = async (w: World) => (await games(w)).flatMap((game) => game.teamIds);
const teamRow = async (w: World, teamId = w.sharks) =>
  (await stored(w)).teams.find(({ _id }) => _id === teamId)!;

/** Sand Sharks are seed 1 of 8, so they are in Pool A with Team 4, Team 5, and Team 8. */
async function playingPools(poolCount = 2, teamCount = 8) {
  const w = await confirmedWorld({ teamCount });
  await split(w, poolCount);
  await createPoolGames(w);
  return w;
}

/** The team registered first wins every game that has no result yet. */
async function playEveryGame(w: World) {
  for (const game of await games(w)) {
    if (gameHasResult(game)) continue;
    const [first, second] = game.teamIds.map((teamId) => w.teamIds.indexOf(teamId!));
    await admin(w).mutation(api.tournamentGames.enterResult, {
      gameId: game._id,
      score: { kind: 'sets', sets: [first < second ? { a: 21, b: 15 } : { a: 15, b: 21 }] },
    });
  }
}

describe('a team whose price is due', () => {
  test.each(['bracket', 'pools'] as const)(
    'is counted and not seeded with a full roster, and is a seed once it is marked or pays (%s)',
    async (structure) => {
      const w = await world({ teamCount: 3, structure });
      const shown = async () => {
        const { seeds, unconfirmedCount } = structure === 'pools' ? await pools(w) : await setup(w);
        return [seeds.map(({ name }) => name), unconfirmedCount];
      };
      expect(await shown()).toEqual([[], 3]);

      await confirm(w, w.teamIds[1]);
      expect(await shown()).toEqual([['Team 2'], 2]);

      await w.start();
      expect(await shown()).toEqual([['Team 2'], 2]);
      await deliver(w, checkoutEvent(await w.onlyPayment(), 'completed'));
      expect(await shown()).toEqual([['Sand Sharks', 'Team 2'], 1]);
    },
  );

  test('is in no bracket game, first time or again', async () => {
    const w = await world({ teamCount: 4, structure: 'bracket' });
    for (const teamId of w.teamIds.slice(1)) await confirm(w, teamId);

    await createBracket(w);
    expect(await teamsInGames(w)).toEqual(expect.arrayContaining(w.teamIds.slice(1)));
    expect(await teamsInGames(w)).not.toContain(w.sharks);
    await createBracket(w, true);
    expect(await teamsInGames(w)).not.toContain(w.sharks);

    await confirm(w, w.sharks);
    await createBracket(w, true);
    expect(await teamsInGames(w)).toContain(w.sharks);
  });

  test('is in no pool and no pool game', async () => {
    const w = await world({ teamCount: 7 });
    for (const teamId of w.teamIds.slice(1)) await confirm(w, teamId);

    expect(await split(w)).toMatchObject({ teamCount: 6 });
    await createPoolGames(w);

    expect(await teamsInGames(w)).not.toContain(w.sharks);
    expect(await pools(w)).toMatchObject({ unconfirmedCount: 1, unassigned: [] });
    expect((await teamRow(w)).pool).toBeUndefined();
  });

  test('does not count toward the two teams a bracket needs', async () => {
    const w = await world({ teamCount: 4, structure: 'bracket' });
    await confirm(w, w.teamIds[1]);
    const before = await stored(w);
    expect(await createBracket(w).catch(refusalOf)).toMatchObject({ code: 'tooFewTeams' });
    expect(await stored(w)).toEqual(before);
  });

  test('has no seed to move', async () => {
    const w = await world({ teamCount: 3, structure: 'bracket' });
    for (const teamId of w.teamIds.slice(1)) await confirm(w, teamId);
    expect(
      await admin(w)
        .mutation(api.tournamentGames.moveSeed, {
          ...{ tournamentId: w.gulf, teamId: w.sharks, direction: 'down' },
        })
        .catch(refusalOf),
    ).toMatchObject({ code: 'notSeeded' });
  });
});

describe('a team in a created pool game that stops being confirmed', () => {
  test('keeps its games, results, and standing, for the organizer and the public', async () => {
    const w = await playingPools();
    await playEveryGame(w);
    const before = { pools: await pools(w), page: await publicPage(w), stored: await games(w) };
    expect(before.page.pools![0].standings[0]).toMatchObject({ place: 1, name: 'Sand Sharks' });

    await joinUnpaid(w);

    expect((await teamRow(w)).confirmedAt).toBeUndefined();
    const after = await pools(w);
    expect(after.gamesCurrent).toBe(true);
    expect(after.pools.map(({ games: played }) => played)).toEqual(
      before.pools.pools.map(({ games: played }) => played),
    );
    expect(after.pools[0].teams.map(({ name, notConfirmed }) => [name, notConfirmed])).toEqual([
      ['Sand Sharks', true],
      ['Team 4', undefined],
      ['Team 5', undefined],
      ['Team 8', undefined],
    ]);
    expect(after).toMatchObject({ confirmedCount: 7, unconfirmedCount: 0 });
    expect(after.seeds.map(({ name }) => name)).not.toContain('Sand Sharks');
    // The public learns nothing of the team's fees.
    expect(await publicPage(w)).toEqual(before.page);
    expect(await games(w)).toEqual(before.stored);
  });

  test('stays when every team of the tournament stops being confirmed', async () => {
    const w = await playingPools();
    await playEveryGame(w);
    const standings = (await publicPage(w)).pools;
    await w.t.run(async (ctx) => {
      for (const teamId of w.teamIds) {
        await ctx.db.patch('teams', teamId, { confirmedAt: undefined, unpaidEntryCount: 1 });
      }
    });
    expect((await publicPage(w)).pools).toEqual(standings);
    expect(await pools(w)).toMatchObject({ confirmedCount: 0, gamesCurrent: true });
    expect((await poolBracket(w)).ranked).toHaveLength(8);
  });

  test('takes the results still to be entered', async () => {
    const w = await playingPools();
    await joinUnpaid(w);
    await playEveryGame(w);
    expect((await pools(w)).pools.flatMap(({ games: played }) => played)).toSatisfy(
      (played: { result: unknown }[]) => played.every(({ result }) => result !== null),
    );
  });

  test('is left out when the games are made again, and is in no pool once it is confirmed again', async () => {
    const w = await playingPools();
    await joinUnpaid(w);

    expect(await createPoolGames(w, true)).toEqual({ gameCount: 3 + 6, replaced: true });

    expect(await teamsInGames(w)).not.toContain(w.sharks);
    expect(await pools(w)).toMatchObject({ unconfirmedCount: 1, gamesCurrent: true });
    expect((await teamRow(w)).pool).toBeUndefined();
    await confirm(w, w.sharks);
    const again = await pools(w);
    expect(again.unassigned.map(({ name }) => name)).toEqual(['Sand Sharks']);
    expect(again.gamesCurrent).toBe(false);
  });

  test('leaves a pool of three too small to make the games again, and changes nothing', async () => {
    const w = await playingPools(2, 6);
    await joinUnpaid(w);
    const before = await stored(w);
    expect(await createPoolGames(w, true).catch(refusalOf)).toMatchObject({ code: 'poolSize' });
    expect(await stored(w)).toEqual(before);
  });

  test('cannot move to another pool, and nothing is written', async () => {
    const w = await playingPools();
    await joinUnpaid(w);
    const before = await stored(w);
    const move = (teamId: Id<'teams'>) =>
      admin(w)
        .mutation(api.tournamentGames.movePoolTeam, { tournamentId: w.gulf, teamId, pool: 'B' })
        .catch(refusalOf);
    expect(await move(w.sharks)).toEqual({
      code: 'notConfirmed',
      message: "Sand Sharks isn't confirmed, so it can't move to another pool.",
    });
    // Three confirmed teams are left in the pool, so none of them can leave it.
    expect(await move(w.teamIds[3])).toMatchObject({ code: 'poolSize' });
    expect(await stored(w)).toEqual(before);
  });

  describe('when the teams are split again', () => {
    test('keeps its standing when it is paid for after the results', async () => {
      const w = await playingPools();
      const last = w.teamIds[7];
      await w.t.run(async (ctx) => {
        const userId = await ctx.db.insert('users', {
          authUserId: 'auth-late',
          name: 'Late',
          adultConfirmedAt: 1,
        });
        await addRosterEntry(ctx, (await ctx.db.get('teams', last))!, {
          userId,
          source: 'invite',
          addedByUserId: userId,
        });
      });
      await split(w);
      await playEveryGame(w);
      const before = (await publicPage(w)).pools;
      await confirm(w, last);

      expect((await publicPage(w)).pools).toEqual(before);
      expect(await pools(w)).toMatchObject({ gamesCurrent: true, unassigned: [] });
      expect((await poolBracket(w)).ranked).toHaveLength(8);
    });

    test('has its pool back after Undo, and plays on in it once it is confirmed again', async () => {
      const w = await playingPools();
      await joinUnpaid(w);
      const { undo } = await split(w);
      expect((await teamRow(w)).pool).toBeUndefined();

      await undoSplit(w, undo);

      expect((await teamRow(w)).pool).toBe('A');
      await confirm(w, w.sharks);
      const after = await pools(w);
      expect(after.pools[0].teams.map(({ name }) => name)).toContain('Sand Sharks');
      expect(after).toMatchObject({ gamesCurrent: true, unassigned: [] });
    });

    test('counts in the size of its pool, so a pool of three comes back', async () => {
      const w = await playingPools(2, 7);
      await joinUnpaid(w);
      const { undo } = await split(w);
      await undoSplit(w, undo);
      const { pools: restored } = await pools(w);
      expect(restored.map(({ teams }) => teams.length)).toEqual([3, 4]);
      expect((await teamRow(w)).pool).toBe('A');
    });

    test('is given no pool but the one its games are in', async () => {
      const w = await playingPools();
      await joinUnpaid(w);
      const { undo } = await split(w);
      const forged = {
        ...undo,
        earlier: undo.earlier.map((change) =>
          change.teamId === w.sharks ? { ...change, pool: 'B' as const } : change,
        ),
      };
      await undoSplit(w, forged).catch(refusalOf);
      expect((await teamRow(w)).pool).toBeUndefined();
    });

    test('loses the pool of the split Undo takes back when it is in no game', async () => {
      const w = await confirmedWorld({ teamCount: 8 });
      const { undo } = await split(w);
      await joinUnpaid(w);
      await undoSplit(w, undo);
      expect((await stored(w)).teams.map(({ pool }) => pool)).toEqual(Array(8).fill(undefined));
    });
  });

  describe('when the bracket is made from the pools', () => {
    const advance = async (w: World, seedOrder?: Id<'teams'>[]) =>
      admin(w)
        .mutation(api.tournamentGames.createBracketFromPools, {
          tournamentId: w.gulf,
          advancePerPool: 2,
          expectedRanking: (await poolBracket(w)).ranked.map(({ teamId }) => teamId),
          ...(seedOrder && { seedOrder }),
        })
        .catch(refusalOf);

    async function unconfirmedWinner() {
      const w = await playingPools();
      await playEveryGame(w);
      await joinUnpaid(w);
      return w;
    }

    test('reads Not confirmed, is refused by name, and nothing is written', async () => {
      const w = await unconfirmedWinner();
      expect(
        (await poolBracket(w)).ranked
          .filter(({ notConfirmed }) => notConfirmed)
          .map(({ name, place }) => [name, place]),
      ).toEqual([['Sand Sharks', 1]]);
      const before = await stored(w);

      expect(await advance(w)).toEqual({
        code: 'notConfirmed',
        message:
          "Sand Sharks isn't confirmed, so it can't go in the bracket. See the team list for what it needs, or choose another team from its pool.",
      });

      expect(await stored(w)).toEqual(before);
    });

    test('is placed once its fees are marked paid, on the ranking the page showed before', async () => {
      const w = await unconfirmedWinner();
      const shown = (await poolBracket(w)).ranked.map(({ teamId }) => teamId);
      await confirm(w, w.sharks);
      expect((await poolBracket(w)).ranked.map(({ teamId }) => teamId)).toEqual(shown);
      expect(await advance(w)).toMatchObject({ teamCount: 4 });
      expect(await teamsInGames(w)).toContain(w.sharks);
    });

    test('gives way to another team of its pool', async () => {
      const w = await unconfirmedWinner();
      const [, two, three, four, five] = w.teamIds;
      expect(await advance(w, [two, four, three, five])).toMatchObject({ teamCount: 4 });
      const bracket = (await games(w)).filter(({ stage }) => stage === 'bracket');
      expect(bracket.flatMap((game) => game.teamIds)).not.toContain(w.sharks);
    });

    test('is refused after today’s own checks', async () => {
      const w = await unconfirmedWinner();
      expect(await advance(w, w.teamIds.slice(0, 3))).toMatchObject({ code: 'advancingInvalid' });
    });
  });
});

const undoSplit = (w: World, undo: Awaited<ReturnType<typeof split>>['undo']) =>
  admin(w).mutation(api.tournamentGames.undoSplitPools, { tournamentId: w.gulf, ...undo });

describe('a team in a bracket game that stops being confirmed', () => {
  test('keeps its name and games, takes a result, and plays on', async () => {
    const w = await confirmedWorld({ teamCount: 4, structure: 'bracket' });
    await createBracket(w);
    const before = (await setup(w)).bracket;
    const created = await games(w);

    await joinUnpaid(w);

    expect(await setup(w)).toMatchObject({ unconfirmedCount: 1, bracket: before });
    expect(await games(w)).toEqual(created);

    const first = created.find((game) => game.round === 1 && game.teamIds.includes(w.sharks))!;
    await admin(w).mutation(api.tournamentGames.enterResult, {
      gameId: first._id,
      score: { kind: 'sets', sets: [{ a: 21, b: 12 }] },
    });
    const { rounds } = (await setup(w)).bracket!;
    expect(rounds[1].games[0].teams[0]).toEqual({ teamId: w.sharks, name: 'Sand Sharks' });
  });

  test('is left out when the bracket is made again', async () => {
    const w = await confirmedWorld({ teamCount: 4, structure: 'bracket' });
    await createBracket(w);
    await joinUnpaid(w);
    await createBracket(w, true);
    expect(await teamsInGames(w)).not.toContain(w.sharks);
  });
});
