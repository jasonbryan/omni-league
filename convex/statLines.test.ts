/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { insertDraftGame, publishGames, saveGameResult } from './lib/leagueGameWrites';
import { outcomeOfScore } from './lib/leagueResults';
import {
  addRosterEntry,
  insertFreeAgent,
  insertTeamInvite,
  placeFreeAgent,
  removeRosterEntry,
} from './lib/rosterWrites';
import { STAT_FIELDS, type Score } from './lib/sports';
import { DAY, NOW, paymentWorld, stubPaymentEnv } from './paymentWorld.setup';
import { on, refusalOf, scheduleWorld, type TeamName } from './scheduleWorld.setup';
import type { Person } from './tournamentWorld.setup';
import { addMinorNamed } from './savedMinors.setup';

const set = (a: number, b: number): Score => ({ kind: 'sets', sets: [{ a, b }] });
const DATE = '2027-03-06';
const NO_VALUES = {};
const FORBIDDEN = { code: 'FORBIDDEN' };
const LOCKED = { code: 'statLinesLocked', message: 'Stat lines for this game are locked.' };
const CHANGED = {
  code: 'statLinesChanged',
  message:
    'Someone else changed these stat lines first. Save again to replace them, or cancel to see them.',
};

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-02-10T12:00:00Z') });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Who = Pick<Person, 'authUserId' | 'name'>;
interface Line {
  rosterEntryId: Id<'rosterEntries'>;
  values: Record<string, number>;
}

interface SaveOptions {
  who?: Who;
  team?: TeamName;
  expected?: number | null | undefined;
}

async function playedToday() {
  const world = await scheduleWorld({ fees: true });
  const { t, as, teams, captain, player, rivalPlayer, guardian, captains, organizer } = world;
  const teamRow = async (name: TeamName) =>
    (await t.run((ctx) => ctx.db.get('teams', teams[name])))!;
  const join = async (name: TeamName, who: Pick<Person, 'userId'>, minorName?: string) => {
    const team = await teamRow(name);
    const added = { source: 'invite', addedByUserId: who.userId } as const;
    return t.run((ctx) =>
      minorName === undefined
        ? addRosterEntry(ctx, team, { ...added, userId: who.userId })
        : addMinorNamed(ctx, team, { ...added, guardianUserId: who.userId, minorName }),
    );
  };
  const entryOf = (name: TeamName, who: Pick<Person, 'userId'>) =>
    t.run(async (ctx) => {
      const entries = await ctx.db.query('rosterEntries').collect();
      return entries.find(
        (row) =>
          row.userId === who.userId && row.teamId === teams[name] && row.status === 'rostered',
      )!._id;
    });
  await join('Sandstorm', rivalPlayer);
  const leo = await join('Sandstorm', guardian, 'Leo Ramirez');
  const setConfirmed = () =>
    t.run(async (ctx) => {
      for (const name of ['Shore Thing', 'Sandstorm'] as const) {
        await ctx.db.patch('teams', teams[name], { confirmedAt: 1 });
      }
    });
  await setConfirmed();
  const gameId = await world.addPublished('Shore Thing', 'Sandstorm', DATE);
  on(DATE);
  const current = async () => (await world.stored(gameId))!.resultEnteredAt;
  const withCurrent = async () => {
    await setConfirmed();
    const expected = await current();
    return { gameId, ...(expected !== undefined && { expected }) };
  };
  const forGame = (who: Who = captain) => as(who).query(api.statLines.forGame, { gameId });
  return {
    ...world,
    gameId,
    leo,
    join,
    entryOf,
    ids: {
      captain: await entryOf('Shore Thing', captain),
      player: await entryOf('Shore Thing', player),
      rival: await entryOf('Sandstorm', captains.Sandstorm),
      rivalPlayer: await entryOf('Sandstorm', rivalPlayer),
    },
    enter: async (score: Score = set(21, 17)) =>
      organizer.mutation(api.leagueGames.enterResult, { ...(await withCurrent()), score }),
    forfeit: async () =>
      organizer.mutation(api.leagueGames.enterForfeit, {
        ...(await withCurrent()),
        forfeitTeamId: teams.Sandstorm,
      }),
    clear: async () =>
      organizer.mutation(api.leagueGames.clearResult, { gameId, expected: (await current())! }),
    remove: (rosterEntryId: Id<'rosterEntries'>) =>
      t.run(async (ctx) =>
        removeRosterEntry(
          ctx,
          (await ctx.db.get('rosterEntries', rosterEntryId))!,
          world.admin.userId,
        ),
      ),
    save: (lines: Line[], { who = captain, team = 'Shore Thing', expected }: SaveOptions = {}) =>
      as(who).mutation(api.statLines.save, {
        gameId,
        teamId: teams[team],
        lines,
        ...(expected != null && { expected }),
      }),
    forGame,
    linesSeenBy: async (who?: Who) => {
      const { teams: shown } = await forGame(who);
      return shown.map(({ lines }) => lines.map(({ name, values }) => [name, values]));
    },
    rows: () => t.run((ctx) => ctx.db.query('statLines').collect()),
  };
}

type Played = Awaited<ReturnType<typeof playedToday>>;

const line = (rosterEntryId: Id<'rosterEntries'>, values: Record<string, number> = {}): Line => ({
  rosterEntryId,
  values,
});

describe('recording', () => {
  test('the captain saves four players’ stats, everyone in the game reads them, and Undo puts back what was there', async () => {
    const world = await playedToday();
    await world.enter();
    const { ids, league, season, teams, gameId, captain } = world;
    const others = [];
    for (const who of [world.stranger, world.traveller])
      others.push(await world.join('Shore Thing', who));
    const lines = [
      line(ids.captain, { aces: 3, kills: 7 }),
      line(ids.player, { aces: 0, kills: 4 }),
      line(others[0], { kills: 2 }),
      line(others[1]),
    ];
    const saved = await world.save(lines);
    expect(saved).toEqual({ enteredAt: expect.any(Number) as number, earlier: [] });
    const rows = await world.rows();
    expect(rows).toHaveLength(4);
    expect(rows.map(({ rosterEntryId, values }) => ({ rosterEntryId, values }))).toEqual(lines);
    expect(rows[0]).toMatchObject({
      organizationId: league.organizationId,
      seasonId: season,
      gameId,
      teamId: teams['Shore Thing'],
      enteredByUserId: captain.userId,
      enteredAt: saved.enteredAt,
    });

    const seen = await world.forGame(captain);
    expect(seen.fields.map(({ label }) => label)).toEqual(['Aces', 'Kills', 'Blocks', 'Digs']);
    expect(seen.teams.map(({ name, enteredAt }) => [name, enteredAt])).toEqual([
      ['Shore Thing', saved.enteredAt],
      ['Sandstorm', null],
    ]);
    expect((await world.linesSeenBy())[0]).toEqual([
      ['Name captain', { aces: 3, kills: 7 }],
      ['Name player', { aces: 0, kills: 4 }],
      ['Name stranger', { kills: 2 }],
      ['Name traveller', {}],
    ]);

    const second = await world.save([line(ids.player, { digs: 9 })], { expected: saved.enteredAt });
    expect(second.earlier).toEqual(lines);
    expect(second.enteredAt).toBeGreaterThan(saved.enteredAt!);
    expect((await world.linesSeenBy())[0]).toEqual([['Name player', { digs: 9 }]]);
    await world.save(second.earlier, { expected: second.enteredAt });
    expect((await world.linesSeenBy())[0]).toHaveLength(4);
  });

  test('a save with no line removes them, which Undo takes back', async () => {
    const world = await playedToday();
    await world.enter();
    const first = await world.save([line(world.ids.captain, { aces: 1 })]);
    const emptied = await world.save([], { expected: first.enteredAt });
    expect(emptied).toEqual({ enteredAt: null, earlier: [line(world.ids.captain, { aces: 1 })] });
    expect(await world.rows()).toEqual([]);
    await world.save(emptied.earlier, { expected: emptied.enteredAt });
    expect((await world.linesSeenBy())[0]).toEqual([['Name captain', { aces: 1 }]]);
  });

  test('one team’s save leaves the other team’s lines', async () => {
    const world = await playedToday();
    await world.enter();
    await world.save([line(world.leo, { digs: 2 })], {
      who: world.captains.Sandstorm,
      team: 'Sandstorm',
    });
    await world.save([line(world.ids.captain)]);
    expect((await world.linesSeenBy(world.leagueOrganizer))[1]).toEqual([
      ['Leo Ramirez', { digs: 2 }],
    ]);
  });

  test.each([100, -1, 2.5])('refuses a value of %d, and writes nothing', async (value) => {
    const world = await playedToday();
    await world.enter();
    const { captain, player } = world.ids;
    expect(
      await refusalOf(world.save([line(captain, { aces: 1 }), line(player, { kills: value })])),
    ).toEqual({
      code: 'invalidStatValue',
      message: 'Use a whole number from 0 to 99.',
      field: 'kills',
      rosterEntryId: player,
    });
    expect(await world.rows()).toEqual([]);
  });

  test('refuses a field of another sport', async () => {
    const world = await playedToday();
    await world.enter();
    expect(await refusalOf(world.save([line(world.ids.player, { goals: 1 })]))).toEqual({
      code: 'unknownStatField',
      message: 'This stat does not fit the sport.',
      rosterEntryId: world.ids.player,
    });
  });

  test('a sport with no field keeps who played, and shows no number saved before', async () => {
    const world = await playedToday();
    await world.enter();
    const { captain, player } = world.ids;
    const first = await world.save([line(captain, { aces: 5 })]);
    vi.spyOn(STAT_FIELDS, 'beachVolleyball', 'get').mockReturnValue([]);
    expect((await world.forGame()).fields).toEqual([]);
    expect((await world.linesSeenBy())[0]).toEqual([['Name captain', NO_VALUES]]);
    expect(
      await refusalOf(world.save([line(captain, { aces: 5 })], { expected: first.enteredAt })),
    ).toMatchObject({ code: 'unknownStatField' });
    const saved = await world.save([line(captain), line(player)], { expected: first.enteredAt });
    expect(saved.earlier).toEqual([line(captain)]);
    expect((await world.rows()).map(({ values }) => values)).toEqual([NO_VALUES, NO_VALUES]);
  });
});

describe('the result of the game', () => {
  test('is needed, and may not be a forfeit', async () => {
    const world = await playedToday();
    const save = () => world.save([line(world.ids.captain)]);
    expect(await refusalOf(save())).toEqual({
      code: 'noResult',
      message: 'Stat lines open once the game has a score.',
    });
    await world.forfeit();
    expect(await refusalOf(save())).toEqual({
      code: 'forfeit',
      message: 'A forfeited game has no stat lines.',
    });
    expect(await world.rows()).toEqual([]);
  });

  test('hides the lines while it is cleared or a forfeit, and shows the same ones with the next played result', async () => {
    const world = await playedToday();
    await world.enter();
    const { enteredAt } = await world.save([line(world.ids.captain, { aces: 2 })]);
    const shown = await world.forGame();

    const hidden = async () => {
      const { teams } = await world.forGame();
      expect(teams.map((team) => [team.lines, team.enteredAt, 'editor' in team])).toEqual([
        [[], null, false],
        [[], null, false],
      ]);
    };
    const { previous } = await world.clear();
    await hidden();
    await world.enter(previous!.score);
    expect((await world.forGame()).teams[0]).toMatchObject({
      enteredAt,
      lines: shown.teams[0].lines,
    });

    await world.forfeit();
    await hidden();
    await world.enter(set(21, 10));
    expect((await world.linesSeenBy())[0]).toEqual([['Name captain', { aces: 2 }]]);
  });
});

describe('when the lines lock', () => {
  const lockAtOf = async (world: Played, who: Who) =>
    (await world.forGame(who)).teams.map(({ editor }) => editor?.lockAt);

  test('the captain’s save is taken for 7 days, and again after a correction', async () => {
    const world = await playedToday();
    const { resultEnteredAt } = await world.enter();
    const lockAt = resultEnteredAt! + 7 * DAY;
    expect(await lockAtOf(world, world.captain)).toEqual([lockAt, undefined]);
    vi.setSystemTime(lockAt - 1);
    const { enteredAt } = await world.save([line(world.ids.captain)]);
    vi.setSystemTime(lockAt);
    const again = () => world.save([line(world.ids.player)], { expected: enteredAt });
    expect(await refusalOf(again())).toEqual(LOCKED);
    vi.setSystemTime(lockAt + 1_000);
    expect(await refusalOf(again())).toEqual(LOCKED);
    await world.enter(set(21, 19));
    await again();
    expect(await world.rows()).toMatchObject([{ rosterEntryId: world.ids.player }]);
  });

  test('an organizer’s save is taken until the end date has passed at UTC−12', async () => {
    const world = await playedToday();
    await world.enter();
    const lockAt = Date.parse('2027-06-01T12:00:00Z');
    expect(await lockAtOf(world, world.leagueOrganizer)).toEqual([lockAt, lockAt]);
    const save = (expected?: number | null) =>
      world.save([line(world.ids.captain)], { who: world.leagueOrganizer, expected });
    vi.setSystemTime(lockAt - 1);
    const { enteredAt } = await save();
    vi.setSystemTime(lockAt);
    expect(await refusalOf(save(enteredAt))).toEqual(LOCKED);
  });

  test('a result entered after the end date gives both 7 days', async () => {
    const world = await playedToday();
    on('2027-06-10');
    const { resultEnteredAt } = await world.enter();
    const lockAt = resultEnteredAt! + 7 * DAY;
    vi.setSystemTime(lockAt - 1);
    const { enteredAt } = await world.save([line(world.ids.captain)]);
    const byOrganizer = await world.save([line(world.ids.player)], {
      who: world.leagueOrganizer,
      expected: enteredAt,
    });
    vi.setSystemTime(lockAt);
    for (const who of [world.captain, world.leagueOrganizer]) {
      const save = world.save([], { who, expected: byOrganizer.enteredAt });
      expect(await refusalOf(save)).toEqual(LOCKED);
    }
  });
});

describe('two people saving', () => {
  test('a save made on earlier lines is refused and changes nothing, an Undo too', async () => {
    const world = await playedToday();
    await world.enter();
    const { captain, player } = world.ids;
    const byOrganizer = await world.save([line(captain, { aces: 1 })], {
      who: world.leagueOrganizer,
    });
    expect(await refusalOf(world.save([line(player)]))).toEqual(CHANGED);
    const byCaptain = await world.save([line(player)], { expected: byOrganizer.enteredAt });
    const undo = world.save(byOrganizer.earlier, {
      who: world.leagueOrganizer,
      expected: byOrganizer.enteredAt,
    });
    expect(await refusalOf(undo)).toEqual(CHANGED);
    expect(await world.rows()).toMatchObject([
      { rosterEntryId: player, enteredAt: byCaptain.enteredAt },
    ]);
  });

  test('that holds when the other person removed every line', async () => {
    const world = await playedToday();
    await world.enter();
    const first = await world.save([line(world.ids.captain)]);
    await world.save([], { who: world.leagueOrganizer, expected: first.enteredAt });
    const stale = world.save([line(world.ids.player)], { expected: first.enteredAt });
    expect(await refusalOf(stale)).toEqual(CHANGED);
    expect(await world.rows()).toEqual([]);
  });

  test('and when only the line of a player who left remains', async () => {
    const world = await playedToday();
    await world.enter();
    const { captain, player } = world.ids;
    const first = await world.save([line(captain), line(player, { kills: 4 })]);
    await world.remove(player);
    const emptied = await world.save([], {
      who: world.leagueOrganizer,
      expected: first.enteredAt,
    });
    expect(emptied.enteredAt).toBeGreaterThan(first.enteredAt!);
    const stale = world.save([line(captain)], { expected: first.enteredAt });
    expect(await refusalOf(stale)).toEqual(CHANGED);
    expect(await world.rows()).toMatchObject([{ rosterEntryId: player, values: { kills: 4 } }]);
  });
});

describe('whose line it may be', () => {
  test('a removed player’s is refused, and one that is not the team’s, or is sent twice', async () => {
    const world = await playedToday();
    await world.enter();
    const { ids, t, teams } = world;
    await world.remove(ids.player);
    expect(await refusalOf(world.save([line(ids.captain), line(ids.player)]))).toEqual({
      code: 'entryNotRostered',
      message: 'Name player is no longer on the roster.',
      rosterEntryId: ids.player,
    });
    const elsewhere = await t.run(async (ctx) =>
      (await ctx.db.query('rosterEntries').collect()).find(
        ({ teamId }) => teamId === world.otherSeasonTeam,
      ),
    );
    for (const lines of [
      [line(ids.rival)],
      [line(elsewhere!._id)],
      [line(ids.captain), line(ids.captain)],
    ]) {
      await expect(world.save(lines)).rejects.toThrow('Not allowed');
    }
    const inviteId = await t.run(async (ctx) =>
      insertTeamInvite(ctx, (await ctx.db.get('teams', teams['Shore Thing']))!, {
        email: 'new@example.test',
        tokenHash: 'hash',
        expiresAt: Date.now() + DAY,
        invitedByUserId: world.captain.userId,
      }),
    );
    await expect(world.save([line(inviteId as unknown as Id<'rosterEntries'>)])).rejects.toThrow(
      /Validator error/,
    );
    expect(await world.rows()).toEqual([]);
  });

  test('a player who left keeps the line, whoever else is saved', async () => {
    const world = await playedToday();
    await world.enter();
    const { captain, player } = world.ids;
    const first = await world.save([line(captain, { aces: 1 }), line(player, { kills: 6 })]);
    await world.remove(player);
    const second = await world.save([line(captain, { aces: 2 })], { expected: first.enteredAt });
    expect(second.earlier).toEqual([line(captain, { aces: 1 })]);
    const [shore] = (await world.forGame()).teams;
    expect(shore.lines.map(({ name, values }) => [name, values])).toEqual([
      ['Name captain', { aces: 2 }],
      ['Name player', { kills: 6 }],
    ]);
    expect(shore.editor!.entries.map(({ name }) => name)).toEqual(['Name captain']);
    expect((await world.rows()).map(({ enteredAt }) => enteredAt)).toEqual([
      second.enteredAt,
      second.enteredAt,
    ]);
  });

  test('a player added back, or placed on the other team, has only the one', async () => {
    const world = await playedToday();
    await world.enter();
    const { t, teams, player, ids } = world;
    const first = await world.save([line(ids.player, { kills: 6 })]);
    await world.remove(ids.player);
    const back = await world.join('Shore Thing', player);
    expect(await refusalOf(world.save([line(back)], { expected: first.enteredAt }))).toEqual({
      code: 'alreadyHasLine',
      message: 'Name player already has a stat line for this game.',
      rosterEntryId: back,
    });
    await world.remove(back);
    await t.run(async (ctx) => {
      const season = (await ctx.db.get('seasons', world.season))!;
      const freeAgent = await insertFreeAgent(ctx, season, player.userId);
      const team = (await ctx.db.get('teams', teams.Sandstorm))!;
      await placeFreeAgent(ctx, freeAgent, team, world.admin.userId);
    });
    const placed = await world.entryOf('Sandstorm', player);
    expect(
      await refusalOf(
        world.save([line(placed)], { who: world.captains.Sandstorm, team: 'Sandstorm' }),
      ),
    ).toMatchObject({ code: 'alreadyHasLine', rosterEntryId: placed });
  });

  test('a minor renamed after the save, then removed and added back, has only the one, under the new name', async () => {
    const world = await playedToday();
    await world.enter();
    const sandstorm = { who: world.captains.Sandstorm, team: 'Sandstorm' } as const;
    const first = await world.save([line(world.leo, { kills: 4 })], sandstorm);
    await world.as(world.guardian).mutation(api.rosterEntries.renameMinor, {
      rosterEntryId: world.leo,
      minorName: 'Leo Ramos',
    });
    await world.remove(world.leo);
    const back = await world.join('Sandstorm', world.guardian, 'Leo Ramos');

    expect(
      await refusalOf(world.save([line(back)], { ...sandstorm, expected: first.enteredAt })),
    ).toMatchObject({ code: 'alreadyHasLine', rosterEntryId: back });
    expect(await world.linesSeenBy(world.captains.Sandstorm)).toEqual([
      [],
      [['Leo Ramos', { kills: 4 }]],
    ]);
  });

  test('a minor an organizer renamed on the roster, then removed and added back by their guardian, has only the one', async () => {
    const world = await playedToday();
    await world.enter();
    const sandstorm = { who: world.captains.Sandstorm, team: 'Sandstorm' } as const;
    const savedName = (await world.t.run((ctx) => ctx.db.get('rosterEntries', world.leo)))!
      .minorName!;
    const first = await world.save([line(world.leo, { kills: 4 })], sandstorm);
    await world.as(world.admin).mutation(api.rosterEntries.renameMinor, {
      rosterEntryId: world.leo,
      minorName: 'Leonardo Ramos',
    });
    await world.remove(world.leo);
    const back = await world.join('Sandstorm', world.guardian, savedName);

    expect(
      await refusalOf(world.save([line(back)], { ...sandstorm, expected: first.enteredAt })),
    ).toMatchObject({ code: 'alreadyHasLine', rosterEntryId: back });
  });

  test('a guardian and each of their minors have their own', async () => {
    const world = await playedToday();
    await world.enter();
    const mia = await world.join('Sandstorm', world.guardian, 'Mia Ramirez');
    const own = await world.join('Sandstorm', world.guardian);
    await world.save([line(world.leo), line(mia), line(own)], {
      who: world.captains.Sandstorm,
      team: 'Sandstorm',
    });
    expect(await world.rows()).toHaveLength(3);
  });
});

describe('a player who joins after the result', () => {
  async function lateAddition() {
    stubPaymentEnv();
    vi.setSystemTime(NOW);
    const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 6_000 });
    const { t, as, captain, teamId, organizer } = world;
    const markPaid = (rosterEntryId: Id<'rosterEntries'>) =>
      as(organizer).mutation(api.payments.markOffline, { rosterEntryId });
    const opponent = await world.addTeam(world.rival, 'Block Party');
    const own = await world.entryOf(captain);
    await markPaid(own);
    const gameId = await t.run(async (ctx) => {
      const season = (await ctx.db.get('seasons', world.season))!;
      const date = season.startDate;
      const league = (await ctx.db.get('leagues', season.leagueId))!;
      const id = await insertDraftGame(ctx, season, {
        teamAId: teamId,
        teamBId: opponent,
        date,
        startTime: '18:00',
        locationId: league.locationIds[0],
      });
      await publishGames(ctx, season._id, [{ gameId: id, date }]);
      const outcome = outcomeOfScore([teamId, opponent], set(21, 17));
      await saveGameResult(ctx, (await ctx.db.get('leagueGames', id))!, outcome, organizer.userId);
      return id;
    });
    const leo = await world.join(world.guardian, 'Leo Ramirez');
    return {
      ...world,
      own,
      leo,
      markPaid,
      editor: async () =>
        (await as(captain).query(api.statLines.forGame, { gameId })).teams[0].editor!,
      save: (...rosterEntryIds: Id<'rosterEntries'>[]) =>
        as(captain).mutation(api.statLines.save, {
          gameId,
          teamId,
          lines: rosterEntryIds.map((id) => line(id)),
        }),
      rows: () => t.run((ctx) => ctx.db.query('statLines').collect()),
    };
  }

  test('is not active, and a save that names them is refused until their fee is paid', async () => {
    const world = await lateAddition();
    const { own, leo } = world;
    expect((await world.editor()).entries).toEqual([
      { rosterEntryId: own, name: 'Name captain', active: true },
      { rosterEntryId: leo, name: 'Leo Ramirez', active: false },
    ]);
    expect(await refusalOf(world.save(own, leo))).toEqual({
      code: 'entryNotActive',
      message: "Leo R. can't have a stat line until their fee is paid.",
      rosterEntryId: leo,
    });
    expect(await world.rows()).toEqual([]);

    await world.markPaid(leo);
    expect((await world.editor()).entries.map(({ active }) => active)).toEqual([true, true]);
    await world.save(own, leo);
    expect(await world.rows()).toHaveLength(2);
  });

  test('does not stop the active players’ lines while the team waits for the fee', async () => {
    const world = await lateAddition();
    const team = await world.t.run((ctx) => ctx.db.get('teams', world.teamId));
    expect(team!.confirmedAt).toBeUndefined();
    await world.save(world.own);
    expect(await world.rows()).toHaveLength(1);
  });
});

describe('who may save', () => {
  test('nobody but the team’s captain and the league’s organizers', async () => {
    const world = await playedToday();
    await world.enter();
    const { captains, player, otherOrganizer, foreignAdmin, t, gameId, teams, ids } = world;
    for (const who of [
      player,
      captains['Tide Pool'],
      captains.Sandstorm,
      otherOrganizer,
      foreignAdmin,
    ]) {
      await expect(world.save([line(ids.captain)], { who }), who.name).rejects.toThrow(
        'Not allowed',
      );
    }
    const args = { gameId, teamId: teams['Shore Thing'], lines: [line(ids.captain)] };
    await expect(t.mutation(api.statLines.save, args)).rejects.toThrow('Sign in required');
    expect(await world.rows()).toEqual([]);

    let expected: number | null | undefined;
    for (const who of [world.leagueOrganizer, world.admin]) {
      ({ enteredAt: expected } = await world.save([line(ids.captain)], { who, expected }));
    }
    expect(await world.rows()).toMatchObject([{ enteredByUserId: world.admin.userId }]);
  });

  test('and not for a team that is not in the game, or a game that is gone', async () => {
    const world = await playedToday();
    await world.enter();
    const save = () => world.save([], { who: world.leagueOrganizer, team: 'Tide Pool' });
    await expect(save()).rejects.toThrow('Not allowed');
    await world.t.run((ctx) => ctx.db.delete('leagueGames', world.gameId));
    const gone = world.save([], { who: world.leagueOrganizer });
    await expect(gone).rejects.toThrow('Not allowed');
  });
});

describe('who may read', () => {
  test('the season’s teams and the league’s organizers, with an editor for the teams they may edit', async () => {
    const world = await playedToday();
    await world.enter();
    await world.save([line(world.ids.captain, { aces: 1 })]);
    const editorsFor = async (who: Who) =>
      (await world.forGame(who)).teams.map(({ name, editor, lines }) => [
        name,
        editor !== undefined,
        lines.length,
      ]);
    const { captains, player, admin, guardian } = world;
    for (const who of [captains['Tide Pool'], player, guardian]) {
      expect(await editorsFor(who), who.name).toEqual([
        ['Shore Thing', false, 1],
        ['Sandstorm', false, 0],
      ]);
    }
    expect(await editorsFor(world.captain)).toEqual([
      ['Shore Thing', true, 1],
      ['Sandstorm', false, 0],
    ]);
    for (const who of [world.leagueOrganizer, admin]) {
      expect(await editorsFor(who), who.name).toEqual([
        ['Shore Thing', true, 1],
        ['Sandstorm', true, 0],
      ]);
    }
    const [, sandstorm] = (await world.forGame(captains.Sandstorm)).teams;
    expect(sandstorm.editor!.entries.map(({ name }) => name)).toEqual([
      'Sandstorm',
      'Name rival-player',
      'Leo Ramirez',
    ]);
  });

  test('nobody else, and nobody a draft game', async () => {
    const world = await playedToday();
    await world.enter();
    const { t, gameId, stranger, foreignAdmin, otherOrganizer } = world;
    for (const who of [stranger, foreignAdmin, otherOrganizer]) {
      expect(await refusalOf(world.forGame(who)), who.name).toEqual(FORBIDDEN);
    }
    expect(await refusalOf(t.query(api.statLines.forGame, { gameId }))).toEqual(FORBIDDEN);
    await t.run((ctx) => ctx.db.patch('leagueGames', gameId, { status: 'draft' }));
    for (const who of [world.captain, world.admin]) {
      expect(await refusalOf(world.forGame(who)), who.name).toEqual(FORBIDDEN);
    }
    await t.run((ctx) => ctx.db.delete('leagueGames', gameId));
    expect(await refusalOf(world.forGame())).toEqual(FORBIDDEN);
  });

  test('a minor’s full name shows to their own team and the organizers alone, on the roster or off it', async () => {
    const world = await playedToday();
    await world.enter();
    await world.save([line(world.leo)], { who: world.captains.Sandstorm, team: 'Sandstorm' });
    const leoSeenBy = async (who: Who) => (await world.linesSeenBy(who))[1][0][0];
    const { player, rivalPlayer, guardian } = world;
    expect(await leoSeenBy(player)).toBe('Leo R.');
    expect(await leoSeenBy(world.captain)).toBe('Leo R.');
    for (const who of [rivalPlayer, guardian, world.leagueOrganizer]) {
      expect(await leoSeenBy(who), who.name).toBe('Leo Ramirez');
    }

    await world.join('Sandstorm', guardian);
    await world.remove(world.leo);
    expect(await leoSeenBy(player)).toBe('Leo R.');
    for (const who of [rivalPlayer, guardian, world.leagueOrganizer]) {
      expect(await leoSeenBy(who), who.name).toBe('Leo Ramirez');
    }
  });
});
