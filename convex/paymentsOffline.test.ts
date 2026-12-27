/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { hashInviteToken } from './lib/inviteToken';
import { PLAYER_PAYMENT_KINDS } from './lib/payments';
import {
  acceptTeamInvite,
  addMinorEntry,
  insertTeamInvite,
  insertTeamWithCaptain,
  removeRosterEntry,
} from './lib/rosterWrites';
import { evaluateTeam } from './lib/teamConfirmation';
import { deleteUserRecord } from './lib/users';
import { markOffline, offlineQuote } from './payments';
import {
  checkoutEvent,
  DAY,
  deliver,
  NOW,
  paymentWorld,
  stubPaymentEnv,
  type PaymentWorld,
} from './paymentWorld.setup';
import { insertLeagueWithProgram } from './test.setup';
import { emailOf, type Person } from './tournamentWorld.setup';

const PLAYER_ONLY = { teamPriceCents: null, playerPriceCents: 6_000 } as const;
const SPLIT = { teamPriceCents: 40_000, playerPriceCents: 3_000 } as const;
const UNSETTLED = { session: { payment_status: 'unpaid' } };
const SEASON_SLUGS = { orgSlug: 'org-a', leagueSlug: 'coed-4s', seasonSlug: 'summer-2030' };
/** The season starts on 2030-06-01. */
const FIRST_MOMENT_OF_START = Date.parse('2030-06-01T12:00:00Z');

type Target = { teamId: Id<'teams'> } | { rosterEntryId: Id<'rosterEntries'> };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const team = (world: PaymentWorld): Target => ({ teamId: world.teamId });

const mark = (world: PaymentWorld, target: Target = team(world), who = world.leagueOrganizer) =>
  world.as(who).mutation(api.payments.markOffline, target);

const quote = (world: PaymentWorld, target: Target = team(world), who = world.leagueOrganizer) =>
  world.as(who).query(api.payments.offlineQuote, target);

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? failure.data : (failure as Error).message;
}

/** A refusal is a `ConvexError`; any other error is a crash. */
function ignoreRefusal(error: unknown): void {
  if (!(error instanceof ConvexError)) throw error;
}

const newest = async (world: PaymentWorld) => (await world.payments()).at(-1)!;

const marks = (world: PaymentWorld) =>
  world.t.run((ctx) => ctx.db.query('offlinePayments').collect());

const assessments = (world: PaymentWorld) =>
  world.t.run((ctx) => ctx.db.query('feeAssessments').collect());

const amounts = async (world: PaymentWorld) =>
  (await world.billed()).fees.map(({ reason, amountCents }) => [reason, amountCents]);

const rowOf = async (world: PaymentWorld) =>
  (await world
    .as(world.leagueOrganizer)
    .query(api.seasons.getOrganizerView, SEASON_SLUGS))!.teams.find(
    ({ teamId }) => teamId === world.teamId,
  )!;

async function confirmation(world: PaymentWorld) {
  const { confirmed, reasons } = await rowOf(world);
  return confirmed ? ['Confirmed'] : reasons.map(({ text }) => text);
}

async function accept(world: PaymentWorld, who: Person): Promise<Id<'rosterEntries'>> {
  const token = `token-${who.name}`;
  await world.t.run(async (ctx) => {
    await insertTeamInvite(ctx, (await ctx.db.get('teams', world.teamId))!, {
      email: emailOf(who.name),
      tokenHash: await hashInviteToken(token),
      expiresAt: Date.now() + DAY,
      invitedByUserId: world.captain.userId,
    });
  });
  await world.as(who).mutation(api.teamInvites.accept, { token });
  return world.entryOf(who);
}

async function payForTeam(world: PaymentWorld) {
  await world.start();
  await deliver(world, checkoutEvent(await newest(world), 'completed'));
}

const remove = (world: PaymentWorld, rosterEntryId: Id<'rosterEntries'>) =>
  world.as(world.captain).mutation(api.rosterEntries.remove, { rosterEntryId });

/** Everything a mark writes or changes. */
const stored = (world: PaymentWorld) =>
  world.t.run(async (ctx) => ({
    marks: await ctx.db.query('offlinePayments').collect(),
    payments: await ctx.db.query('payments').collect(),
    places: await ctx.db.query('feeAssessments').collect(),
    fees: await ctx.db.query('billedFees').collect(),
    groups: await ctx.db.query('billedFeeGroups').collect(),
    teams: await ctx.db.query('teams').collect(),
  }));

describe('a team marked paid offline', () => {
  test('bills the organization the fee a Checkout would carry, once, and counts as paid', async () => {
    const world = await paymentWorld({ rostered: 2 });
    expect(await rowOf(world)).toMatchObject({ teamPrice: 'due' });

    expect(await mark(world)).toEqual({ feeCents: 2_000 });

    const { fees, groups } = await world.billed();
    const [marked, ...others] = await marks(world);
    expect(others).toEqual([]);
    expect(marked).toMatchObject({
      organizationId: world.a,
      seasonId: world.season,
      teamId: world.teamId,
      kind: 'team',
      base: 40_000,
      bps: 500,
      floorCents: 200,
      count: 4,
      percentPart: 2_000,
      floorPart: 800,
      owed: 2_000,
      entriesBilled: 2,
      slotsBilled: 2,
      billedFeeId: fees[0]._id,
      markedByUserId: world.leagueOrganizer.userId,
      markedAt: expect.any(Number) as number,
    });
    expect(marked).not.toHaveProperty('rosterEntryId');
    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({
      organizationId: world.a,
      seasonId: world.season,
      reason: 'offline',
      offlinePaymentId: marked._id,
      amountCents: 2_000,
      base: 40_000,
      bps: 500,
      floorCents: 200,
      count: 4,
    });
    expect(groups).toMatchObject([
      { reason: 'offline', count: 1, amountCents: 2_000, status: 'pending' },
    ]);
    expect(await world.places()).toEqual([
      'entry billed',
      'entry billed',
      'slot billed',
      'slot billed',
    ]);
    for (const place of await assessments(world)) {
      expect(place).toMatchObject({ offlinePaymentId: marked._id, billedFeeId: fees[0]._id });
    }
    expect(await world.payments()).toEqual([]);
    expect(await world.calls()).toEqual([]);
    expect(await rowOf(world)).toMatchObject({ teamPrice: 'paid_offline' });
    expect(await confirmation(world)).toEqual(['Needs 2 more players']);
  });

  test('gives its places to the next players with no new fee, and bills the one after them', async () => {
    const world = await paymentWorld({ rostered: 2 });
    await mark(world);

    await accept(world, world.player);
    await accept(world, world.rival);

    expect(await confirmation(world)).toEqual(['Confirmed']);
    expect(await amounts(world)).toEqual([['offline', 2_000]]);

    await accept(world, world.rivalPlayer);
    expect(await confirmation(world)).toEqual(['Confirmed']);
    expect(await amounts(world)).toEqual([
      ['offline', 2_000],
      ['team_only_late_addition', 200],
    ]);
  });

  test('reads paid to the captain, whose Checkout is then refused with no Stripe call', async () => {
    const world = await paymentWorld({ feeShownToPayer: true });
    expect(await world.teamPayment()).toMatchObject({ state: 'due', amountCents: 42_000 });

    await mark(world);

    expect(await world.teamPayment()).toEqual({
      state: 'paid',
      paidOffline: true,
      paymentId: null,
      priceCents: 40_000,
      amountCents: 40_000,
      availability: 'available',
    });
    expect(await refusal(world.start())).toEqual({ code: 'already_paid' });
    expect(await world.calls()).toEqual([]);
    expect(await world.payments()).toEqual([]);
  });

  test('bills the whole fee, which a Checkout would split between the charge and a shortfall', async () => {
    const short = { teamPriceCents: 850, rostered: 6 };
    const online = await paymentWorld(short);
    await payForTeam(online);
    const payment = await newest(online);

    const world = await paymentWorld(short);
    await mark(world);

    expect(await marks(world)).toMatchObject([{ count: 6, owed: 1_200 }]);
    expect(await amounts(world)).toEqual([['offline', 1_200]]);
    expect([payment.carried, payment.shortfall]).toEqual([800, 400]);
  });

  test.each([
    { teamPriceCents: 40_000, rostered: 1, feeShownToPayer: false },
    { teamPriceCents: 40_000, rostered: 6, feeShownToPayer: true },
    { teamPriceCents: 850, rostered: 4, feeShownToPayer: false },
    { teamPriceCents: 850, rostered: 6, feeShownToPayer: true },
    { teamPriceCents: 4_010, rostered: 5, feeShownToPayer: false, feeFloorCents: 40 },
    { teamPriceCents: 40_000, rostered: 3, feeShownToPayer: false, feeFloorCents: 1_000 },
  ])('owes what a Checkout of the same team owes (%o)', async (options) => {
    const online = await paymentWorld(options);
    await payForTeam(online);
    const payment = await newest(online);
    const world = await paymentWorld(options);

    expect((await quote(world)).feeCents).toBe(payment.owed);
    expect(await mark(world)).toEqual({ feeCents: payment.owed });

    const { count, percentPart, floorPart, owed, entriesCarried, slotsCarried } = payment;
    expect(await marks(world)).toMatchObject([
      {
        ...{ count, percentPart, floorPart, owed },
        entriesBilled: entriesCarried,
        slotsBilled: slotsCarried,
      },
    ]);
  });

  test('writes its places and no billed fee when the season copied no fee', async () => {
    const world = await paymentWorld({ rostered: 2 });
    await world.t.run((ctx) =>
      ctx.db.patch('seasons', world.season, { feePercentBps: 0, feeFloorCents: 0 }),
    );
    expect(await quote(world)).toMatchObject({ feeCents: 0, refusal: null });

    expect(await mark(world)).toEqual({ feeCents: 0 });

    const [marked] = await marks(world);
    expect(marked).toMatchObject({ owed: 0 });
    expect(marked).not.toHaveProperty('billedFeeId');
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
    expect(await world.places()).toEqual([
      'entry billed',
      'entry billed',
      'slot billed',
      'slot billed',
    ]);
    for (const place of await assessments(world)) {
      expect(place.offlinePaymentId).toBe(marked._id);
    }
  });

  test('covers no place that a player’s own payment has paid for', async () => {
    const world = await paymentWorld({ ...SPLIT, rostered: 1 });
    const entryId = await world.join(world.player);
    await world.startPlayer(world.player, entryId);
    await deliver(world, checkoutEvent(await newest(world), 'completed'));

    await mark(world);

    expect(await marks(world)).toMatchObject([{ count: 3, entriesBilled: 1, slotsBilled: 2 }]);
  });
});

describe('a roster entry marked paid offline', () => {
  async function playerWorld(options: Parameters<typeof paymentWorld>[0] = PLAYER_ONLY) {
    const world = await paymentWorld(options);
    const rosterEntryId = await world.join(world.player);
    return { world, rosterEntryId };
  }
  const placeOf = async (world: PaymentWorld, rosterEntryId: Id<'rosterEntries'>) =>
    (await assessments(world)).filter((row) => row.rosterEntryId === rosterEntryId);

  test('bills the fee of one player price, and reads paid offline to the player and the managers', async () => {
    const { world, rosterEntryId } = await playerWorld();
    const seen = async (who: Person) => (await world.playerPayments(who))!;

    expect(await mark(world, { rosterEntryId })).toEqual({ feeCents: 300 });

    const { fees } = await world.billed();
    const [marked] = await marks(world);
    expect(marked).toMatchObject({
      kind: 'player',
      rosterEntryId,
      base: 6_000,
      count: 1,
      owed: 300,
      entriesBilled: 1,
      slotsBilled: 0,
    });
    expect(fees).toMatchObject([
      { reason: 'offline', amountCents: 300, offlinePaymentId: marked._id },
    ]);
    expect(await placeOf(world, rosterEntryId)).toMatchObject([
      { status: 'billed', offlinePaymentId: marked._id, billedFeeId: fees[0]._id },
    ]);
    expect((await seen(world.player)).own).toMatchObject([
      { state: 'paid', paidOffline: true, active: true, paymentId: null, amountCents: 6_000 },
    ]);
    for (const who of [world.captain, world.leagueOrganizer, world.admin]) {
      const { rows } = await seen(who);
      expect(rows!.find((row) => row.rosterEntryId === rosterEntryId)).toEqual({
        rosterEntryId,
        state: 'paid',
        paidOffline: true,
      });
    }
    expect(await refusal(world.startPlayer(world.player, rosterEntryId))).toEqual({
      code: 'already_paid',
    });
    expect(await world.calls()).toEqual([]);
  });

  test('confirms the team once every player price is paid, online or offline', async () => {
    const world = await paymentWorld({ ...PLAYER_ONLY, minimumRosterSize: 2 });
    await world.join(world.player);
    await world.startPlayer(world.captain, await world.entryOf(world.captain));
    await deliver(world, checkoutEvent(await newest(world), 'completed'));
    expect(await confirmation(world)).toEqual(['Fee due for 1 player']);

    await mark(world, { rosterEntryId: await world.entryOf(world.player) });

    expect(await confirmation(world)).toEqual(['Confirmed']);
  });

  test('with a team price too, bills only the percentage where the team has paid for the place', async () => {
    for (const payTeam of [payForTeam, mark]) {
      const { world, rosterEntryId } = await playerWorld(SPLIT);
      await payTeam(world);
      const before = await placeOf(world, rosterEntryId);

      expect(await mark(world, { rosterEntryId })).toEqual({ feeCents: 150 });

      expect((await marks(world)).at(-1)).toMatchObject({ count: 0, owed: 150, entriesBilled: 0 });
      expect(await placeOf(world, rosterEntryId)).toEqual(before);
    }
  });

  test('with a team price too, bills the floor for a place nobody has paid for', async () => {
    const { world, rosterEntryId } = await playerWorld(SPLIT);

    expect(await mark(world, { rosterEntryId })).toEqual({ feeCents: 200 });

    expect(await marks(world)).toMatchObject([{ count: 1, owed: 200, entriesBilled: 1 }]);
    expect(await placeOf(world, rosterEntryId)).toMatchObject([{ status: 'billed' }]);
  });

  test('takes a free place first, so the organization is not billed for it again', async () => {
    const { world, rosterEntryId } = await playerWorld(SPLIT);
    await world.t.run((ctx) =>
      ctx.db.insert('feeAssessments', {
        organizationId: world.a,
        seasonId: world.season,
        teamId: world.teamId,
        rosterEntryId: undefined,
        status: 'prepaid_slot',
      }),
    );
    await world.t.run(async (ctx) => {
      const captain = await ctx.db.query('rosterEntries').first();
      await ctx.db.insert('feeAssessments', {
        organizationId: world.a,
        seasonId: world.season,
        teamId: world.teamId,
        rosterEntryId: captain!._id,
        status: 'carried',
      });
    });

    await mark(world, { rosterEntryId });

    expect(await marks(world)).toMatchObject([{ count: 0, owed: 150 }]);
    expect(await placeOf(world, rosterEntryId)).toMatchObject([{ status: 'prepaid_slot' }]);
  });

  test.each([
    { ...PLAYER_ONLY, playerPriceCents: 6_000 },
    { ...PLAYER_ONLY, playerPriceCents: 3_000, feeShownToPayer: true },
    { ...PLAYER_ONLY, playerPriceCents: 210 },
    SPLIT,
  ])('owes what a Checkout of the same entry owes (%o)', async (options) => {
    const online = await playerWorld(options);
    await online.world.startPlayer(online.world.player, online.rosterEntryId);
    const { owed, count } = await newest(online.world);
    const { world, rosterEntryId } = await playerWorld(options);

    expect((await quote(world, { rosterEntryId })).feeCents).toBe(owed);
    expect(await mark(world, { rosterEntryId })).toEqual({ feeCents: owed });

    expect(await marks(world)).toMatchObject([{ owed, count }]);
  });

  test('gives the place, and not the price, to the next player when the first leaves early', async () => {
    const { world, rosterEntryId } = await playerWorld();
    await mark(world, { rosterEntryId: await world.entryOf(world.captain) });
    await mark(world, { rosterEntryId });
    const [, { _id: offlinePaymentId }] = await marks(world);

    await remove(world, rosterEntryId);
    expect((await assessments(world)).at(-1)).toMatchObject({
      status: 'billed',
      offlinePaymentId,
    });
    const next = await accept(world, world.rival);

    const own = (await world.playerPayments(world.rival))!.own;
    expect(own).toMatchObject([{ rosterEntryId: next, state: 'due', active: true }]);
    expect(await mark(world, { rosterEntryId: next })).toEqual({ feeCents: 300 });
    expect((await marks(world)).map(({ count }) => count)).toEqual([1, 1, 0]);
  });

  test('stays billed when the player is removed after the start, or deletes their account', async () => {
    const { world, rosterEntryId } = await playerWorld();
    await mark(world, { rosterEntryId });
    const kept = await stored(world);
    vi.setSystemTime(FIRST_MOMENT_OF_START);

    await remove(world, rosterEntryId);
    await world.t.run((ctx) => deleteUserRecord(ctx, world.player.authUserId));
    await world.t.run((ctx) => deleteUserRecord(ctx, world.leagueOrganizer.authUserId));

    const now = await stored(world);
    expect(now.marks).toEqual(kept.marks);
    expect(now.fees).toEqual(kept.fees);
    expect(now.groups).toEqual(kept.groups);
    expect(now.places).toEqual(kept.places);
  });
});

describe('the next platform bill', () => {
  test('groups a season’s offline fees, and gives the group’s sum', async () => {
    const world = await paymentWorld({ ...SPLIT, playerPriceCents: 6_000, rostered: 2 });
    await mark(world);
    await mark(world, { rosterEntryId: await world.entryOf(world.captain) });

    expect(
      await world.as(world.admin).query(api.billing.nextBill, { organizationId: world.a }),
    ).toEqual({
      groups: [
        {
          leagueName: 'Coed 4s',
          seasonName: 'Summer 2030',
          reason: 'offline',
          count: 2,
          amountCents: 2_300,
        },
      ],
      totalCents: 2_300,
      more: false,
    });
  });
});

describe('payments.offlineQuote', () => {
  test('names the team, its price, and the fee, and follows the roster', async () => {
    const world = await paymentWorld({ teamPriceCents: 850, rostered: 4 });
    expect(await quote(world)).toEqual({
      name: 'Sand Sharks',
      priceCents: 850,
      feeCents: 800,
      refusal: null,
      viewerIsOrgAdmin: false,
    });

    await accept(world, world.player);

    expect(await quote(world, team(world), world.admin)).toMatchObject({
      feeCents: 1_000,
      viewerIsOrgAdmin: true,
    });
    expect(await mark(world)).toEqual({ feeCents: 1_000 });
  });

  test('names the player, or the minor and not the guardian', async () => {
    const world = await paymentWorld(PLAYER_ONLY);
    const player = await world.join(world.player);
    const minor = await world.join(world.guardian, 'Leo Ray');
    expect(await quote(world, { rosterEntryId: player })).toMatchObject({
      name: 'Name player',
      priceCents: 6_000,
      feeCents: 300,
    });
    expect(await quote(world, { rosterEntryId: minor })).toMatchObject({ name: 'Leo Ray' });
  });
});

describe('a mark is refused, and writes nothing', () => {
  async function expectRefused(world: PaymentWorld, target: Target, expected: object) {
    const before = await stored(world);
    expect((await quote(world, target)).refusal).toEqual(expected);
    expect((await quote(world, target)).feeCents).toBeNull();
    expect(await refusal(mark(world, target))).toEqual(expected);
    expect(await stored(world)).toEqual(before);
  }

  test('for a removed entry', async () => {
    const world = await paymentWorld(PLAYER_ONLY);
    const rosterEntryId = await world.join(world.player);
    await remove(world, rosterEntryId);
    await expectRefused(world, { rosterEntryId }, { code: 'not_rostered' });
  });

  test('where there is no such price', async () => {
    const playerOnly = await paymentWorld(PLAYER_ONLY);
    await expectRefused(playerOnly, team(playerOnly), { code: 'not_priced' });
    expect((await quote(playerOnly)).priceCents).toBeNull();
    const teamOnly = await paymentWorld();
    const rosterEntryId = await teamOnly.entryOf(teamOnly.captain);
    await expectRefused(teamOnly, { rosterEntryId }, { code: 'not_priced' });
    const free = await paymentWorld({ teamPriceCents: null });
    await expectRefused(free, team(free), { code: 'not_priced' });
  });

  test('for a tournament team and its entries, whatever the tournament charges', async () => {
    const world = await paymentWorld({ parent: 'tournament', teamPriceCents: 8_000 });
    const rosterEntryId = await world.entryOf(world.captain);
    const notPriced = { code: 'not_priced' } as const;
    for (const playerPriceCents of [undefined, 3_000]) {
      await world.patchParent({ playerPriceCents });
      for (const target of [team(world), { rosterEntryId }]) {
        for (const who of [world.admin, world.assignedOrganizer]) {
          expect(await refusal(mark(world, target, who))).toEqual(notPriced);
          expect(await quote(world, target, who)).toMatchObject({
            priceCents: null,
            feeCents: null,
            refusal: notPriced,
          });
        }
        expect(await refusal(mark(world, target, world.otherOrganizer))).toEqual({
          code: FORBIDDEN_CODE,
        });
      }
    }
    expect(await marks(world)).toEqual([]);
    expect(await world.places()).toEqual([]);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  });

  test('for a team that paid online, or is marked already', async () => {
    const online = await paymentWorld();
    await payForTeam(online);
    await expectRefused(online, team(online), { code: 'already_paid' });
    const marked = await paymentWorld();
    await mark(marked);
    await expectRefused(marked, team(marked), { code: 'already_paid' });
  });

  test('for an entry that paid online, or is marked already', async () => {
    const world = await paymentWorld(PLAYER_ONLY);
    const online = await world.entryOf(world.captain);
    await world.startPlayer(world.captain, online);
    await deliver(world, checkoutEvent(await newest(world), 'completed'));
    await expectRefused(world, { rosterEntryId: online }, { code: 'already_paid' });
    const rosterEntryId = await world.join(world.player);
    await mark(world, { rosterEntryId });
    await expectRefused(world, { rosterEntryId }, { code: 'already_paid' });
  });

  test('while the team’s Checkout is open, or its bank payment is processing', async () => {
    const world = await paymentWorld();
    await world.start();
    await expectRefused(world, team(world), { code: 'payment_in_progress' });
    await deliver(world, checkoutEvent(await newest(world), 'completed', UNSETTLED));
    await expectRefused(world, team(world), { code: 'payment_processing' });
    await deliver(world, checkoutEvent(await newest(world), 'async_payment_failed'));
    expect(await mark(world)).toEqual({ feeCents: 2_000 });
  });

  test('while the player’s Checkout is open, or their bank payment is processing', async () => {
    for (const paysForPlace of [true, false]) {
      const world = await paymentWorld(SPLIT);
      if (!paysForPlace) await payForTeam(world);
      const rosterEntryId = await world.entryOf(world.captain);
      await world.startPlayer(world.captain, rosterEntryId);
      expect((await newest(world)).count).toBe(paysForPlace ? 1 : 0);
      await expectRefused(world, { rosterEntryId }, { code: 'payment_in_progress' });
      await deliver(world, checkoutEvent(await newest(world), 'completed', UNSETTLED));
      await expectRefused(world, { rosterEntryId }, { code: 'payment_processing' });
      await deliver(world, checkoutEvent(await newest(world), 'async_payment_failed'));
      expect(await mark(world, { rosterEntryId })).toEqual({
        feeCents: paysForPlace ? 200 : 150,
      });
    }
  });

  test('while the team’s payment holds the entry’s place, or a free one it could take', async () => {
    const world = await paymentWorld(SPLIT);
    await world.start();
    const held = await world.entryOf(world.captain);
    const waiting = await world.join(world.player);
    for (const rosterEntryId of [held, waiting]) {
      await expectRefused(
        world,
        { rosterEntryId },
        { code: 'payment_in_progress', teamPayment: 'open' },
      );
    }
    await deliver(world, checkoutEvent(await newest(world), 'completed', UNSETTLED));
    for (const rosterEntryId of [held, waiting]) {
      await expectRefused(
        world,
        { rosterEntryId },
        { code: 'payment_in_progress', teamPayment: 'processing' },
      );
    }
  });

  test('while the organization has no Stripe account to bill', async () => {
    const world = await paymentWorld();
    for (const status of ['creating', 'onboarding'] as const) {
      await world.setAccountStatus(status);
      await expectRefused(world, team(world), { code: 'billing_unavailable' });
    }
    await world.t.run(async (ctx) => {
      for (const { _id } of await ctx.db.query('connectedAccounts').collect()) {
        await ctx.db.delete('connectedAccounts', _id);
      }
    });
    await expectRefused(world, team(world), { code: 'billing_unavailable' });
  });

  test('but not while Stripe has only paused the account’s card payments', async () => {
    const world = await paymentWorld();
    await world.setAccountStatus('restricted');
    expect(await mark(world)).toEqual({ feeCents: 2_000 });
  });

  test('in the order the first reason to refuse comes', async () => {
    const world = await paymentWorld(SPLIT);
    const rosterEntryId = await world.join(world.player);
    await world.setAccountStatus('onboarding');
    await expectRefused(world, { rosterEntryId }, { code: 'billing_unavailable' });
    await world.setAccountStatus('active');
    await world.startPlayer(world.player, rosterEntryId);
    await world.setAccountStatus('onboarding');
    await expectRefused(world, { rosterEntryId }, { code: 'payment_in_progress' });
    await deliver(world, checkoutEvent(await newest(world), 'completed', UNSETTLED));
    await expectRefused(world, { rosterEntryId }, { code: 'payment_processing' });
    await deliver(world, checkoutEvent(await newest(world), 'async_payment_succeeded'));
    await expectRefused(world, { rosterEntryId }, { code: 'already_paid' });
    await world.t.run((ctx) =>
      ctx.db.patch('seasons', world.season, { playerPriceCents: undefined }),
    );
    await expectRefused(world, { rosterEntryId }, { code: 'not_priced' });
    await remove(world, rosterEntryId);
    await expectRefused(world, { rosterEntryId }, { code: 'not_rostered' });
  });
});

describe('who may mark', () => {
  test('org admins and the league’s organizers, and nobody else, for a team or an entry', async () => {
    const world = await paymentWorld(SPLIT);
    const rosterEntryId = await world.join(world.player);
    const otherLeague = await world.t.run(async (ctx) => {
      const organizer = (await ctx.db.query('memberships').collect()).find(
        ({ userId }) => userId === world.otherOrganizer.userId,
      )!;
      const [league] = await ctx.db.query('leagues').collect();
      const { organizationId, sport, locationIds, playersPerSide, gender, level } = league;
      const leagueId = await insertLeagueWithProgram(ctx, {
        ...{ organizationId, sport, locationIds, playersPerSide, gender, level },
        ...{ name: 'Other League', slug: 'other-league', searchText: 'other league' },
        ageGroup: league.ageGroup,
      });
      await ctx.db.patch('memberships', organizer._id, { leagueIds: [leagueId] });
      return leagueId;
    });
    expect(otherLeague).toBeDefined();
    const before = await stored(world);
    for (const target of [team(world), { rosterEntryId }]) {
      for (const who of [
        world.captain,
        world.player,
        world.rival,
        world.otherOrganizer,
        world.assignedOrganizer,
        world.foreignAdmin,
      ]) {
        expect(await refusal(mark(world, target, who)), who.name).toEqual({ code: FORBIDDEN_CODE });
        expect(await refusal(quote(world, target, who)), who.name).toEqual({
          code: FORBIDDEN_CODE,
        });
      }
      expect(await refusal(world.t.mutation(api.payments.markOffline, target))).toBe(
        'Sign in required',
      );
      expect(await refusal(world.t.query(api.payments.offlineQuote, target))).toBe(
        'Sign in required',
      );
    }
    expect(await stored(world)).toEqual(before);

    await mark(world, team(world), world.admin);
    await mark(world, { rosterEntryId }, world.leagueOrganizer);
    expect(await marks(world)).toHaveLength(2);
  });

  test('an unknown team or entry looks like someone else’s', async () => {
    const world = await paymentWorld(SPLIT);
    const rosterEntryId = await world.join(world.player);
    await world.t.run(async (ctx) => {
      await ctx.db.delete('rosterEntries', rosterEntryId);
    });
    expect(await refusal(mark(world, { rosterEntryId }))).toEqual({ code: FORBIDDEN_CODE });
    await world.t.run((ctx) => ctx.db.delete('teams', world.teamId));
    expect(await refusal(mark(world))).toEqual({ code: FORBIDDEN_CODE });
  });

  test('a mark is for one team or for one entry', async () => {
    const world = await paymentWorld(SPLIT);
    const rosterEntryId = await world.entryOf(world.captain);
    for (const target of [{}, { teamId: world.teamId, rosterEntryId }]) {
      expect(await refusal(mark(world, target as Target))).toMatch(/one team or.*one roster entry/);
      expect(await refusal(quote(world, target as Target))).toMatch(
        /one team or.*one roster entry/,
      );
    }
    expect(await marks(world)).toEqual([]);
  });

  test('neither function takes anything but the team or the entry', () => {
    const argsOf = (fn: unknown): unknown =>
      JSON.parse((fn as { exportArgs: () => string }).exportArgs());
    const idOf = (tableName: string) => ({ fieldType: { type: 'id', tableName }, optional: true });
    for (const fn of [markOffline, offlineQuote]) {
      expect(argsOf(fn)).toEqual({
        type: 'object',
        value: { teamId: idOf('teams'), rosterEntryId: idOf('rosterEntries') },
      });
    }
  });

  test('only the league’s staff are told they may, and no teammate or opponent learns who paid', async () => {
    const world = await paymentWorld(SPLIT);
    const rosterEntryId = await world.join(world.player);
    await world.join(world.traveller);
    await world.t.run(async (ctx) => {
      await insertTeamWithCaptain(ctx, (await ctx.db.get('seasons', world.season))!, {
        name: 'Net Results',
        captainUserId: world.rival.userId,
      });
    });
    await mark(world);
    await mark(world, { rosterEntryId });

    const teammate = await world.playerPayments(world.traveller);
    expect(teammate).not.toHaveProperty('rows');
    expect(teammate).toMatchObject({ own: [{ state: 'due' }] });
    expect(JSON.stringify(teammate)).not.toMatch(/offline/i);
    expect(await refusal(world.playerPayments(world.rival))).toEqual({ code: FORBIDDEN_CODE });
    const page = (who: Person) =>
      world.as(who).query(api.teams.getForMember, { teamId: world.teamId });
    for (const who of [world.traveller, world.rival]) {
      expect(JSON.stringify(await page(who))).not.toMatch(/offline|fee|bill/i);
    }
    expect(JSON.stringify((await page(world.captain))!.roster)).not.toMatch(/offline/i);
    for (const who of [world.leagueOrganizer, world.admin]) {
      expect(JSON.stringify((await page(who))!.roster), who.name).toMatch(/viewerCanMarkOffline/);
    }
  });

  test('the roster offers a mark on the prices that read due, and a mark refuses the rest as paid or processing', async () => {
    const world = await paymentWorld(PLAYER_ONLY);
    const captainsEntry = await world.entryOf(world.captain);
    const openCheckout = await world.join(world.player);
    const processing = await world.join(world.traveller);
    const paidOnline = await world.join(world.guardian);
    const paidOffline = await world.join(world.guardian, 'Leo Ray');
    await world.startPlayer(world.guardian, paidOnline);
    await deliver(world, checkoutEvent(await newest(world), 'completed'));
    await world.startPlayer(world.traveller, processing);
    await deliver(world, checkoutEvent(await newest(world), 'completed', UNSETTLED));
    await world.startPlayer(world.player, openCheckout);
    await mark(world, { rosterEntryId: paidOffline });

    const { roster } = (await world
      .as(world.leagueOrganizer)
      .query(api.teams.getForMember, { teamId: world.teamId }))!;
    const { rows } = (await world.playerPayments(world.leagueOrganizer))!;
    const offered = roster.filter((row) => row.viewerCanMarkOffline);
    const due = [captainsEntry, openCheckout].sort();
    expect(offered.map((row) => row.rosterEntryId).sort()).toEqual(due);
    expect(
      rows!
        .filter(({ state }) => state === 'due')
        .map((row) => row.rosterEntryId)
        .sort(),
    ).toEqual(due);
    const codes = roster.map(async ({ rosterEntryId }) => {
      const { refusal: refused } = await quote(world, { rosterEntryId });
      return [rosterEntryId, refused?.code];
    });
    expect(Object.fromEntries(await Promise.all(codes))).toEqual({
      [captainsEntry]: undefined,
      [openCheckout]: 'payment_in_progress',
      [processing]: 'payment_processing',
      [paidOnline]: 'already_paid',
      [paidOffline]: 'already_paid',
    });
  });

  test('the roster of a team with no player price offers no mark', async () => {
    const world = await paymentWorld();
    await world.join(world.player);
    const page = await world
      .as(world.leagueOrganizer)
      .query(api.teams.getForMember, { teamId: world.teamId });
    expect(page!.roster).toHaveLength(2);
    expect(JSON.stringify(page!.roster)).not.toMatch(/offline/i);
  });
});

describe('a mark and a Checkout of the same price', () => {
  test('whichever is first is the only one, however close together they are', async () => {
    for (const kind of ['team', 'player'] as const) {
      const setUp = async () => {
        const world = await paymentWorld(SPLIT);
        const rosterEntryId = await world.entryOf(world.captain);
        return {
          world,
          marks: () => mark(world, kind === 'team' ? team(world) : { rosterEntryId }),
          starts: () =>
            kind === 'team' ? world.start() : world.startPlayer(world.captain, rosterEntryId),
        };
      };
      for (const order of [
        ['marks', 'starts'],
        ['starts', 'marks'],
        ['marks', 'marks'],
      ] as const) {
        const subject = await setUp();
        const outcomes = await Promise.allSettled(order.map((step) => subject[step]()));

        const label = `${kind}: ${order.join(', ')}`;
        expect(
          outcomes.filter(({ status }) => status === 'fulfilled'),
          label,
        ).toHaveLength(1);
        const { marks: written, payments, fees } = await stored(subject.world);
        expect(written.length + payments.length, label).toBe(1);
        expect(fees, label).toHaveLength(written.length);
      }
    }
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

describe('any order of marking, joining, leaving, and paying', () => {
  const PRICINGS = { TEAM_ONLY: {}, SPLIT, PLAYER_ONLY };
  const RUNS = Object.entries(PRICINGS).flatMap(([name, prices]) =>
    Array.from({ length: 8 }, (_, seed) => ({ name, prices, seed: seed + 1 })),
  );
  const STEPS = 40;

  test.each(RUNS)('bills each mark once ($name, sequence $seed)', async ({ prices, seed }) => {
    const pick = randomFrom(seed);
    const world = await paymentWorld(prices);
    const { t, teamId } = world;
    let people = 0;

    const onTeam = (write: (ctx: MutationCtx, row: Doc<'teams'>) => Promise<unknown>) => () =>
      t.run(async (ctx) => {
        await write(ctx, (await ctx.db.get('teams', teamId))!);
      });
    const anEntry = async (ctx: Pick<MutationCtx, 'db'>) => {
      const rostered = await ctx.db
        .query('rosterEntries')
        .withIndex('by_teamId_and_status', (q) => q.eq('teamId', teamId).eq('status', 'rostered'))
        .collect();
      return rostered.length === 0 ? null : rostered[pick(rostered.length)];
    };
    const send = (type: Parameters<typeof checkoutEvent>[1]) => async () => {
      const started = (await world.payments()).filter((row) => row.checkoutSessionId);
      if (started.length === 0) return;
      await deliver(world, checkoutEvent(started[pick(started.length)], type));
    };
    const join = onTeam(async (ctx, row) => {
      people += 1;
      const userId = await ctx.db.insert('users', {
        authUserId: `auth-offline-${people}`,
        name: `Player ${people}`,
        adultConfirmedAt: 1,
      });
      const inviteId = await insertTeamInvite(ctx, row, {
        email: `offline-${people}@example.test`,
        tokenHash: `hash-${people}`,
        expiresAt: Date.now() + DAY,
        invitedByUserId: row.captainUserId,
      });
      await acceptTeamInvite(ctx, inviteId, userId, {
        joinSelf: true,
        minorName: pick(3) === 0 ? `Minor ${people}` : null,
      });
    });
    const markEntry = async () => {
      const entry = await t.run((ctx) => anEntry(ctx));
      if (entry) await mark(world, { rosterEntryId: entry._id }).catch(ignoreRefusal);
    };
    const steps = [
      join,
      join,
      onTeam(async (ctx, row) => {
        const entry = await anEntry(ctx);
        if (!entry) return;
        people += 1;
        await addMinorEntry(ctx, row, {
          guardianUserId: entry.userId,
          minorName: `Minor ${people}`,
          source: 'guardian',
          addedByUserId: entry.userId,
        });
      }),
      onTeam(async (ctx) => {
        const entry = await anEntry(ctx);
        if (entry) await removeRosterEntry(ctx, entry, world.admin.userId);
      }),
      onTeam(async (ctx) => {
        const entry = await anEntry(ctx);
        const user = entry && (await ctx.db.get('users', entry.userId));
        // The captain stays, so someone can start the team payment.
        if (user && user._id !== world.captain.userId) await deleteUserRecord(ctx, user.authUserId);
      }),
      async () => {
        await mark(world).catch(ignoreRefusal);
      },
      markEntry,
      markEntry,
      async () => {
        await world.start().catch(ignoreRefusal);
      },
      async () => {
        const payer = await t.run(async (ctx) => {
          const entry = await anEntry(ctx);
          const user = entry && (await ctx.db.get('users', entry.userId));
          return user && { user, entryId: entry._id };
        });
        if (payer) await world.startPlayer(payer.user, payer.entryId).catch(ignoreRefusal);
      },
      send('completed'),
      send('async_payment_failed'),
      send('expired'),
    ];

    for (let step = 0; step < STEPS; step++) {
      if (step === (STEPS * 3) / 4) vi.setSystemTime(FIRST_MOMENT_OF_START);
      vi.advanceTimersByTime(1_000);
      await steps[pick(steps.length)]();

      const now = await stored(world);
      const { season, entries } = await t.run(async (ctx) => ({
        season: (await ctx.db.get('seasons', world.season))!,
        entries: await ctx.db.query('rosterEntries').collect(),
      }));
      const offlineFees = now.fees.filter(({ reason }) => reason === 'offline');
      expect(
        offlineFees.map(({ offlinePaymentId, amountCents }) => [offlinePaymentId, amountCents]),
      ).toEqual(now.marks.filter(({ owed }) => owed > 0).map(({ _id, owed }) => [_id, owed]));
      for (const row of now.marks) {
        const places = now.places.filter(({ offlinePaymentId }) => offlinePaymentId === row._id);
        for (const { status, billedFeeId } of places) {
          expect([status, billedFeeId]).toEqual(['billed', row.billedFeeId]);
        }
        expect(places.filter(({ releasedAt }) => releasedAt === undefined)).toHaveLength(
          row.entriesBilled + row.slotsBilled,
        );
      }
      for (const group of now.groups) {
        const inGroup = now.fees.filter(({ groupId }) => groupId === group._id);
        expect(group.count).toBe(inGroup.length);
        expect(group.amountCents).toBe(inGroup.reduce((sum, fee) => sum + fee.amountCents, 0));
      }

      const isPlayers = (kind: Doc<'payments'>['kind']) =>
        PLAYER_PAYMENT_KINDS.some((is) => is === kind);
      const settledOrOpen = now.payments.filter(
        ({ status }) => status === 'paid' || status === 'pending',
      );
      const teamPaid = [
        ...settledOrOpen.filter(({ kind }) => kind === 'team'),
        ...now.marks.filter(({ kind }) => kind === 'team'),
      ];
      expect(teamPaid.length).toBeLessThanOrEqual(1);
      const playersPaid = [
        ...settledOrOpen.filter(({ kind }) => isPlayers(kind)),
        ...now.marks.filter(({ kind }) => kind === 'player'),
      ].map(({ rosterEntryId }) => rosterEntryId);
      expect(new Set(playersPaid).size).toBe(playersPaid.length);

      const named = now.places.flatMap(({ rosterEntryId }) => rosterEntryId ?? []);
      expect(new Set(named).size).toBe(named.length);
      const { confirmedAt, unpaidEntryCount } = now.teams.find(({ _id }) => _id === teamId)!;
      const isPaid = (row: object) => !('status' in row) || row.status === 'paid';
      expect({ confirmed: confirmedAt !== undefined, unpaidEntryCount }).toEqual(
        evaluateTeam({
          parent: season,
          teamPrice: !season.teamPriceCents ? 'none' : teamPaid.some(isPaid) ? 'paid' : 'due',
          rosteredEntryIds: entries
            .filter(({ status }) => status === 'rostered')
            .map(({ _id }) => _id),
          assessments: now.places,
          paidPlayerPrices: [
            ...now.payments.filter(({ kind, status }) => isPlayers(kind) && status === 'paid'),
            ...now.marks.filter(({ kind }) => kind === 'player'),
          ],
        }),
      );
    }
  });
});
