/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { NEXT_BILL_GROUP_LIMIT } from './lib/billedFees';
import { refreshTeamConfirmation } from './lib/feeAssessmentWrites';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { hashInviteToken } from './lib/inviteToken';
import {
  addMinorEntry,
  addRosterEntry,
  insertFreeAgent,
  insertTeamInvite,
  insertTeamWithCaptain,
  insertTournamentTeamWithCaptain,
  placeFreeAgent,
  removeRosterEntry,
} from './lib/rosterWrites';
import { feesOf } from './lib/priceWrites';
import { insertDraftTournament, insertSeason } from './lib/tenantWrites';
import { deleteUserRecord } from './lib/users';
import { TEST_FEE_SETTINGS } from './payments/feeSettings';
import {
  checkoutEvent,
  DAY,
  deliver,
  MINUTE,
  NOW,
  OTHER_ACCOUNT,
  paymentWorld,
  stubPaymentEnv,
  type PaymentWorld,
} from './paymentWorld.setup';
import { emailOf, NEW_TOURNAMENT, type Person } from './tournamentWorld.setup';

const SEASON_SLUGS = { orgSlug: 'org-a', leagueSlug: 'coed-4s', seasonSlug: 'summer-2030' };
const FLOOR = 200;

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

const freeWorld = (options: Parameters<typeof paymentWorld>[0] = {}) =>
  paymentWorld({ teamPriceCents: null, minimumRosterSize: 2, ...options });

/** A $8.50 team price that six players' floors do not fit in: $8.00 is carried and $4.00 is not. */
const SHORT = { teamPriceCents: 850, rostered: 6 } as const;

async function shortWorld() {
  const world = await paymentWorld(SHORT);
  await world.start();
  return { world, payment: await world.onlyPayment() };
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

async function confirmation(world: PaymentWorld, teamId = world.teamId) {
  const team = await world.as(world.admin).query(api.teams.getForMember, { teamId });
  const { confirmed, reasons } = team!.confirmation!;
  return confirmed ? ['Confirmed'] : reasons.map(({ text }) => text);
}

/** Who each billed fee is for, in the order it was billed. */
const billedNames = (world: PaymentWorld) =>
  world.t.run(async (ctx) => {
    const names = [];
    for (const { rosterEntryId } of await ctx.db.query('billedFees').collect()) {
      const entry = rosterEntryId && (await ctx.db.get('rosterEntries', rosterEntryId));
      const user = entry && (await ctx.db.get('users', entry.userId));
      names.push(user ? (entry.minorName ?? user.name) : null);
    }
    return names;
  });

const totals = ({ groups }: Awaited<ReturnType<PaymentWorld['billed']>>) =>
  groups.map(({ reason, count, amountCents }) => ({ reason, count, amountCents }));

const freeTotals = (count: number, floor = FLOOR) => [
  { reason: 'free_season', count, amountCents: count * floor },
];

const NOTHING = { fees: [], groups: [] };
const SHORTFALL_TOTALS = [{ reason: 'shortfall', count: 1, amountCents: 400 }];

describe('a free season', () => {
  test('bills the captain’s entry the floor when the team registers', async () => {
    const world = await freeWorld();

    const { fees, groups } = await world.billed();
    const captain = await world.entryOf(world.captain);
    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({
      organizationId: world.a,
      seasonId: world.season,
      reason: 'free_season',
      rosterEntryId: captain,
      amountCents: FLOOR,
      base: 0,
      bps: 500,
      floorCents: FLOOR,
      count: 1,
      groupId: groups[0]._id,
      billedAt: NOW,
    });
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      organizationId: world.a,
      seasonId: world.season,
      reason: 'free_season',
      count: 1,
      amountCents: FLOOR,
      status: 'pending',
      updatedAt: NOW,
    });
    const assessments = await world.t.run((ctx) => ctx.db.query('feeAssessments').collect());
    expect(assessments).toHaveLength(1);
    expect(assessments[0]).toMatchObject({
      rosterEntryId: captain,
      status: 'billed',
      billedFeeId: fees[0]._id,
    });
    expect(assessments[0]).not.toHaveProperty('paymentId');
    expect(await confirmation(world)).toEqual(['Needs 1 more player']);
  });

  test('bills a player who accepts, and confirms the team at its minimum', async () => {
    const world = await freeWorld();

    await accept(world, world.player);

    expect(await billedNames(world)).toEqual(['Name captain', 'Name player']);
    expect(totals(await world.billed())).toEqual(freeTotals(2));
    expect(await confirmation(world)).toEqual(['Confirmed']);
  });

  test('bills a guardian and the minor who joins with them once each', async () => {
    const world = await freeWorld();
    await accept(world, world.guardian, 'Leo Ray');
    expect(await billedNames(world)).toEqual(['Name captain', 'Name guardian', 'Leo Ray']);
    expect(totals(await world.billed())).toEqual(freeTotals(3));
  });

  test('bills a minor added from the team page and a placed free agent once each', async () => {
    const world = await freeWorld();
    await world
      .as(world.captain)
      .mutation(api.rosterEntries.addMinor, { teamId: world.teamId, minorName: 'Leo Ray' });
    await world.as(world.player).mutation(api.freeAgents.register, SEASON_SLUGS);
    expect(totals(await world.billed())).toEqual(freeTotals(2));

    const freeAgentId = await world.t.run(
      async (ctx) => (await ctx.db.query('freeAgents').first())!._id,
    );
    await world
      .as(world.admin)
      .mutation(api.freeAgents.place, { freeAgentId, teamId: world.teamId });

    expect(await billedNames(world)).toEqual(['Name captain', 'Leo Ray', 'Name player']);
    expect(totals(await world.billed())).toEqual(freeTotals(3));
  });

  test('bills nothing for a waiting team until it is promoted', async () => {
    const world = await freeWorld();
    await world.t.run((ctx) => ctx.db.patch('seasons', world.season, { maxTeams: 1 }));
    const waiting = await world
      .as(world.rival)
      .mutation(api.teams.register, { ...SEASON_SLUGS, name: 'Late Lobsters' });
    expect(waiting.status).toBe('waitlisted');
    expect(totals(await world.billed())).toEqual(freeTotals(1));

    const waitlistEntryId = await world.t.run(async (ctx) => {
      await ctx.db.patch('seasons', world.season, { maxTeams: 2 });
      return (await ctx.db.query('waitlistEntries').first())!._id;
    });
    await world.as(world.admin).mutation(api.waitlist.promote, { waitlistEntryId });

    expect(await billedNames(world)).toEqual(['Name captain', 'Name rival']);
    expect(totals(await world.billed())).toEqual(freeTotals(2));
  });

  test('bills nothing for a pending invite or a waiting free agent', async () => {
    const world = await freeWorld();
    await invite(world, world.player);
    await world.as(world.rival).mutation(api.freeAgents.register, SEASON_SLUGS);
    expect(await billedNames(world)).toEqual(['Name captain']);
    expect(totals(await world.billed())).toEqual(freeTotals(1));
  });

  test('bills the floor the season copied, not the one set now', async () => {
    vi.stubEnv('APPLICATION_FEE_FLOOR_CENTS', '300');
    const world = await freeWorld({ rostered: 2 });
    expect(totals(await world.billed())).toEqual(freeTotals(2));

    const dearer = await freeWorld({ feeFloorCents: 350, rostered: 2 });
    expect(totals(await dearer.billed())).toEqual(freeTotals(2, 350));
  });

  test('bills entries that joined with no fee once, at the team’s next roster change', async () => {
    const world = await freeWorld();
    await world.t.run((ctx) =>
      ctx.db.patch('seasons', world.season, { feePercentBps: undefined, feeFloorCents: undefined }),
    );
    await world.join(world.player);
    expect(await billedNames(world)).toEqual(['Name captain']);

    await world.t.run((ctx) => ctx.db.patch('seasons', world.season, feesOf(TEST_FEE_SETTINGS)));
    await world.join(world.rival);

    expect(await billedNames(world)).toEqual(['Name captain', 'Name player', 'Name rival']);
    expect(totals(await world.billed())).toEqual(freeTotals(3));
  });

  test('two players who accept at once are billed once each, in one group', async () => {
    const world = await freeWorld();
    const tokens = [await invite(world, world.player), await invite(world, world.rival)];

    await Promise.all([
      world.as(world.player).mutation(api.teamInvites.accept, { token: tokens[0] }),
      world.as(world.rival).mutation(api.teamInvites.accept, { token: tokens[1] }),
    ]);

    expect((await billedNames(world)).toSorted()).toEqual([
      'Name captain',
      'Name player',
      'Name rival',
    ]);
    expect(totals(await world.billed())).toEqual(freeTotals(3));
  });

  test.each(['removed by the captain', 'whose account is deleted'] as const)(
    'keeps what it billed for a player %s, whose place goes to the next one',
    async (how) => {
      const world = await freeWorld();
      await accept(world, world.player);
      const rows = async () => ({
        ...(await world.billed()),
        assessments: await world.t.run((ctx) => ctx.db.query('feeAssessments').collect()),
      });
      const before = await rows();
      const rosterEntryId = await world.entryOf(world.player);

      if (how === 'whose account is deleted') {
        await world.t.run((ctx) => deleteUserRecord(ctx, world.player.authUserId));
      } else {
        await world.as(world.captain).mutation(api.rosterEntries.remove, { rosterEntryId });
      }

      const after = await rows();
      const [captains, players] = before.assessments;
      expect(after).toEqual({
        ...before,
        assessments: [
          captains,
          { ...players, releasedAt: expect.any(Number) as number },
          after.assessments[2],
        ],
      });
      expect(await confirmation(world)).toEqual(['Needs 1 more player']);
      await accept(world, world.rival);
      expect(totals(await world.billed())).toEqual(freeTotals(2));
      expect(await confirmation(world)).toEqual(['Confirmed']);
    },
  );

  test('with no copied fee settings, bills nothing and never throws, also while an account is deleted', async () => {
    const world = await freeWorld();
    const before = await world.billed();
    await world.t.run((ctx) =>
      ctx.db.patch('seasons', world.season, {
        feePercentBps: undefined,
        feeFloorCents: undefined,
        feeShownToPayer: undefined,
      }),
    );
    await world.join(world.player);
    await world.join(world.rival);

    await world.t.run((ctx) => refreshTeamConfirmation(ctx, world.teamId));
    await world.t.run((ctx) => deleteUserRecord(ctx, world.player.authUserId));

    expect(await world.t.run((ctx) => ctx.db.get('users', world.player.userId))).toBeNull();
    expect(await world.billed()).toEqual(before);
  });

  test('bills a teammate’s unbilled entry inside an account deletion, with nothing but the database', async () => {
    const world = await freeWorld();
    await world.t.run((ctx) => ctx.db.patch('seasons', world.season, { feeFloorCents: undefined }));
    await world.join(world.player);
    await world.join(world.rival);
    await world.t.run((ctx) => ctx.db.patch('seasons', world.season, { feeFloorCents: FLOOR }));

    await world.t.run((ctx) => deleteUserRecord({ db: ctx.db }, world.rival.authUserId));

    expect(await billedNames(world)).toEqual(['Name captain', 'Name player']);
    expect(totals(await world.billed())).toEqual(freeTotals(2));
  });
});

describe('a season or tournament that is not a free season', () => {
  test.each([
    ['a team price', { teamPriceCents: 40_000 }],
    ['a player price', { teamPriceCents: null, playerPriceCents: 3_000 }],
    ['both prices', { teamPriceCents: 40_000, playerPriceCents: 3_000 }],
  ])('bills no entry of a season with %s', async (_, prices) => {
    const world = await paymentWorld({ ...prices, rostered: 2 });
    await accept(world, world.player);
    expect(await world.billed()).toEqual(NOTHING);
  });

  test('bills no entry of a tournament', async () => {
    const world = await paymentWorld();
    await world.t.run(async (ctx) => {
      const teamId = await insertTournamentTeamWithCaptain(
        ctx,
        (await ctx.db.get('tournaments', world.gulf))!,
        { name: 'Sand Crabs', captainUserId: world.captain.userId },
      );
      await addRosterEntry(ctx, (await ctx.db.get('teams', teamId))!, {
        userId: world.player.userId,
        source: 'invite',
        addedByUserId: world.captain.userId,
      });
    });
    expect(await world.billed()).toEqual(NOTHING);
  });
});

describe('the shortfall of a payment', () => {
  test('is billed once when the payment is paid, and names it', async () => {
    const { world, payment } = await shortWorld();
    expect(payment).toMatchObject({ owed: 1200, carried: 800, shortfall: 400 });
    expect(await world.billed()).toEqual(NOTHING);
    const event = checkoutEvent(payment, 'completed');

    expect((await deliver(world, event)).text).toBe('applied');

    const billed = await world.billed();
    expect(billed.fees).toHaveLength(1);
    expect(billed.fees[0]).toMatchObject({
      organizationId: world.a,
      seasonId: world.season,
      reason: 'shortfall',
      paymentId: payment._id,
      amountCents: 400,
      base: 850,
      bps: 500,
      floorCents: FLOOR,
      count: 6,
    });
    expect(billed.fees[0]).not.toHaveProperty('rosterEntryId');
    expect(totals(billed)).toEqual(SHORTFALL_TOTALS);

    expect((await deliver(world, event)).text).toBe('duplicate');
    await deliver(world, checkoutEvent(payment, 'completed'));
    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));
    await world.t.mutation(internal.payments.finishCheck, {
      paymentId: payment._id,
      nextCheckId: await world.t.run((ctx) =>
        ctx.scheduler.runAfter(MINUTE, internal.payments.checkCheckout, { paymentId: payment._id }),
      ),
      sessionId: payment.checkoutSessionId!,
      amountTotal: payment.amount,
      currency: payment.currency,
      paymentIntentId: 'pi_1',
      result: 'paid',
    });
    expect(await world.billed()).toEqual(billed);
  });

  test('is billed once a bank payment settles', async () => {
    const { world, payment } = await shortWorld();
    await deliver(
      world,
      checkoutEvent(payment, 'completed', { session: { payment_status: 'unpaid' } }),
    );
    expect(await world.billed()).toEqual(NOTHING);

    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));

    expect(totals(await world.billed())).toEqual(SHORTFALL_TOTALS);
  });

  test('is billed when the Checkout check finds the payment paid, and a late event adds nothing', async () => {
    const { world, payment } = await shortWorld();
    await world.t.mutation(internal.testing.setFakeCheckoutSession, {
      sessionId: payment.checkoutSessionId!,
      status: 'complete',
      paymentStatus: 'paid',
      paymentIntentStatus: 'succeeded',
    });

    await world.t.action(internal.payments.checkCheckout, { paymentId: payment._id });
    expect(totals(await world.billed())).toEqual(SHORTFALL_TOTALS);
    await deliver(world, checkoutEvent(payment, 'completed'));

    expect(totals(await world.billed())).toEqual(SHORTFALL_TOTALS);
  });

  test('is billed for a player payment too', async () => {
    const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 210 });
    await world.startPlayer(world.captain, await world.entryOf(world.captain));
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
    expect(totals(await world.billed())).toEqual([
      { reason: 'shortfall', count: 1, amountCents: 40 },
    ]);
  });

  test('of 0 bills nothing', async () => {
    const world = await paymentWorld();
    await world.start();
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
    expect((await world.onlyPayment()).status).toBe('paid');
    expect(await world.billed()).toEqual(NOTHING);
  });

  test.each(['async_payment_failed', 'expired'] as const)(
    'is not billed after %s',
    async (type) => {
      const { world, payment } = await shortWorld();
      await deliver(world, checkoutEvent(payment, type));
      await deliver(world, checkoutEvent(payment, 'completed'));
      expect((await world.onlyPayment()).status).not.toBe('paid');
      expect(await world.billed()).toEqual(NOTHING);
    },
  );

  test.each([
    ['another organization’s account', { account: OTHER_ACCOUNT }, 'rejected_mismatch'],
    ['an account no organization has', { account: 'acct_of_nobody' }, 'ignored_unknown_account'],
    ['another amount', { session: { amount_total: 100 } }, 'rejected_mismatch'],
    ['another session', { session: { id: 'cs_made_by_org' } }, 'rejected_mismatch'],
  ])('is not billed by a paid event from %s', async (_, options, answer) => {
    const { world, payment } = await shortWorld();
    expect((await deliver(world, checkoutEvent(payment, 'completed', options))).text).toBe(answer);
    expect(await world.billed()).toEqual(NOTHING);
  });

  test('is not billed by an event with a bad signature', async () => {
    const { world, payment } = await shortWorld();
    const event = checkoutEvent(payment, 'completed');
    expect((await deliver(world, event, { secret: 'wrong' })).status).toBe(400);
    expect(await world.billed()).toEqual(NOTHING);
  });
});

describe('the shortfall of a tournament payment', () => {
  /** A $4.50 team price that the floors of four entries do not fit in: $4.00 is carried and $4.00 is not. */
  async function paidTournament() {
    const world = await paymentWorld({ parent: 'tournament', teamPriceCents: 450, rostered: 4 });
    await world.start();
    const payment = await world.onlyPayment();
    await deliver(world, checkoutEvent(payment, 'completed'));
    return { world, payment };
  }

  /** A tournament of organization B whose first payment left the same fee waiting. */
  const addForeignShortfall = (world: PaymentWorld) =>
    world.t.run(async (ctx) => {
      const { _id: locationId } = (await ctx.db
        .query('locations')
        .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', world.b))
        .first())!;
      const tournamentId = await insertDraftTournament(ctx, world.b, {
        ...NEW_TOURNAMENT,
        name: 'Bay Area Slam',
        slug: 'bay-area-slam',
        locationIds: [locationId],
      });
      await ctx.db.patch('tournaments', tournamentId, {
        teamPriceCents: 450,
        ...feesOf(TEST_FEE_SETTINGS),
      });
      const teamId = await insertTournamentTeamWithCaptain(
        ctx,
        (await ctx.db.get('tournaments', tournamentId))!,
        { name: 'Foghorns', captainUserId: world.rival.userId },
      );
      for (const { userId } of [world.rivalPlayer, world.guardian, world.traveller]) {
        await addRosterEntry(ctx, (await ctx.db.get('teams', teamId))!, {
          userId,
          source: 'invite',
          addedByUserId: world.rival.userId,
        });
      }
      return { teamId, tournamentId };
    });

  test('is billed once, and every row names the tournament and no season', async () => {
    const { world, payment } = await paidTournament();
    expect(payment).toMatchObject({ amount: 450, owed: 800, carried: 400, shortfall: 400 });

    const { fees, groups } = await world.billed();

    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({ reason: 'shortfall', paymentId: payment._id, count: 4 });
    expect(fees[0].amountCents).toBe(400);
    expect(totals({ fees, groups })).toEqual(SHORTFALL_TOTALS);
    const assessments = await world.t.run((ctx) => ctx.db.query('feeAssessments').collect());
    expect(assessments).toHaveLength(4);
    for (const row of [payment, ...assessments, ...fees, ...groups]) {
      expect(row).toMatchObject({ organizationId: world.a, tournamentId: world.gulf });
      expect(row).not.toHaveProperty('seasonId');
    }
  });

  test('joins its own group, never one of another tournament or of a season', async () => {
    const { world } = await paidTournament();
    await world.patchParent({ minimumRosterSize: 4 });
    const secondTeam = await world.addTeam(world.stranger, 'Net Results');
    const { tournamentId, teamId } = await addForeignShortfall(world);
    for (const [who, paidTeam] of [
      [world.rival, teamId],
      [world.stranger, secondTeam],
    ] as const) {
      await world.as(who).action(api.payments.start, { kind: 'team', teamId: paidTeam });
      await deliver(world, checkoutEvent((await world.payments()).at(-1)!, 'completed'));
    }

    const { groups } = await world.billed();
    expect(
      groups.map(({ organizationId, tournamentId: id, count, amountCents }) => [
        organizationId,
        id,
        count,
        amountCents,
      ]),
    ).toEqual([
      [world.a, world.gulf, 2, 800],
      [world.b, tournamentId, 1, 400],
    ]);
    const billOf = (who: Person, organizationId: Id<'organizations'>) =>
      world.as(who).query(api.billing.nextBill, { organizationId });
    expect(await billOf(world.admin, world.a)).toEqual({
      groups: [
        {
          leagueName: 'Org A',
          seasonName: 'Gulf Coast Beach Open',
          tournamentName: 'Gulf Coast Beach Open',
          reason: 'shortfall',
          count: 2,
          amountCents: 800,
        },
      ],
      totalCents: 800,
      more: false,
    });
    expect(await billOf(world.foreignAdmin, world.b)).toEqual({
      groups: [
        {
          leagueName: 'Org B',
          seasonName: 'Bay Area Slam',
          tournamentName: 'Bay Area Slam',
          reason: 'shortfall',
          count: 1,
          amountCents: 400,
        },
      ],
      totalCents: 400,
      more: false,
    });
  });
});

describe('who learns of a billed fee', () => {
  test('no player does: the team page gives a captain, a teammate, and an opponent no fee, price, or bill', async () => {
    const world = await freeWorld();
    await accept(world, world.player);
    await world.t.run(async (ctx) =>
      insertTeamWithCaptain(ctx, (await ctx.db.get('seasons', world.season))!, {
        name: 'Net Results',
        captainUserId: world.rival.userId,
      }),
    );
    for (const who of [world.captain, world.player, world.rival]) {
      const team = await world.as(who).query(api.teams.getForMember, { teamId: world.teamId });
      expect(team?.name).toBe('Sand Sharks');
      expect(JSON.stringify(team)).not.toMatch(/fee|bill|cents|price|amount|shortfall|\$/i);
    }
    expect(await world.playerPayments(world.captain)).toBeNull();
    expect(await world.teamPayment()).toBeNull();
  });
});

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? (failure.data as { code?: unknown }).code : failure;
}

/** A free season of organization A beside the world's own, with one team. */
async function addFreeSeason(
  world: PaymentWorld,
  { name, startDate }: { name: string; startDate: string },
  captain: Id<'users'>,
): Promise<{ seasonId: Id<'seasons'>; teamId: Id<'teams'> }> {
  return world.t.run(async (ctx) => {
    const { leagueId } = (await ctx.db.get('seasons', world.season))!;
    const seasonId = await insertSeason(
      ctx,
      (await ctx.db.get('leagues', leagueId))!,
      {
        name,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        startDate,
        endDate: '2031-12-30',
        registrationDeadline: '2030-05-20',
        playersPerSide: 2,
        minimumRosterSize: 2,
        fees: feesOf(TEST_FEE_SETTINGS),
      },
      'published',
    );
    const teamId = await insertTeamWithCaptain(ctx, (await ctx.db.get('seasons', seasonId))!, {
      name: 'Free Birds',
      captainUserId: captain,
    });
    return { seasonId, teamId };
  });
}

describe('billing.nextBill', () => {
  const nextBill = (world: PaymentWorld, who: Person, organizationId = world.a) =>
    world.as(who).query(api.billing.nextBill, { organizationId });

  test('gives an org admin each season’s fees by reason, by season, with the total', async () => {
    const { world, payment } = await shortWorld();
    await deliver(world, checkoutEvent(payment, 'completed'));
    const { teamId } = await addFreeSeason(
      world,
      { name: 'Spring 2030', startDate: '2030-03-01' },
      world.rival.userId,
    );
    await world.t.run(async (ctx) =>
      addRosterEntry(ctx, (await ctx.db.get('teams', teamId))!, {
        userId: world.rivalPlayer.userId,
        source: 'invite',
        addedByUserId: world.rival.userId,
      }),
    );

    expect(await nextBill(world, world.admin)).toEqual({
      groups: [
        {
          leagueName: 'Coed 4s',
          seasonName: 'Spring 2030',
          reason: 'free_season',
          count: 2,
          amountCents: 400,
        },
        {
          leagueName: 'Coed 4s',
          seasonName: 'Summer 2030',
          reason: 'shortfall',
          count: 1,
          amountCents: 400,
        },
      ],
      totalCents: 800,
      more: false,
    });
    expect(await nextBill(world, world.foreignAdmin, world.b)).toEqual({
      groups: [],
      totalCents: 0,
      more: false,
    });
  });

  test('refuses everyone but the organization’s own admins', async () => {
    const world = await freeWorld();
    for (const who of [
      world.leagueOrganizer,
      world.assignedOrganizer,
      world.foreignAdmin,
      world.captain,
      world.stranger,
    ]) {
      expect(await refusal(nextBill(world, who)), who.name).toBe(FORBIDDEN_CODE);
    }
    expect(
      await refusal(world.t.query(api.billing.nextBill, { organizationId: world.a })),
      'a signed-out caller',
    ).toBe(FORBIDDEN_CODE);
  });

  test('stops at its limit and says that more are waiting', async () => {
    const world = await paymentWorld();
    const addGroups = (count: number) =>
      world.t.run(async (ctx) => {
        for (let index = 0; index < count; index++) {
          await ctx.db.insert('billedFeeGroups', {
            organizationId: world.a,
            seasonId: world.season,
            reason: 'free_season',
            count: 1,
            amountCents: FLOOR,
            status: 'pending',
            updatedAt: NOW,
          });
        }
      });
    await addGroups(NEXT_BILL_GROUP_LIMIT);
    expect(NEXT_BILL_GROUP_LIMIT).toBe(200);
    const full = await nextBill(world, world.admin);
    expect(full).toMatchObject({ totalCents: 40_000, more: false });
    expect(full.groups).toHaveLength(200);

    await addGroups(1);
    const past = await nextBill(world, world.admin);
    expect(past).toMatchObject({ totalCents: 40_000, more: true });
    expect(past.groups).toHaveLength(200);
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

describe('any order of writes', () => {
  const SEEDS = Array.from({ length: 12 }, (_, seed) => seed + 1);
  const STEPS = 30;

  test.each(SEEDS)(
    'bills every free-season place and every paid shortfall once (sequence %i)',
    async (seed) => {
      const pick = randomFrom(seed);
      // A player price too low for the floor, so every paid player payment leaves a shortfall.
      const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 210 });
      const { t } = world;
      const free = await addFreeSeason(
        world,
        { name: 'Fall 2030', startDate: '2030-09-01' },
        world.rival.userId,
      );
      const payers: Person[] = [world.captain];
      let people = 0;

      const newUser = async (ctx: MutationCtx): Promise<Person> => {
        people += 1;
        const name = `sequence-${people}`;
        const authUserId = `auth-${name}`;
        const userId = await ctx.db.insert('users', { authUserId, name, adultConfirmedAt: 1 });
        return { name, authUserId, userId };
      };
      const onFreeTeam =
        (write: (ctx: MutationCtx, team: Doc<'teams'>) => Promise<unknown>) => () =>
          t.run(async (ctx) => {
            await write(ctx, (await ctx.db.get('teams', free.teamId))!);
          });
      const anEntry = async (ctx: MutationCtx) => {
        const rostered = await ctx.db
          .query('rosterEntries')
          .withIndex('by_teamId_and_status', (q) =>
            q.eq('teamId', free.teamId).eq('status', 'rostered'),
          )
          .collect();
        return rostered.length === 0 ? null : rostered[pick(rostered.length)];
      };
      const send = (type: Parameters<typeof checkoutEvent>[1]) => async () => {
        const started = (await world.payments()).filter((row) => row.checkoutSessionId);
        if (started.length === 0) return;
        const event = checkoutEvent(started[pick(started.length)], type);
        await deliver(world, event);
        if (pick(2) === 0) await deliver(world, event);
      };
      const steps = [
        onFreeTeam(async (ctx, team) => {
          const { userId } = await newUser(ctx);
          await addRosterEntry(ctx, team, { userId, source: 'invite', addedByUserId: userId });
        }),
        onFreeTeam(async (ctx, team) => {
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
        onFreeTeam(async (ctx, team) => {
          const season = (await ctx.db.get('seasons', free.seasonId))!;
          const freeAgent = await insertFreeAgent(ctx, season, (await newUser(ctx)).userId);
          await placeFreeAgent(ctx, freeAgent, team, world.admin.userId);
        }),
        onFreeTeam(async (ctx) => {
          const entry = await anEntry(ctx);
          if (entry) await removeRosterEntry(ctx, entry, world.admin.userId);
        }),
        onFreeTeam(async (ctx) => {
          const entry = await anEntry(ctx);
          const user = entry && (await ctx.db.get('users', entry.userId));
          if (user) await deleteUserRecord(ctx, user.authUserId);
        }),
        async () => {
          const payer = await t.run(newUser);
          await world.join(payer);
          payers.push(payer);
        },
        async () => {
          const payer = payers[pick(payers.length)];
          await world.startPlayer(payer, await world.entryOf(payer)).catch(() => undefined);
        },
        send('completed'),
        send('completed'),
        send('async_payment_succeeded'),
        send('async_payment_failed'),
        send('expired'),
      ];

      for (let step = 0; step < STEPS; step++) {
        vi.advanceTimersByTime(1_000);
        await steps[pick(steps.length)]();

        const { fees, groups } = await world.billed();
        const inGroup = (group: Doc<'billedFeeGroups'>) =>
          fees.filter(({ groupId }) => groupId === group._id);
        for (const group of groups) {
          const own = inGroup(group);
          expect(group.count).toBe(own.length);
          expect(group.amountCents).toBe(own.reduce((sum, fee) => sum + fee.amountCents, 0));
          for (const { reason, seasonId, organizationId } of own) {
            expect([reason, seasonId, organizationId]).toEqual([
              group.reason,
              group.seasonId,
              group.organizationId,
            ]);
          }
        }
        expect(new Set(groups.map(({ reason, seasonId }) => `${seasonId} ${reason}`)).size).toBe(
          groups.length,
        );
        expect(groups.flatMap(inGroup)).toHaveLength(fees.length);

        const { entries, places } = await t.run(async (ctx) => ({
          entries: await ctx.db.query('rosterEntries').collect(),
          places: await ctx.db.query('feeAssessments').collect(),
        }));
        const billedPlaces = places.filter(
          ({ status, releasedAt }) => status === 'billed' && releasedAt === undefined,
        );
        const billedEntries = fees.flatMap(({ rosterEntryId }) => rosterEntryId ?? []);
        expect(new Set(billedEntries).size).toBe(billedEntries.length);
        expect(billedPlaces.map(({ billedFeeId }) => billedFeeId).toSorted()).toEqual(
          fees.flatMap(({ _id, rosterEntryId }) => (rosterEntryId ? [_id] : [])).toSorted(),
        );
        for (const { _id, seasonId, status } of entries) {
          if (status !== 'rostered') continue;
          expect(billedPlaces.filter(({ rosterEntryId }) => rosterEntryId === _id)).toHaveLength(
            seasonId === free.seasonId ? 1 : 0,
          );
        }
        const owing = (await world.payments()).filter(
          ({ status, shortfall }) => status === 'paid' && shortfall > 0,
        );
        expect(fees.flatMap(({ paymentId }) => paymentId ?? []).toSorted()).toEqual(
          owing.map(({ _id }) => _id).toSorted(),
        );
      }
    },
  );
});
