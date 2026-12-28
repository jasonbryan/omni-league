/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { refreshTeamConfirmation } from './lib/feeAssessmentWrites';
import { hashInviteToken } from './lib/inviteToken';
import { isTournament } from './lib/parent';
import {
  acceptTeamInvite,
  addMinorEntry,
  insertFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  placeFreeAgent,
  removeRosterEntry,
} from './lib/rosterWrites';
import { evaluateTeam } from './lib/teamConfirmation';
import { deleteUserRecord } from './lib/users';
import {
  checkoutEvent,
  DAY,
  deliver,
  NOW,
  PARENTS,
  paymentWorld,
  stubPaymentEnv,
  type PaymentWorld,
} from './paymentWorld.setup';
import { modules } from './test.setup';
import { emailOf, type Person } from './tournamentWorld.setup';

const SEASON_SLUGS = { orgSlug: 'org-a', leagueSlug: 'coed-4s', seasonSlug: 'summer-2030' };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const teamOf = (world: PaymentWorld): Promise<Doc<'teams'>> =>
  world.t.run(async (ctx) => (await ctx.db.get('teams', world.teamId))!);

/** What the team page shows the captain, or another viewer who may manage the team. */
async function shown(world: PaymentWorld, viewer: Person = world.captain) {
  const team = await world.as(viewer).query(api.teams.getForMember, { teamId: world.teamId });
  const { confirmed, reasons } = team!.confirmation!;
  return confirmed ? ['Confirmed'] : reasons.map(({ text }) => text);
}

async function invite(world: PaymentWorld, who: Person): Promise<string> {
  const token = `token-${who.name}`;
  await world.t.run(async (ctx) => {
    await insertTeamInvite(ctx, (await ctx.db.get('teams', world.teamId))!, {
      email: emailOf(who.name),
      tokenHash: await hashInviteToken(token),
      expiresAt: NOW + DAY,
      invitedByUserId: world.captain.userId,
    });
  });
  return token;
}

async function accept(world: PaymentWorld, who: Person, minorName?: string) {
  const token = await invite(world, who);
  await world
    .as(who)
    .mutation(api.teamInvites.accept, { token, ...(minorName !== undefined && { minorName }) });
}

async function pay(world: PaymentWorld): Promise<Doc<'payments'>> {
  await world.start();
  const payment = await world.onlyPayment();
  await deliver(world, checkoutEvent(payment, 'completed'));
  return payment;
}

/** The person whose entry each assessment names, in the order the rows were written. */
const holders = (world: PaymentWorld) =>
  world.t.run(async (ctx) => {
    const names = [];
    for (const row of await ctx.db.query('feeAssessments').collect()) {
      const entry = row.rosterEntryId && (await ctx.db.get('rosterEntries', row.rosterEntryId));
      const user = entry && (await ctx.db.get('users', entry.userId));
      names.push(user ? (entry.minorName ?? user.name) : null);
    }
    return names;
  });

const entryOf = (world: PaymentWorld, who: Person) =>
  world.t.run(async (ctx) =>
    (await ctx.db.query('rosterEntries').collect()).find(
      (entry) => entry.userId === who.userId && entry.minorName === undefined,
    )!,
  );

/** Both parents take four players here, whose places the team payment pays for. */
const worldIn = (
  parent: PaymentWorld['parent'],
  options: Parameters<typeof paymentWorld>[0] = {},
): Promise<PaymentWorld> => paymentWorld({ parent, minimumRosterSize: 4, ...options });

const deleteParent = (ctx: MutationCtx, { parent, season, gulf }: PaymentWorld) =>
  parent === 'season' ? ctx.db.delete('seasons', season) : ctx.db.delete('tournaments', gulf);

const confirmedWorld = async (parent: PaymentWorld['parent']) => {
  const world = await worldIn(parent, { rostered: 4 });
  await pay(world);
  expect(await shown(world)).toEqual(['Confirmed']);
  return world;
};

describe.each(PARENTS)('prepaid slots of a %s team', (parent) => {
  test('each player who accepts after the payment takes a slot, and the third confirms the team', async () => {
    const world = await worldIn(parent);
    await pay(world);
    expect(await shown(world)).toEqual(['Needs 3 more players']);

    await accept(world, world.player);
    await accept(world, world.rival);
    expect(await shown(world)).toEqual(['Needs 1 more player']);
    expect((await teamOf(world)).confirmedAt).toBeUndefined();

    vi.setSystemTime(NOW + 5_000);
    await accept(world, world.rivalPlayer);

    expect(await teamOf(world)).toMatchObject({ confirmedAt: NOW + 5_000, unpaidEntryCount: 0 });
    expect(await shown(world)).toEqual(['Confirmed']);
    expect(await holders(world)).toEqual([
      'Name captain',
      'Name player',
      'Name rival',
      'Name rival-player',
    ]);
  });

  test('players who accept while the payment is pending take slots when it is paid', async () => {
    const world = await worldIn(parent);
    await world.start();
    await accept(world, world.player);
    await accept(world, world.rival);
    expect(await world.places()).toEqual([
      'entry reserved',
      'slot reserved',
      'slot reserved',
      'slot reserved',
    ]);

    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));

    expect(await holders(world)).toEqual(['Name captain', 'Name player', 'Name rival', null]);
    expect(await shown(world)).toEqual(['Needs 1 more player']);
  });

  test('a guardian takes the last slot before the minor who joins with them', async () => {
    const world = await worldIn(parent, { rostered: 3 });
    await pay(world);

    await accept(world, world.guardian, 'Leo Ray');

    expect((await holders(world)).slice(3)).toEqual(['Name guardian', 'Leo Ray']);
    expect(await world.places()).toEqual([
      'entry billed',
      'entry carried',
      'entry carried',
      'entry carried',
      'entry prepaid_slot',
    ]);
    expect(await shown(world)).toEqual(['Confirmed']);
  });

  test('a minor added from the team page takes a slot', async () => {
    const world = await worldIn(parent, { rostered: 3 });
    await pay(world);
    await world
      .as(world.captain)
      .mutation(api.rosterEntries.addMinor, { teamId: world.teamId, minorName: 'Leo Ray' });
    expect((await holders(world)).at(-1)).toBe('Leo Ray');
    expect(await shown(world)).toEqual(['Confirmed']);
  });

  test('a player past the slots of a confirmed team leaves it unconfirmed until they pay a player price', async () => {
    const world = await worldIn(parent, { playerPriceCents: 6_000, minimumRosterSize: 1 });
    await pay(world);
    const payPlayer = async (who: Person) => {
      await world.startPlayer(who, (await entryOf(world, who))._id);
      await deliver(world, checkoutEvent((await world.payments()).at(-1)!, 'completed'));
    };
    await payPlayer(world.captain);
    expect(await shown(world)).toEqual(['Confirmed']);

    await accept(world, world.player);

    expect(await teamOf(world)).toMatchObject({ unpaidEntryCount: 1 });
    expect((await teamOf(world)).confirmedAt).toBeUndefined();
    expect(await shown(world)).toEqual(['Fee due for 1 player']);
    await payPlayer(world.player);
    expect(await shown(world)).toEqual(['Confirmed']);
  });

  test('pending invites hold no slot and count as no player', async () => {
    const world = await worldIn(parent);
    await pay(world);
    for (const who of [world.player, world.rival, world.rivalPlayer]) await invite(world, who);

    expect(await shown(world)).toEqual(['Needs 3 more players']);
    expect(await holders(world)).toEqual(['Name captain', null, null, null]);
  });
});

describe.each(PARENTS)('the team price of a %s', (parent) => {
  const unsettled = { session: { payment_status: 'unpaid' } };

  test('is due, then processing, then due again after the bank payment fails', async () => {
    const world = await worldIn(parent, { rostered: 4 });
    expect(await shown(world)).toEqual(['Team price due']);

    await world.start();
    expect(await shown(world)).toEqual(['Team price due']);
    const payment = await world.onlyPayment();
    await deliver(world, checkoutEvent(payment, 'completed', unsettled));
    expect(await shown(world)).toEqual(['Team price processing']);

    await deliver(world, checkoutEvent(payment, 'async_payment_failed'));
    expect(await shown(world)).toEqual(['Team price due']);
  });

  test('is due again after the Checkout expires', async () => {
    const world = await worldIn(parent, { rostered: 4 });
    await world.start();
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'expired'));
    expect(await shown(world)).toEqual(['Team price due']);
    expect((await teamOf(world)).confirmedAt).toBeUndefined();
  });

  test('confirms the team once a bank payment settles', async () => {
    const world = await worldIn(parent, { rostered: 4 });
    await world.start();
    const payment = await world.onlyPayment();
    await deliver(world, checkoutEvent(payment, 'completed', unsettled));
    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));
    expect(await shown(world)).toEqual(['Confirmed']);
  });
});

describe.each(PARENTS)('leaving a confirmed %s team', (parent) => {
  test('removing a player ends the confirmation, keeps the assessment, and frees its slot', async () => {
    const world = await worldIn(parent, { rostered: 3 });
    await pay(world);
    await accept(world, world.player);
    expect(await shown(world)).toEqual(['Confirmed']);
    const entry = await entryOf(world, world.player);

    await world.as(world.captain).mutation(api.rosterEntries.remove, { rosterEntryId: entry._id });

    expect((await teamOf(world)).confirmedAt).toBeUndefined();
    expect(await shown(world)).toEqual(['Needs 1 more player']);
    expect((await holders(world)).slice(-2)).toEqual(['Name player', null]);
  });

  test('deleting a player’s account completes and ends the confirmation', async () => {
    const world = await worldIn(parent, { rostered: 3 });
    await pay(world);
    await accept(world, world.player);
    expect(await shown(world)).toEqual(['Confirmed']);

    await world.t.run((ctx) => deleteUserRecord(ctx, world.player.authUserId));

    expect(await world.t.run((ctx) => ctx.db.get('users', world.player.userId))).toBeNull();
    expect((await teamOf(world)).confirmedAt).toBeUndefined();
    expect(await shown(world)).toEqual(['Needs 1 more player']);
    expect(await world.places()).toEqual([
      'entry carried',
      'entry carried',
      'entry carried',
      'entry prepaid_slot',
      'slot prepaid_slot',
    ]);
  });

  test('deleting a guardian’s account counts their own entry and their minors’ out at once', async () => {
    const world = await worldIn(parent, { rostered: 2 });
    await pay(world);
    await accept(world, world.guardian, 'Leo Ray');
    expect(await shown(world)).toEqual(['Confirmed']);

    await world.t.run((ctx) => deleteUserRecord(ctx, world.guardian.authUserId));

    expect(await teamOf(world)).toMatchObject({ rosterCount: 2, unpaidEntryCount: 0 });
    expect(await shown(world)).toEqual(['Needs 2 more players']);
  });

  test('an account whose team is gone, or what it plays in, can still be deleted', async () => {
    const world = await confirmedWorld(parent);
    await accept(world, world.player);
    await world.t.run((ctx) => deleteParent(ctx, world));
    await world.t.run((ctx) => deleteUserRecord(ctx, world.player.authUserId));
    await world.t.run((ctx) => ctx.db.delete('teams', world.teamId));
    await world.t.run((ctx) => deleteUserRecord(ctx, world.captain.authUserId));

    expect(await world.t.run((ctx) => ctx.db.get('users', world.captain.userId))).toBeNull();
  });
});

describe.each(PARENTS)('a refresh of a %s team', (parent) => {
  test('writes nothing for a team that is gone, and does not throw', async () => {
    const world = await worldIn(parent, { rostered: 3 });
    await pay(world);
    const before = await holders(world);
    await world.t.run((ctx) => ctx.db.delete('teams', world.teamId));

    await world.t.run((ctx) => refreshTeamConfirmation(ctx, world.teamId));

    expect(await holders(world)).toEqual(before);
  });
});

describe.each(PARENTS)('writes at the same time to a %s team', (parent) => {
  test('an accept and the payment event confirm the team in either order', async () => {
    for (const acceptFirst of [true, false]) {
      const world = await worldIn(parent, { rostered: 3 });
      await world.start();
      const event = checkoutEvent(await world.onlyPayment(), 'completed');
      const token = await invite(world, world.player);
      const join = () => world.as(world.player).mutation(api.teamInvites.accept, { token });
      const settle = () => deliver(world, event);

      await Promise.all(acceptFirst ? [join(), settle()] : [settle(), join()]);

      expect(await shown(world)).toEqual(['Confirmed']);
      expect((await holders(world)).at(-1)).toBe('Name player');
    }
  });

  test('two players who accept at once share one free slot between them', async () => {
    const world = await worldIn(parent, { rostered: 3 });
    await pay(world);
    const tokens = [await invite(world, world.player), await invite(world, world.rival)];

    await Promise.all([
      world.as(world.player).mutation(api.teamInvites.accept, { token: tokens[0] }),
      world.as(world.rival).mutation(api.teamInvites.accept, { token: tokens[1] }),
    ]);

    expect(await world.places()).toEqual([
      'entry billed',
      'entry carried',
      'entry carried',
      'entry carried',
      'entry prepaid_slot',
    ]);
    expect(await shown(world)).toEqual(['Confirmed']);
  });
});

describe.each(PARENTS)('who sees why a %s team is not confirmed', (parent) => {
  test('the captain and its organizers do', async () => {
    const world = await worldIn(parent, { rostered: 2 });
    for (const who of [world.captain, world.admin, world.organizer]) {
      const team = await world.as(who).query(api.teams.getForMember, { teamId: world.teamId });
      expect(team?.confirmation).toEqual({
        confirmed: false,
        reasons: [
          { kind: 'players', text: 'Needs 2 more players' },
          { kind: 'team_price_due', text: 'Team price due' },
        ],
      });
    }
  });

  test('a teammate and a player on another team do not, and other people are refused', async () => {
    const world = await worldIn(parent);
    await accept(world, world.player);
    await world.addTeam(world.rival, 'Net Results');
    for (const who of [world.player, world.rival]) {
      const team = await world.as(who).query(api.teams.getForMember, { teamId: world.teamId });
      expect(team?.name).toBe('Sand Sharks');
      expect(team).not.toHaveProperty('confirmation');
    }
    for (const who of [world.otherOrganizer, world.foreignAdmin, world.stranger]) {
      await expect(
        world.as(who).query(api.teams.getForMember, { teamId: world.teamId }),
      ).rejects.toThrow();
    }
    await expect(world.t.query(api.teams.getForMember, { teamId: world.teamId })).rejects.toThrow();
  });
});

describe('a free agent placed on a season team', () => {
  test('takes a slot, as a minor added from the team page does', async () => {
    const world = await paymentWorld({ rostered: 2 });
    await pay(world);
    const freeAgentId = await world.t.run(
      async (ctx) =>
        (
          await insertFreeAgent(
            ctx,
            (await ctx.db.get('seasons', world.season))!,
            world.player.userId,
          )
        )._id,
    );

    await world
      .as(world.admin)
      .mutation(api.freeAgents.place, { freeAgentId, teamId: world.teamId });
    expect(await shown(world)).toEqual(['Needs 1 more player']);
    await world
      .as(world.captain)
      .mutation(api.rosterEntries.addMinor, { teamId: world.teamId, minorName: 'Leo Ray' });

    expect((await holders(world)).slice(2)).toEqual(['Name player', 'Leo Ray']);
    expect(await shown(world)).toEqual(['Confirmed']);
  });
});

describe('the organizer’s season list', () => {
  test('gives each team its state and reasons, and refuses another league’s organizer', async () => {
    const world = await confirmedWorld('season');
    await world.t.run(async (ctx) => {
      const season = (await ctx.db.get('seasons', world.season))!;
      await insertTeamWithCaptain(ctx, season, {
        name: 'Net Results',
        captainUserId: world.rival.userId,
      });
    });

    const view = await world
      .as(world.leagueOrganizer)
      .query(api.seasons.getOrganizerView, SEASON_SLUGS);

    expect(
      view?.teams.map(({ name, confirmed, reasons }) => ({ name, confirmed, reasons })),
    ).toEqual([
      {
        name: 'Net Results',
        confirmed: false,
        reasons: [
          { kind: 'players', text: 'Needs 3 more players' },
          { kind: 'team_price_due', text: 'Team price due' },
        ],
      },
      { name: 'Sand Sharks', confirmed: true, reasons: [] },
    ]);
    for (const who of [world.otherOrganizer, world.foreignAdmin]) {
      await expect(
        world.as(who).query(api.seasons.getOrganizerView, SEASON_SLUGS),
      ).rejects.toThrow();
    }
  });
});

describe('a confirmation cannot be gamed', () => {
  test('lowering the league’s minimum, or undoing with a published season, changes no team', async () => {
    const world = await paymentWorld({ rostered: 2 });
    await pay(world);
    const stored = () =>
      world.t.run(async (ctx) => ({
        minimum: (await ctx.db.get('seasons', world.season))!.minimumRosterSize,
        team: await ctx.db.get('teams', world.teamId),
      }));
    const before = await stored();
    expect(before.minimum).toBe(4);
    const league = await world.t.run(async (ctx) =>
      ctx.db.get('leagues', (await ctx.db.get('seasons', world.season))!.leagueId),
    );
    const { _id: leagueId, name, gender, level, ageGroup } = league!;
    const organizer = world.as(world.leagueOrganizer);

    const earlier = await organizer.mutation(api.leagues.update, {
      leagueId,
      name,
      gender,
      level,
      ageGroup,
      playersPerSide: 2,
      minimumRosterSize: 2,
    });
    expect(await stored()).toEqual(before);

    await organizer.mutation(api.leagues.undoUpdate, {
      leagueId,
      ...earlier,
      draftSeasons: [{ seasonId: world.season, playersPerSide: 2, minimumRosterSize: 2 }],
    });
    expect(await stored()).toEqual(before);
  });

  test('no public function takes a confirmation, a fee assessment, a billed fee, an offline payment, a platform bill, a refund, a dispute, a game’s publish time or the time and author of its result, the earliest published game date, or, outside the forms that create them, a minimum or a season’s dates', async () => {
    interface ArgValue {
      type: string;
      value?: unknown;
      tableName?: string;
      keys?: ArgValue;
      values?: { fieldType: ArgValue };
    }
    const FIELDS = [
      ...['confirmation', 'confirmed', 'confirmedAt', 'unpaidEntryCount'],
      ...['releasedAt', 'releasedFromAssessmentId'],
      ...['publishedAt', 'earliestPublishedGameDate'],
    ];
    const LEAGUE_GAME_FIELDS = [
      ...['status', 'organizationId', 'winnerTeamId', 'resultEnteredAt', 'resultEnteredBy'],
      ...['reportedByUserId', 'reportedAt'],
    ];
    const isAdjustment = (field: string) => /^(refundedA|dispute)/.test(field);
    const DATES = ['startDate', 'endDate', 'registrationDeadline'];
    const TABLES: unknown[] = [
      'feeAssessments',
      'billedFees',
      'billedFeeGroups',
      'offlinePayments',
      'platformBills',
    ];
    const LITERALS: unknown[] = [
      ...['reserved', 'carried', 'prepaid_slot', 'billed'],
      ...['late_addition', 'free_season', 'team_only_late_addition', 'shortfall', 'offline'],
    ];
    const found: string[] = [];
    const leagueGameFields: string[] = [];
    const argNames = new Map<string, string[]>();
    const statLineArgs = new Set<string>();
    const minimums = new Set<string>();
    const visit = (name: string, arg: ArgValue): void => {
      if (arg.type === 'object') {
        for (const [field, { fieldType }] of Object.entries(
          arg.value as Record<string, { fieldType: ArgValue }>,
        )) {
          if (FIELDS.includes(field) || isAdjustment(field)) found.push(`${name} ${field}`);
          if (field === 'minimumRosterSize') minimums.add(name);
          if (/^league(Games|ScoreReports)\./.test(name) && LEAGUE_GAME_FIELDS.includes(field)) {
            leagueGameFields.push(`${name} ${field}`);
          }
          if (name.startsWith('statLines.')) statLineArgs.add(field);
          visit(name, fieldType);
        }
      } else if (arg.type === 'union') {
        for (const member of arg.value as ArgValue[]) visit(name, member);
      } else if (arg.type === 'array') {
        visit(name, arg.value as ArgValue);
      } else if (arg.type === 'record') {
        if (arg.keys) visit(name, arg.keys);
        if (arg.values) visit(name, arg.values.fieldType);
      } else if (arg.type === 'id' && TABLES.includes(arg.tableName)) {
        found.push(`${name} ${arg.tableName} id`);
      } else if (arg.type === 'literal' && LITERALS.includes(arg.value)) {
        found.push(`${name} ${String(arg.value)}`);
      }
    };
    /** A passed start date that could move would let a paid place pass on again. */
    const editsSeasonDates = (args: ArgValue) => {
      const fields = Object.entries(args.value as Record<string, { fieldType: ArgValue }>);
      return (
        fields.some(([, { fieldType }]) => fieldType.tableName === 'seasons') &&
        fields.some(([field]) => DATES.includes(field))
      );
    };
    let walked = 0;
    for (const [path, load] of Object.entries(modules)) {
      if (path.startsWith('./_generated/')) continue;
      for (const [name, exported] of Object.entries((await load()) as Record<string, unknown>)) {
        const fn = exported as { isPublic?: boolean; exportArgs?: () => string } | null;
        if (!fn?.isPublic || !fn.exportArgs) continue;
        walked += 1;
        const args = JSON.parse(fn.exportArgs()) as ArgValue;
        const functionName = `${path.slice(2, -3)}.${name}`;
        visit(functionName, args);
        if (args.type === 'object') {
          argNames.set(functionName, Object.keys(args.value as object).sort());
        }
        if (args.type === 'object' && editsSeasonDates(args)) found.push(`${functionName} dates`);
      }
    }

    expect(walked).toBeGreaterThan(100);
    expect(found).toEqual([]);
    // `undoUpdate` compares its `written.status` with the game's and stores neither.
    expect(leagueGameFields).toEqual(['leagueGames.undoUpdate status']);
    const names = (functionName: string) => argNames.get(functionName);
    expect(names('leagueGames.listPublic')).toEqual(['leagueSlug', 'orgSlug', 'seasonSlug']);
    expect(names('leagueScoreReports.report')).toEqual(['gameId', 'score']);
    expect(names('leagueGames.confirmResult')).toEqual(['expected', 'gameId', 'teamId']);
    expect(names('leagueGames.enterResult')).toEqual(['expected', 'gameId', 'score']);
    expect(names('leagueGames.enterForfeit')).toEqual(['expected', 'forfeitTeamId', 'gameId']);
    expect(names('leagueGames.clearResult')).toEqual(['expected', 'gameId']);
    expect(names('leagueGames.forTeam')).toEqual(['teamId']);
    expect(names('leagueStandings.forSeason')).toEqual(['leagueSlug', 'orgSlug', 'seasonSlug']);
    expect(names('statLines.forGame')).toEqual(['gameId']);
    expect(names('statLines.save')).toEqual(['expected', 'gameId', 'lines', 'teamId']);
    // Whether a player is active, their name, and who saved the line are the server's own.
    expect([...statLineArgs].sort()).toEqual([
      'expected',
      'gameId',
      'lines',
      'rosterEntryId',
      'teamId',
      'values',
    ]);
    expect(names('seasons.setSetsPerGame')).toEqual(['expected', 'seasonId', 'setsPerGame']);
    expect([...minimums].sort()).toEqual([
      'leagues.create',
      'leagues.undoUpdate',
      'leagues.update',
    ]);
  });
});

/** A small seeded generator, so a failing sequence runs again the same way. */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
}

describe.each(PARENTS)('any order of writes to a %s team', (parent) => {
  const SEEDS = Array.from({ length: 16 }, (_, seed) => seed + 1);
  const STEPS = 25;

  test.each(SEEDS)('keeps the stored state equal to the rows (sequence %i)', async (seed) => {
    const pick = randomFrom(seed);
    const world = await worldIn(parent);
    const { t, teamId } = world;
    const firstHolder = new Map<Id<'feeAssessments'>, Id<'rosterEntries'>>();
    let people = 0;

    const newUser = (ctx: MutationCtx) => {
      people += 1;
      return ctx.db.insert('users', {
        authUserId: `auth-sequence-${people}`,
        name: `Player ${people}`,
        adultConfirmedAt: 1,
      });
    };
    const onTeam = (write: (ctx: MutationCtx, team: Doc<'teams'>) => Promise<unknown>) => () =>
      t.run(async (ctx) => {
        await write(ctx, (await ctx.db.get('teams', teamId))!);
      });
    const anEntry = async (ctx: MutationCtx) => {
      const rostered = await ctx.db
        .query('rosterEntries')
        .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'rostered'))
        .collect();
      return rostered.length === 0 ? null : rostered[pick(rostered.length)];
    };
    const join = (withMinor: boolean) =>
      onTeam(async (ctx, team) => {
        const userId = await newUser(ctx);
        const inviteId = await insertTeamInvite(ctx, team, {
          email: `sequence-${people}@example.test`,
          tokenHash: `hash-${people}`,
          expiresAt: Date.now() + DAY,
          invitedByUserId: team.captainUserId,
        });
        await acceptTeamInvite(ctx, inviteId, userId, {
          joinSelf: true,
          minorName: withMinor ? `Minor ${people}` : null,
        });
      });
    const send =
      (type: Parameters<typeof checkoutEvent>[1], options?: Parameters<typeof checkoutEvent>[2]) =>
      async () => {
        const started = (await world.payments()).filter((row) => row.checkoutSessionId);
        if (started.length === 0) return;
        const event = checkoutEvent(started[pick(started.length)], type, options);
        await deliver(world, event);
        if (pick(2) === 0) await deliver(world, event);
      };
    const steps = [
      join(false),
      join(true),
      onTeam(async (ctx, team) => {
        const entry = await anEntry(ctx);
        if (!entry) return;
        people += 1;
        await addMinorEntry(ctx, team, {
          guardianUserId: entry.userId,
          minorName: `Minor ${people}`,
          source: 'guardian',
          addedByUserId: entry.userId,
        });
      }),
      onTeam(async (ctx, team) => {
        const season = await world.getParent(ctx);
        // Only a season has free agents.
        if (isTournament(season)) return;
        const freeAgent = await insertFreeAgent(ctx, season, await newUser(ctx));
        await placeFreeAgent(ctx, freeAgent, team, world.admin.userId);
      }),
      onTeam(async (ctx) => {
        const entry = await anEntry(ctx);
        if (entry) await removeRosterEntry(ctx, entry, world.admin.userId);
      }),
      onTeam(async (ctx) => {
        const entry = await anEntry(ctx);
        const user = entry && (await ctx.db.get('users', entry.userId));
        // The captain stays, so someone can start the payment.
        if (user && user._id !== world.captain.userId) await deleteUserRecord(ctx, user.authUserId);
      }),
      async () => {
        await world.start().catch(() => undefined);
      },
      send('completed'),
      send('completed', { session: { payment_status: 'unpaid' } }),
      send('async_payment_succeeded'),
      send('async_payment_failed'),
      send('expired'),
    ];

    for (let step = 0; step < STEPS; step++) {
      vi.advanceTimersByTime(1_000);
      await steps[pick(steps.length)]();
      const now = await t.run(async (ctx) => ({
        team: (await ctx.db.get('teams', teamId))!,
        parent: await world.getParent(ctx),
        entries: (await ctx.db.query('rosterEntries').collect()).filter(
          ({ status }) => status === 'rostered',
        ),
        assessments: await ctx.db.query('feeAssessments').collect(),
        payments: await ctx.db.query('payments').collect(),
      }));
      const expected = evaluateTeam({
        parent: now.parent,
        teamPrice: now.payments.some(({ paidAt }) => paidAt !== undefined) ? 'paid' : 'due',
        rosteredEntryIds: now.entries.map(({ _id }) => _id),
        assessments: now.assessments,
        paidPlayerPrices: [],
      });
      expect({
        confirmed: now.team.confirmedAt !== undefined,
        unpaidEntryCount: now.team.unpaidEntryCount,
      }).toEqual(expected);

      const named = now.assessments.flatMap(({ rosterEntryId }) => rosterEntryId ?? []);
      expect(new Set(named).size).toBe(named.length);
      const kept = new Map(now.assessments.map((row) => [row._id, row.rosterEntryId]));
      for (const [slot, holder] of firstHolder) {
        // A payment that closes unpaid takes its reserved rows with it.
        if (kept.has(slot)) expect(kept.get(slot)).toBe(holder);
      }
      for (const { _id, status, rosterEntryId } of now.assessments) {
        if (status !== 'reserved' && rosterEntryId && !firstHolder.has(_id)) {
          firstHolder.set(_id, rosterEntryId);
        }
      }
      const reasons = await shown(world, world.admin);
      expect(reasons).not.toEqual([]);
      expect(reasons.includes('Confirmed')).toBe(expected.confirmed);
    }
  });
});
