/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { insertPlacedFreeAgent } from './lib/rosterWrites';
import { TEAM_MESSAGES } from './lib/teamInput';
import type { OfflineRefusal } from './payments/offline';
import {
  addPlatformBill,
  assessments,
  checkoutEvent,
  deleteAccount,
  deliver,
  freeAgentOf,
  freePlaces,
  homePayment,
  MINUTE,
  NOW,
  organizerPayment,
  organizerRows,
  paidFreeAgent,
  paymentWorld,
  place,
  refusal,
  removeAccount,
  removeFromTeam,
  rosteredEntry,
  SEASON_SLUGS,
  sendBillEvent,
  startFreeAgent,
  stubPaymentEnv,
  written,
  type PaymentWorld,
  type PaymentWorldOptions,
} from './paymentWorld.setup';
import { insertLeagueWithProgram } from './test.setup';
import type { Person } from './tournamentWorld.setup';

const PLAYER_PRICED = {
  teamPriceCents: null,
  playerPriceCents: 6_000,
} as const satisfies PaymentWorldOptions;
const SPLIT = {
  teamPriceCents: 40_000,
  playerPriceCents: 6_000,
} as const satisfies PaymentWorldOptions;
const UNSETTLED = { session: { payment_status: 'unpaid' } };
const FORBIDDEN = { code: FORBIDDEN_CODE };
const SEASON_STARTED = Date.parse('2030-06-05T12:00:00Z');

const mark = (
  { as, leagueOrganizer }: PaymentWorld,
  freeAgentId: Id<'freeAgents'>,
  who: Person = leagueOrganizer,
) => as(who).mutation(api.payments.markOffline, { freeAgentId });

const quote = (
  { as, leagueOrganizer }: PaymentWorld,
  freeAgentId: Id<'freeAgents'>,
  who: Person = leagueOrganizer,
) => as(who).query(api.payments.offlineQuote, { freeAgentId });

const marks = async (world: PaymentWorld) => (await written(world)).offlinePayments;

const amounts = async (world: PaymentWorld) =>
  (await world.billed()).fees.map(({ reason, amountCents }) => [reason, amountCents]);

/** The player waits unpaid for a team. */
async function waitingWorld(options: PaymentWorldOptions = PLAYER_PRICED) {
  const world = await paymentWorld(options);
  return { world, freeAgentId: await freeAgentOf(world, world.player) };
}

/** The player waits, and an organizer has marked them paid offline. */
async function markedWorld(options: PaymentWorldOptions = PLAYER_PRICED) {
  const { world, freeAgentId } = await waitingWorld(options);
  await mark(world, freeAgentId);
  const [marked] = await marks(world);
  return { world, freeAgentId, marked };
}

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

describe('a free agent marked paid offline', () => {
  test('bills the organization the fee of one player price, once, and takes no place of a team', async () => {
    const { world, freeAgentId } = await waitingWorld();

    expect(await mark(world, freeAgentId)).toEqual({ feeCents: 300 });

    const [marked, ...others] = await marks(world);
    const { fees, groups } = await world.billed();
    expect(others).toEqual([]);
    expect(marked).toMatchObject({
      organizationId: world.a,
      seasonId: world.season,
      freeAgentId,
      kind: 'player',
      base: 6_000,
      bps: 500,
      floorCents: 200,
      count: 1,
      percentPart: 300,
      floorPart: 200,
      owed: 300,
      entriesBilled: 0,
      slotsBilled: 0,
      billedFeeId: fees[0]._id,
      markedByUserId: world.leagueOrganizer.userId,
      markedAt: expect.any(Number) as number,
    });
    expect(marked).not.toHaveProperty('teamId');
    expect(marked).not.toHaveProperty('rosterEntryId');
    expect(fees).toHaveLength(1);
    expect(fees[0]).toMatchObject({
      organizationId: world.a,
      seasonId: world.season,
      reason: 'offline',
      offlinePaymentId: marked._id,
      amountCents: 300,
      base: 6_000,
      count: 1,
    });
    expect(groups).toMatchObject([
      {
        seasonId: world.season,
        reason: 'offline',
        count: 1,
        amountCents: 300,
        status: 'pending',
      },
    ]);
    expect(await assessments(world)).toEqual([]);
    expect(await world.payments()).toEqual([]);
    expect(await world.calls()).toEqual([]);
  });

  test('bills the floor when it is larger than the percentage', async () => {
    const { world, freeAgentId } = await waitingWorld({
      ...PLAYER_PRICED,
      playerPriceCents: 3_000,
    });
    expect(await mark(world, freeAgentId)).toEqual({ feeCents: 200 });
    expect(await amounts(world)).toEqual([['offline', 200]]);
  });

  test.each([PLAYER_PRICED, SPLIT, { ...PLAYER_PRICED, feeShownToPayer: true }])(
    'owes what their Checkout would (%o)',
    async (options) => {
      const online = await waitingWorld(options);
      await startFreeAgent(online.world, online.world.player, online.freeAgentId);
      const { count, percentPart, floorPart, owed } = await online.world.onlyPayment();
      const { world, freeAgentId } = await waitingWorld(options);

      expect((await quote(world, freeAgentId)).feeCents).toBe(owed);
      await mark(world, freeAgentId);

      expect(await marks(world)).toMatchObject([{ count, percentPart, floorPart, owed }]);
    },
  );

  test('reads paid offline to the free agent on Home and to the organizers, who see no amount', async () => {
    const { world, freeAgentId } = await waitingWorld({ ...PLAYER_PRICED, feeShownToPayer: true });
    expect(await organizerPayment(world)).toEqual({ state: 'due' });

    await mark(world, freeAgentId);

    // A tab from before a free agent could be marked reads `paid`, and offers to place them.
    expect(await organizerPayment(world)).toEqual({ state: 'paid', paidOffline: true });
    expect(await homePayment(world, world.player)).toEqual({
      state: 'paid',
      paidOffline: true,
      paymentId: null,
      priceCents: 6_000,
      amountCents: 6_000,
      availability: 'available',
    });
    const registerPage = await world
      .as(world.player)
      .query(api.seasons.getForRegistration, SEASON_SLUGS);
    expect(registerPage!.freeAgent).not.toHaveProperty('paymentDue');
    expect(await refusal(startFreeAgent(world, world.player, freeAgentId))).toEqual({
      code: 'already_paid',
    });
    expect(await world.payments()).toEqual([]);
  });

  test('changes nothing for another free agent, who still owes the price and can still pay it', async () => {
    const { world, freeAgentId } = await waitingWorld();
    const other = await freeAgentOf(world, world.traveller);

    await mark(world, freeAgentId);

    expect((await organizerRows(world)).map(({ payment }) => payment)).toEqual([
      { state: 'paid', paidOffline: true },
      { state: 'due' },
    ]);
    expect(await homePayment(world, world.traveller)).toMatchObject({ state: 'due' });
    expect(await refusal(place(world, other))).toMatchObject({ code: 'freeAgentUnpaid' });
    await startFreeAgent(world, world.traveller, other);
    expect((await world.onlyPayment()).freeAgentId).toBe(other);
  });

  test('keeps the mark and its fee when the free agent and the organizer delete their accounts', async () => {
    const { world, marked } = await markedWorld();
    const billed = await world.billed();

    await deleteAccount(world, world.player);
    await deleteAccount(world, world.leagueOrganizer);

    expect((await written(world)).freeAgents).toEqual([]);
    expect(await marks(world)).toEqual([marked]);
    expect(await world.billed()).toEqual(billed);
  });
});

describe('placing a free agent marked paid offline', () => {
  test('hands the mark to the roster entry, which reads paid offline, and bills nothing more', async () => {
    const { world, freeAgentId, marked } = await markedWorld();
    const billed = await world.billed();

    await place(world, freeAgentId);

    const entry = await rosteredEntry(world, world.player);
    expect(await marks(world)).toEqual([
      { ...marked, teamId: world.teamId, rosterEntryId: entry._id },
    ]);
    expect(await assessments(world)).toEqual([
      expect.objectContaining({
        organizationId: world.a,
        seasonId: world.season,
        teamId: world.teamId,
        rosterEntryId: entry._id,
        offlinePaymentId: marked._id,
        billedFeeId: marked.billedFeeId,
        status: 'billed',
      }),
    ]);
    expect(await world.billed()).toEqual(billed);
    expect((await world.playerPayments(world.player))!.own).toMatchObject([
      { state: 'paid', paidOffline: true, active: true, paymentId: null },
    ]);
    expect((await world.playerPayments(world.captain))!.rows).toContainEqual({
      rosterEntryId: entry._id,
      state: 'paid',
      paidOffline: true,
    });
    const paid = { code: 'already_paid' };
    expect(await refusal(world.startPlayer(world.player, entry._id))).toEqual(paid);
    expect(await refusal(startFreeAgent(world, world.player, freeAgentId))).toEqual(paid);
    expect(await refusal(mark(world, freeAgentId))).toEqual(paid);
    expect(
      await refusal(
        world
          .as(world.leagueOrganizer)
          .mutation(api.payments.markOffline, { rosterEntryId: entry._id }),
      ),
    ).toEqual(paid);
    expect(await world.billed()).toEqual(billed);
  });

  test('tells the captain that the mark leaves with them if they are removed', async () => {
    const { world, freeAgentId } = await markedWorld();
    await place(world, freeAgentId);
    const page = await world
      .as(world.captain)
      .query(api.teams.getForMember, { teamId: world.teamId });
    expect(page!.roster.at(-1)).toMatchObject({ placement: { takesPayment: true } });
  });

  test('writes the place with no billed fee when none was owed', async () => {
    const { world, freeAgentId } = await waitingWorld();
    await world.patchParent({ feePercentBps: 0, feeFloorCents: 0 });
    expect(await mark(world, freeAgentId)).toEqual({ feeCents: 0 });
    const [marked] = await marks(world);
    expect(marked).not.toHaveProperty('billedFeeId');

    await place(world, freeAgentId);

    const [written, ...others] = await assessments(world);
    expect(others).toEqual([]);
    expect(written).toMatchObject({ status: 'billed', offlinePaymentId: marked._id });
    expect(written).not.toHaveProperty('billedFeeId');
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  });

  test.each(['restricted', 'with a past-due bill'] as const)(
    'goes on while the organization is %s, because nothing is left to charge or to bill',
    async (state) => {
      const { world, freeAgentId } = await markedWorld();
      if (state === 'restricted') await world.setAccountStatus('restricted');
      else await addPlatformBill(world);

      await place(world, freeAgentId);

      expect(await organizerRows(world)).toEqual([]);
      expect((await rosteredEntry(world, world.player)).teamId).toBe(world.teamId);
    },
  );

  test('completes and confirms the smallest roster', async () => {
    const { world, freeAgentId } = await markedWorld({ ...PLAYER_PRICED, minimumRosterSize: 2 });
    const captainsEntry = { rosterEntryId: await world.entryOf(world.captain) };
    await world.as(world.leagueOrganizer).mutation(api.payments.markOffline, captainsEntry);

    await place(world, freeAgentId);

    const { teams } = await written(world);
    const team = teams.find(({ _id }) => _id === world.teamId)!;
    expect(team.confirmedAt).toBeTypeOf('number');
    expect(team.unpaidEntryCount).toBe(0);
  });

  test('uses up no place the team has paid for', async () => {
    const { world, freeAgentId } = await markedWorld({ ...SPLIT, minimumRosterSize: 4 });
    await world.start();
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
    expect(await freePlaces(world)).toBe(3);

    await place(world, freeAgentId);

    expect(await freePlaces(world)).toBe(3);
    expect(await amounts(world)).toEqual([['offline', 300]]);
  });

  test('a refusal for another reason leaves the mark as it was', async () => {
    const { world, freeAgentId } = await markedWorld();
    await world.t.run((ctx) => ctx.db.patch('seasons', world.season, { maxRosterSize: 1 }));
    const before = await written(world);
    expect(await refusal(place(world, freeAgentId))).toMatchObject({ code: 'teamFull' });
    expect(await written(world)).toEqual(before);
  });

  test('beside the mark, they end waiting and marked, or placed and marked, with one fee', async () => {
    for (const order of [
      ['mark', 'place'],
      ['place', 'mark'],
    ] as const) {
      const { world, freeAgentId } = await waitingWorld();
      const steps = {
        mark: () => mark(world, freeAgentId),
        place: () => place(world, freeAgentId),
      };

      const results = await Promise.all(order.map((step) => refusal(steps[step]())));

      const placed = results[order.indexOf('place')];
      const [marked, ...others] = await marks(world);
      expect(others).toEqual([]);
      expect(await amounts(world)).toEqual([['offline', 300]]);
      if (placed === 'no refusal') {
        expect(marked.teamId).toBe(world.teamId);
      } else {
        expect(placed).toEqual({
          code: 'freeAgentUnpaid',
          message: TEAM_MESSAGES.freeAgentUnpaid,
        });
        expect(marked).not.toHaveProperty('teamId');
      }
      expect(await assessments(world)).toHaveLength(placed === 'no refusal' ? 1 : 0);
    }
  });
});

describe('a placed free agent marked paid offline who is removed', () => {
  test.each([
    { when: 'before the season starts', at: NOW + MINUTE },
    { when: 'after the season starts', at: SEASON_STARTED },
  ])('keeps the mark for the next team, still with one fee: $when', async ({ at }) => {
    const { world, freeAgentId, marked } = await markedWorld();
    const billed = await world.billed();
    const secondTeamId = await world.addTeam(world.rival, 'Net Results');
    await place(world, freeAgentId);
    vi.setSystemTime(at);

    const left = await removeFromTeam(world, world.player);

    expect(await marks(world)).toEqual([marked]);
    expect(await homePayment(world, world.player)).toMatchObject({
      state: 'paid',
      paidOffline: true,
    });
    expect(await organizerPayment(world)).toEqual({ state: 'paid', paidOffline: true });
    expect(await assessments(world)).toMatchObject([{ rosterEntryId: left._id, releasedAt: at }]);
    expect(await freePlaces(world)).toBe(0);

    await place(world, freeAgentId, world.admin, secondTeamId);

    const entry = await rosteredEntry(world, world.player);
    expect(await marks(world)).toEqual([
      { ...marked, teamId: secondTeamId, rosterEntryId: entry._id },
    ]);
    const unreleased = (await assessments(world)).filter(
      ({ releasedAt }) => releasedAt === undefined,
    );
    expect(unreleased).toMatchObject([
      { rosterEntryId: entry._id, status: 'billed', offlinePaymentId: marked._id },
    ]);
    expect(await freePlaces(world)).toBe(0);
    expect(await world.billed()).toEqual(billed);
    expect(await refusal(world.startPlayer(world.player, entry._id))).toEqual({
      code: 'already_paid',
    });
  });

  test('comes back to the same team with the same mark', async () => {
    const { world, freeAgentId } = await markedWorld();
    await place(world, freeAgentId);
    await removeFromTeam(world, world.player);
    await place(world, freeAgentId);
    expect((await world.playerPayments(world.player))!.own).toMatchObject([
      { state: 'paid', paidOffline: true, active: true },
    ]);
    expect(await amounts(world)).toEqual([['offline', 300]]);
  });

  test('leaves the team one free paid place when they delete their account instead, and none once removed', async () => {
    for (const removedFirst of [false, true]) {
      const { world, freeAgentId, marked } = await markedWorld();
      // So the captain's own entry takes no place that comes free.
      const captainsEntry = { rosterEntryId: await world.entryOf(world.captain) };
      await world.as(world.leagueOrganizer).mutation(api.payments.markOffline, captainsEntry);
      await place(world, freeAgentId);
      if (removedFirst) await removeFromTeam(world, world.player);
      const billed = await world.billed();
      const [kept] = await marks(world);

      await deleteAccount(world, world.player);

      expect(await freePlaces(world)).toBe(removedFirst ? 0 : 1);
      expect(kept._id).toBe(marked._id);
      expect((await marks(world))[0]).toEqual(kept);
      expect(await world.billed()).toEqual(billed);
    }
  });
});

describe('payments.offlineQuote for a free agent', () => {
  test('names the person, the price, and the fee, and whether the viewer may set up payments', async () => {
    const { world, freeAgentId } = await waitingWorld();
    const expected = {
      name: 'Name player',
      priceCents: 6_000,
      feeCents: 300,
      refusal: null,
      viewer: { viewsPayments: false, mayConnect: false, mayPay: false },
    };
    expect(await quote(world, freeAgentId)).toEqual(expected);
    expect(await quote(world, freeAgentId, world.admin)).toEqual({
      ...expected,
      viewer: { viewsPayments: true, mayConnect: false, mayPay: false },
    });
    expect(await quote(world, freeAgentId, world.owner)).toEqual({
      ...expected,
      viewer: { viewsPayments: true, mayConnect: true, mayPay: true },
    });
  });
});

describe('a mark of a free agent is refused, and writes nothing', () => {
  async function expectRefused(
    world: PaymentWorld,
    freeAgentId: Id<'freeAgents'>,
    code: OfflineRefusal['code'],
  ) {
    const before = await written(world);
    expect(await quote(world, freeAgentId)).toMatchObject({ refusal: { code }, feeCents: null });
    expect(await refusal(mark(world, freeAgentId))).toEqual({ code });
    expect(await written(world)).toEqual(before);
  }

  test('once they are on a team with nothing paid, where their roster entry owes the price', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await world.t.run(async (ctx) =>
      insertPlacedFreeAgent(ctx, (await ctx.db.get('teams', world.teamId))!, world.player.userId),
    );
    const [{ _id }] = (await written(world)).freeAgents;
    await expectRefused(world, _id, 'not_waiting');
  });

  test.each([
    { name: 'a free season', prices: { teamPriceCents: null } },
    { name: 'only a team price', prices: { teamPriceCents: 40_000 } },
  ])('where there is no player price: $name', async ({ prices }) => {
    const { world, freeAgentId } = await waitingWorld(prices);
    await expectRefused(world, freeAgentId, 'not_priced');
    expect((await quote(world, freeAgentId)).priceCents).toBeNull();
  });

  test('once they have paid online, or are marked already', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await expectRefused(
      world,
      (await paidFreeAgent(world, world.player)).freeAgentId,
      'already_paid',
    );
    const marked = await markedWorld();
    await expectRefused(marked.world, marked.freeAgentId, 'already_paid');
  });

  test('while their Checkout is open or their bank payment settles, and not once it fails or expires', async () => {
    const { world, freeAgentId } = await waitingWorld();
    await startFreeAgent(world, world.player, freeAgentId);
    const payment = await world.onlyPayment();
    await expectRefused(world, freeAgentId, 'payment_in_progress');
    await deliver(world, checkoutEvent(payment, 'completed', UNSETTLED));
    await expectRefused(world, freeAgentId, 'payment_processing');
    await deliver(world, checkoutEvent(payment, 'async_payment_failed'));
    expect(await mark(world, freeAgentId)).toEqual({ feeCents: 300 });

    const expired = await waitingWorld();
    await startFreeAgent(expired.world, expired.world.player, expired.freeAgentId);
    await deliver(expired.world, checkoutEvent(await expired.world.onlyPayment(), 'expired'));
    expect(await mark(expired.world, expired.freeAgentId)).toEqual({ feeCents: 300 });
  });

  test('while the organization has no Stripe account to bill, and not while it is only restricted', async () => {
    const { world, freeAgentId } = await waitingWorld();
    for (const status of ['creating', 'onboarding'] as const) {
      await world.setAccountStatus(status);
      await expectRefused(world, freeAgentId, 'billing_unavailable');
    }
    await world.setAccountStatus('restricted');
    expect(await mark(world, freeAgentId)).toEqual({ feeCents: 300 });

    const without = await waitingWorld();
    await removeAccount(without.world);
    await expectRefused(without.world, without.freeAgentId, 'billing_unavailable');
  });

  test('while a platform bill is past due, until it is paid', async () => {
    const { world, freeAgentId } = await waitingWorld();
    const platformBillId = await addPlatformBill(world);
    await expectRefused(world, freeAgentId, 'platform_bill_past_due');
    expect(await sendBillEvent(world, platformBillId, 'paid')).toBe('applied');
    expect(await mark(world, freeAgentId)).toEqual({ feeCents: 300 });
  });

  test('in the order the first reason to refuse comes', async () => {
    const { world, freeAgentId } = await waitingWorld();
    await addPlatformBill(world);
    await expectRefused(world, freeAgentId, 'platform_bill_past_due');
    await startFreeAgent(world, world.player, freeAgentId);
    await world.setAccountStatus('onboarding');
    await expectRefused(world, freeAgentId, 'payment_in_progress');
    const payment = await world.onlyPayment();
    await deliver(world, checkoutEvent(payment, 'completed', UNSETTLED));
    await expectRefused(world, freeAgentId, 'payment_processing');
    await deliver(world, checkoutEvent(payment, 'async_payment_failed'));
    await expectRefused(world, freeAgentId, 'billing_unavailable');
    await world.patchParent({ playerPriceCents: undefined });
    await expectRefused(world, freeAgentId, 'not_priced');
    await world.t.run((ctx) => ctx.db.patch('freeAgents', freeAgentId, { status: 'placed' }));
    await expectRefused(world, freeAgentId, 'not_waiting');
  });
});

describe('a mark and a Checkout of the same free agent', () => {
  test.each([
    { order: ['mark', 'start'] },
    { order: ['start', 'mark'] },
    { order: ['mark', 'mark'] },
  ] as const)('whichever is first is the only one: $order', async ({ order }) => {
    const { world, freeAgentId } = await waitingWorld();
    const steps = {
      mark: () => mark(world, freeAgentId),
      start: () => startFreeAgent(world, world.player, freeAgentId),
    };

    const outcomes = await Promise.allSettled(order.map((step) => steps[step]()));

    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    const { offlinePayments, payments, billedFees } = await written(world);
    expect(offlinePayments.length + payments.length).toBe(1);
    expect(billedFees).toHaveLength(offlinePayments.length);
  });

  test('a mark beside the event that settles the Checkout is refused, and they are paid online', async () => {
    const { world, freeAgentId } = await waitingWorld();
    await startFreeAgent(world, world.player, freeAgentId);
    const event = checkoutEvent(await world.onlyPayment(), 'completed');

    const [marked] = await Promise.all([refusal(mark(world, freeAgentId)), deliver(world, event)]);

    expect(['payment_in_progress', 'already_paid']).toContain((marked as OfflineRefusal).code);
    expect((await world.onlyPayment()).status).toBe('paid');
    expect(await marks(world)).toEqual([]);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
    expect(await organizerPayment(world)).toEqual({ state: 'paid', refundableCents: 6_000 });
  });
});

describe('who may mark a free agent', () => {
  test('the league’s organizers and admins, and nobody else', async () => {
    const { world, freeAgentId } = await waitingWorld();
    await world.t.run(async (ctx) => {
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
    });
    const before = await written(world);
    for (const who of [
      world.player,
      world.captain,
      world.stranger,
      world.otherOrganizer,
      world.assignedOrganizer,
      world.foreignAdmin,
    ]) {
      expect(await refusal(mark(world, freeAgentId, who)), who.name).toEqual(FORBIDDEN);
      expect(await refusal(quote(world, freeAgentId, who)), who.name).toEqual(FORBIDDEN);
    }
    await expect(world.t.mutation(api.payments.markOffline, { freeAgentId })).rejects.toThrow(
      'Sign in required',
    );
    await expect(world.t.query(api.payments.offlineQuote, { freeAgentId })).rejects.toThrow(
      'Sign in required',
    );
    expect(await written(world)).toEqual(before);

    await mark(world, freeAgentId, world.leagueOrganizer);
    await mark(world, await freeAgentOf(world, world.traveller), world.admin);
    expect(await marks(world)).toHaveLength(2);
  });

  test('an unknown free agent looks like someone else’s', async () => {
    const { world, freeAgentId } = await waitingWorld();
    await deleteAccount(world, world.player);
    expect(await refusal(mark(world, freeAgentId))).toEqual(FORBIDDEN);
    expect(await refusal(quote(world, freeAgentId))).toEqual(FORBIDDEN);
  });

  test('a mark names a free agent and nothing else', async () => {
    const { world, freeAgentId } = await waitingWorld();
    const organizer = world.as(world.leagueOrganizer);
    for (const other of [
      { teamId: world.teamId },
      { rosterEntryId: await world.entryOf(world.captain) },
    ]) {
      const args = { freeAgentId, ...other };
      await expect(organizer.mutation(api.payments.markOffline, args)).rejects.toThrow(
        'is for one',
      );
      await expect(organizer.query(api.payments.offlineQuote, args)).rejects.toThrow('is for one');
    }
    expect(await marks(world)).toEqual([]);
  });
});
