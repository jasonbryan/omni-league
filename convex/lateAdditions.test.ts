/// <reference types="vite/client" />
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { MutationCtx } from './_generated/server';
import { newBilledFeeCents } from './lib/feeAssessmentWrites';
import { hashInviteToken } from './lib/inviteToken';
import { PLAYER_PAYMENT_KINDS } from './lib/payments';
import {
  acceptTeamInvite,
  addMinorEntry,
  insertTeamInvite,
  removeRosterEntry,
} from './lib/rosterWrites';
import { activeRosterEntryIds, evaluateTeam } from './lib/teamConfirmation';
import { editableOf } from './lib/tournamentEdit';
import { deleteUserRecord } from './lib/users';
import {
  checkoutEvent,
  DAY,
  deliver,
  MINUTE,
  NOW,
  PARENTS,
  paymentWorld,
  stubPaymentEnv,
  type PaymentWorld,
} from './paymentWorld.setup';
import { emailOf, type Person } from './tournamentWorld.setup';

const TEAM_ONLY = { teamPriceCents: 40_000, minimumRosterSize: 4 } as const;
const SPLIT = { ...TEAM_ONLY, playerPriceCents: 6_000 } as const;
const FREE = { teamPriceCents: null, minimumRosterSize: 4 } as const;
const PLAYER_ONLY = { ...FREE, playerPriceCents: 6_000 } as const;

/** The season and the tournament start on 2030-06-01. */
const LAST_MOMENT_BEFORE_START = Date.parse('2030-06-01T11:59:59.999Z');
const FIRST_MOMENT_OF_START = Date.parse('2030-06-01T12:00:00Z');

const FLOOR = 200;
const lateFees = (count: number) => [
  { reason: 'team_only_late_addition', count, amountCents: count * FLOOR },
];
const freeFees = (count: number) => [{ reason: 'free_season', count, amountCents: count * FLOOR }];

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

const newest = async (world: PaymentWorld) => (await world.payments()).at(-1)!;

async function payForTeam(world: PaymentWorld) {
  await world.start();
  const payment = await newest(world);
  await deliver(world, checkoutEvent(payment, 'completed'));
  return payment;
}

/** A team whose paid team payment carried its 4 players. */
async function paidWorld(options: Parameters<typeof paymentWorld>[0]) {
  const world = await paymentWorld({ ...options, rostered: 4 });
  const teamPayment = await payForTeam(world);
  return { world, teamPayment };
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
  return rosteredEntry(world, who);
}

const rosteredEntry = (world: PaymentWorld, who: Pick<Person, 'userId'>) =>
  world.t.run(
    async (ctx) =>
      (await ctx.db.query('rosterEntries').collect()).find(
        (row) =>
          row.userId === who.userId && row.teamId === world.teamId && row.status === 'rostered',
      )!._id,
  );

const remove = (world: PaymentWorld, rosterEntryId: Id<'rosterEntries'>) =>
  world.as(world.captain).mutation(api.rosterEntries.remove, { rosterEntryId });

const deleteAccount = (world: PaymentWorld, who: Pick<Person, 'authUserId'>) =>
  world.t.run((ctx) => deleteUserRecord(ctx, who.authUserId));

const assessments = (world: PaymentWorld) =>
  world.t.run((ctx) => ctx.db.query('feeAssessments').collect());

const rowsOf = async (world: PaymentWorld, rosterEntryId: Id<'rosterEntries'>) =>
  (await assessments(world)).filter((row) => row.rosterEntryId === rosterEntryId);

const teamPage = (world: PaymentWorld, who: Person) =>
  world.as(who).query(api.teams.getForMember, { teamId: world.teamId });

const inactiveSeenBy = async (world: PaymentWorld, who: Person) =>
  (await teamPage(world, who))!.inactiveEntryIds;

async function confirmation(world: PaymentWorld) {
  const { confirmed, reasons } = (await teamPage(world, world.captain))!.confirmation!;
  return confirmed ? ['Confirmed'] : reasons.map(({ text }) => text);
}

const totals = async (world: PaymentWorld) =>
  (await world.billed()).groups.map(({ reason, count, amountCents }) => ({
    reason,
    count,
    amountCents,
  }));

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? (failure.data as { code?: unknown }).code : failure;
}

const ownEntry = async (world: PaymentWorld, who: Person) =>
  (await world.playerPayments(who))!.own[0];

describe.each(PARENTS)(
  'a player added to a %s after the team price is paid, with a team price and a player price',
  (parent) => {
    test('is active once they pay their own player price, whose fee includes the floor', async () => {
      const { world } = await paidWorld({ ...SPLIT, parent });
      const entryId = await accept(world, world.player);

      expect(await rowsOf(world, entryId)).toEqual([]);
      expect(await inactiveSeenBy(world, world.captain)).toEqual([entryId]);
      expect(await ownEntry(world, world.player)).toMatchObject({
        state: 'due',
        priceCents: 6_000,
        amountCents: 6_000,
        active: false,
      });

      await world.startPlayer(world.player, entryId);
      const payment = await newest(world);
      expect(payment).toMatchObject({
        kind: 'late_addition',
        rosterEntryId: entryId,
        count: 1,
        amount: 6_000,
        carried: 300,
      });
      expect((await world.calls()).at(-1)).toMatchObject({ amount: 6_000, fee: 300 });
      expect(await inactiveSeenBy(world, world.captain)).toEqual([entryId]);

      await deliver(world, checkoutEvent(payment, 'completed'));

      expect(await rowsOf(world, entryId)).toMatchObject([
        { status: 'carried', paymentId: payment._id },
      ]);
      expect(await inactiveSeenBy(world, world.captain)).toEqual([]);
      expect(await ownEntry(world, world.player)).toMatchObject({ state: 'paid', active: true });
      expect(await world.billed()).toEqual({ fees: [], groups: [] });
    });

    test('cannot pay twice, and shows as paid to whoever manages the team', async () => {
      const { world } = await paidWorld({ ...SPLIT, parent });
      const entryId = await accept(world, world.player);
      await world.startPlayer(world.player, entryId);
      await deliver(world, checkoutEvent(await newest(world), 'completed'));

      expect(await refusal(world.startPlayer(world.player, entryId))).toBe('already_paid');
      const { rows } = (await world.playerPayments(world.captain))!;
      expect(rows!.find((row) => row.rosterEntryId === entryId)?.state).toBe('paid');
    });

    test('waits while a bank payment settles, and pays again under a new key after it fails', async () => {
      const { world } = await paidWorld({ ...SPLIT, parent });
      const entryId = await accept(world, world.player);
      await world.startPlayer(world.player, entryId);
      const first = await newest(world);
      await deliver(
        world,
        checkoutEvent(first, 'completed', { session: { payment_status: 'unpaid' } }),
      );
      expect(await refusal(world.startPlayer(world.player, entryId))).toBe('payment_processing');
      const { rows } = (await world.playerPayments(world.captain))!;
      expect(rows!.find((row) => row.rosterEntryId === entryId)?.state).toBe('processing');

      await deliver(world, checkoutEvent(first, 'async_payment_failed'));

      expect(await rowsOf(world, entryId)).toEqual([]);
      expect(await ownEntry(world, world.player)).toMatchObject({ state: 'failed', active: false });
      await world.startPlayer(world.player, entryId);
      const second = await newest(world);
      expect(second._id).not.toBe(first._id);
      expect(second).toMatchObject({ kind: 'late_addition', count: 1 });
      expect((await world.calls()).at(-1)).toMatchObject({
        idempotencyKey: `checkout:${second._id}`,
      });
    });

    test('stays not active after their Checkout expires, and may pay again', async () => {
      const { world } = await paidWorld({ ...SPLIT, parent });
      const entryId = await accept(world, world.player);
      await world.startPlayer(world.player, entryId);
      await deliver(world, checkoutEvent(await newest(world), 'expired'));

      expect(await rowsOf(world, entryId)).toEqual([]);
      expect(await ownEntry(world, world.player)).toMatchObject({ state: 'due', active: false });
      await world.startPlayer(world.player, entryId);
      expect(await newest(world)).toMatchObject({ kind: 'late_addition', status: 'pending' });
    });

    test('is no late addition when a prepaid slot is free', async () => {
      const world = await paymentWorld({ ...SPLIT, parent, rostered: 3 });
      await payForTeam(world);
      const entryId = await accept(world, world.player);

      expect(await rowsOf(world, entryId)).toMatchObject([{ status: 'prepaid_slot' }]);
      expect(await inactiveSeenBy(world, world.captain)).toEqual([]);
      expect(await ownEntry(world, world.player)).toMatchObject({ state: 'due', active: true });
      await world.startPlayer(world.player, entryId);
      expect(await newest(world)).toMatchObject({ kind: 'player', count: 0 });
    });

    test('a player who pays before the team does is no late addition', async () => {
      const world = await paymentWorld({ ...SPLIT, parent });
      const entryId = await accept(world, world.player);
      await world.startPlayer(world.player, entryId);
      expect(await newest(world)).toMatchObject({ kind: 'player', count: 1 });
    });
  },
);

test.each(PARENTS)('a %s with only a player price has no late additions', async (parent) => {
  const world = await paymentWorld({ ...PLAYER_ONLY, parent, rostered: 4 });
  for (const who of [world.player, world.rival]) {
    await world.startPlayer(who, await accept(world, who));
    await deliver(world, checkoutEvent(await newest(world), 'completed'));
  }
  expect((await world.payments()).map(({ kind }) => kind)).toEqual(['player', 'player']);
  expect(await world.billed()).toEqual({ fees: [], groups: [] });
});

describe.each(PARENTS)(
  'a player added to a %s after the team price is paid, with a team price only',
  (parent) => {
    test('is billed to the organization and active at once, and the team stays confirmed', async () => {
      const { world } = await paidWorld({ ...TEAM_ONLY, parent });
      const { confirmedAt } = (await world.t.run((ctx) => ctx.db.get('teams', world.teamId)))!;
      expect(confirmedAt).toBeDefined();
      vi.setSystemTime(NOW + DAY);

      const entryId = await accept(world, world.player);

      const { fees, groups } = await world.billed();
      expect(fees).toHaveLength(1);
      expect(fees[0]).toMatchObject({
        organizationId: world.a,
        ...world.parentFields,
        reason: 'team_only_late_addition',
        rosterEntryId: entryId,
        amountCents: FLOOR,
        base: 0,
        count: 1,
        groupId: groups[0]._id,
      });
      expect(await totals(world)).toEqual(lateFees(1));
      expect(await rowsOf(world, entryId)).toMatchObject([
        { status: 'billed', billedFeeId: fees[0]._id },
      ]);
      expect(await inactiveSeenBy(world, world.captain)).toEqual([]);
      expect(await world.t.run((ctx) => ctx.db.get('teams', world.teamId))).toMatchObject({
        confirmedAt,
        unpaidEntryCount: 0,
      });
    });

    test('each one is billed once, whether they join alone, with a minor, or at the same time', async () => {
      const { world } = await paidWorld({ ...TEAM_ONLY, parent });
      await Promise.all([world.join(world.player), world.join(world.rival)]);
      await world.join(world.player, 'Leo Ray');
      expect(await totals(world)).toEqual(lateFees(3));
      expect((await world.billed()).fees).toHaveLength(3);
      expect(await confirmation(world)).toEqual(['Confirmed']);
    });

    test('is not billed while the team payment is pending, and takes its place when it is paid', async () => {
      const world = await paymentWorld({ ...TEAM_ONLY, parent, rostered: 3 });
      await world.start();
      const entryId = await accept(world, world.player);
      expect(await world.billed()).toEqual({ fees: [], groups: [] });
      expect(await inactiveSeenBy(world, world.captain)).toContain(entryId);

      await deliver(world, checkoutEvent(await newest(world), 'completed'));

      expect(await rowsOf(world, entryId)).toMatchObject([{ status: 'prepaid_slot' }]);
      expect(await world.billed()).toEqual({ fees: [], groups: [] });
    });

    test('those who joined during the payment past its places are billed when it is paid, once', async () => {
      const world = await paymentWorld({ ...TEAM_ONLY, parent });
      await world.start();
      for (const who of [world.player, world.rival, world.rivalPlayer]) await accept(world, who);
      await accept(world, world.stranger);
      await accept(world, world.traveller);

      const event = checkoutEvent(await newest(world), 'completed');
      await deliver(world, event);
      await deliver(world, event);

      expect(await world.places()).toEqual([
        'entry billed',
        'entry billed',
        'entry carried',
        'entry prepaid_slot',
        'entry prepaid_slot',
        'entry prepaid_slot',
      ]);
      expect(await totals(world)).toEqual(lateFees(2));
      expect(await confirmation(world)).toEqual(['Confirmed']);
    });

    test('is not billed when the team payment expires, and the team price is due', async () => {
      const world = await paymentWorld({ ...TEAM_ONLY, parent, rostered: 4 });
      await world.start();
      await accept(world, world.player);
      await deliver(world, checkoutEvent(await newest(world), 'expired'));

      expect(await world.billed()).toEqual({ fees: [], groups: [] });
      expect(await confirmation(world)).toEqual(['Team price due']);
    });

    test('nobody is billed or active on a team that has not paid', async () => {
      const world = await paymentWorld({ ...TEAM_ONLY, parent });
      const entryId = await accept(world, world.player);
      expect(await world.billed()).toEqual({ fees: [], groups: [] });
      expect(await inactiveSeenBy(world, world.captain)).toEqual([
        await rosteredEntry(world, world.captain),
        entryId,
      ]);
    });
  },
);

describe.each(PARENTS)('what the next players would add to the bill in a %s', (parent) => {
  const added = (world: PaymentWorld, count: number, newTeam = false) =>
    world.t.run(async (ctx) =>
      newBilledFeeCents(
        ctx,
        await world.getParent(ctx),
        newTeam ? null : (await ctx.db.get('teams', world.teamId))!,
        count,
      ),
    );

  test('the floor of each one past the free places of a paid team with only a team price', async () => {
    const { world } = await paidWorld({ ...TEAM_ONLY, parent });
    expect(await added(world, 1)).toBe(200);
    expect(await added(world, 2)).toBe(400);

    const withSlot = await paymentWorld({ ...TEAM_ONLY, parent, rostered: 3 });
    await payForTeam(withSlot);
    expect(await added(withSlot, 1)).toBe(0);
    expect(await added(withSlot, 2)).toBe(200);
  });

  test('the floor the season or tournament copied, of each one, with no price', async () => {
    const world = await paymentWorld({ ...FREE, parent, rostered: 4, feeFloorCents: 350 });
    expect(await added(world, 1)).toBe(350);
    expect(await added(world, 2)).toBe(700);
    expect(await added(world, 1, true)).toBe(350);
  });

  test('nothing with no price and no copied fee', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    await world.patchParent({ feeFloorCents: undefined });
    expect(await added(world, 2)).toBe(0);
  });

  test.each([
    ['an unpaid team', TEAM_ONLY, false],
    ['a team price and a player price', SPLIT, true],
    ['only a player price', PLAYER_ONLY, false],
  ])('nothing with %s, or for a new team', async (_, prices, paid) => {
    const world = await paymentWorld({ ...prices, parent, rostered: 4 });
    if (paid) await payForTeam(world);
    expect(await added(world, 2)).toBe(0);
    expect(await added(world, 1, true)).toBe(0);
  });
});

describe.each(PARENTS)('the place of a player who leaves before the %s starts', (parent) => {
  test('passes to the next player added, with no new fee', async () => {
    const { world, teamPayment } = await paidWorld({ ...TEAM_ONLY, parent });
    const [, leaving] = (await assessments(world)).map((row) => row.rosterEntryId!);
    vi.setSystemTime(LAST_MOMENT_BEFORE_START);

    await remove(world, leaving);

    const [released] = await rowsOf(world, leaving);
    expect(released).toMatchObject({ status: 'carried', releasedAt: LAST_MOMENT_BEFORE_START });
    const free = (await assessments(world)).filter((row) => row.rosterEntryId === undefined);
    expect(free).toHaveLength(1);
    expect(free[0]).toMatchObject({
      status: 'prepaid_slot',
      paymentId: teamPayment._id,
      releasedFromAssessmentId: released._id,
    });

    // The place is free from then on, also after the start.
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    const entryId = await accept(world, world.player);

    expect(await rowsOf(world, entryId)).toMatchObject([{ _id: free[0]._id }]);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
    expect(await confirmation(world)).toEqual(['Confirmed']);
  });

  test('passes on again when that player leaves too', async () => {
    const { world } = await paidWorld({ ...TEAM_ONLY, parent });
    const [, leaving] = (await assessments(world)).map((row) => row.rosterEntryId!);
    await remove(world, leaving);
    await remove(world, await accept(world, world.player));
    await accept(world, world.rival);

    const rows = await assessments(world);
    expect(rows.filter(({ releasedAt }) => releasedAt !== undefined)).toHaveLength(2);
    expect(rows.filter(({ releasedAt }) => releasedAt === undefined)).toHaveLength(4);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
    expect(await confirmation(world)).toEqual(['Confirmed']);
  });

  test('goes first to a late addition already on the team, who then has no fee to pay', async () => {
    const { world } = await paidWorld({ ...SPLIT, parent });
    const [, leaving] = (await assessments(world)).map((row) => row.rosterEntryId!);
    const entryId = await accept(world, world.player);

    await remove(world, leaving);

    expect(await ownEntry(world, world.player)).toMatchObject({ state: 'due', active: true });
    await world.startPlayer(world.player, entryId);
    expect(await newest(world)).toMatchObject({ kind: 'player', count: 0 });
  });

  test('is billed once with no price, whoever holds it', async () => {
    const world = await paymentWorld({ ...FREE, parent, minimumRosterSize: 2 });
    const leaving = await accept(world, world.player);
    const [{ billedFeeId }] = await rowsOf(world, leaving);

    await remove(world, leaving);

    const free = (await assessments(world)).filter((row) => row.rosterEntryId === undefined);
    expect(free).toHaveLength(1);
    expect(free[0]).toMatchObject({ status: 'billed', billedFeeId });
    expect(free[0]).not.toHaveProperty('paymentId');
    const entryId = await accept(world, world.rival);
    expect(await rowsOf(world, entryId)).toMatchObject([{ _id: free[0]._id }]);
    expect(await totals(world)).toEqual(freeFees(2));
    expect(await confirmation(world)).toEqual(['Confirmed']);
  });

  test('passes on when their account is deleted, with their minor’s', async () => {
    const world = await paymentWorld({ ...TEAM_ONLY, parent, rostered: 2 });
    await world.join(world.guardian);
    await world.join(world.guardian, 'Leo Ray');
    await payForTeam(world);

    await deleteAccount(world, world.guardian);

    expect((await world.places()).filter((place) => place.startsWith('slot'))).toHaveLength(2);
    await accept(world, world.player);
    await accept(world, world.rival);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
    expect(await confirmation(world)).toEqual(['Confirmed']);
  });

  test('passes on once their payment settles, also after the start', async () => {
    const world = await paymentWorld({ ...PLAYER_ONLY, parent, rostered: 2 });
    const leaving = await accept(world, world.player);
    await world.startPlayer(world.player, leaving);
    const payment = await newest(world);
    await remove(world, leaving);
    expect(await rowsOf(world, leaving)).toMatchObject([{ status: 'reserved' }]);
    vi.setSystemTime(FIRST_MOMENT_OF_START);

    const event = checkoutEvent(payment, 'completed');
    await deliver(world, event);
    await deliver(world, event);
    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));

    expect(await rowsOf(world, leaving)).toMatchObject([
      { status: 'carried', releasedAt: FIRST_MOMENT_OF_START },
    ]);
    // It went to the player who has been on the team longest without a place.
    expect(await rowsOf(world, await rosteredEntry(world, world.captain))).toMatchObject([
      { status: 'prepaid_slot', paymentId: payment._id },
    ]);
    expect(await assessments(world)).toHaveLength(2);
  });

  test('frees nothing when their payment does not settle', async () => {
    const world = await paymentWorld({ ...PLAYER_ONLY, parent, rostered: 2 });
    const leaving = await accept(world, world.player);
    await world.startPlayer(world.player, leaving);
    await remove(world, leaving);
    await deliver(world, checkoutEvent(await newest(world), 'expired'));
    expect(await assessments(world)).toEqual([]);
  });

  test('is not paid for again by the team price', async () => {
    const world = await paymentWorld({ ...SPLIT, parent, rostered: 3 });
    const leaving = await accept(world, world.player);
    await world.startPlayer(world.player, leaving);
    await deliver(world, checkoutEvent(await newest(world), 'completed'));
    // The captain's other 3 places are unpaid, so the freed one goes to the captain.
    await remove(world, leaving);

    await world.start();

    expect(await newest(world)).toMatchObject({
      kind: 'team',
      count: 3,
      entriesCarried: 2,
      slotsCarried: 1,
    });
  });

  test('counts as one of the places up to the minimum while it is free', async () => {
    const world = await paymentWorld({ ...SPLIT, parent });
    const people = [world.captain, world.player, world.rival, world.rivalPlayer];
    for (const who of people.slice(1)) await world.join(who);
    for (const who of people) {
      await world.startPlayer(who, await world.entryOf(who));
      await deliver(world, checkoutEvent(await newest(world), 'completed'));
    }
    await remove(world, await world.entryOf(world.player));

    expect(await world.teamPayment()).toMatchObject({ state: 'due', amountCents: 40_000 });
    await world.start();

    expect(await newest(world)).toMatchObject({ kind: 'team', count: 0, slotsCarried: 0 });
  });

  test('is waited for by a new player while the team payment that pays for it is pending', async () => {
    const world = await paymentWorld({ ...SPLIT, parent, rostered: 4 });
    await world.start();
    const teamPayment = await newest(world);
    const leaving = (await rowsOfPayment(world, teamPayment._id))[1].rosterEntryId!;
    await remove(world, leaving);
    const entryId = await accept(world, world.player);

    expect(await ownEntry(world, world.player)).toMatchObject({
      state: 'team_payment_in_progress',
    });
    expect(await refusal(world.startPlayer(world.player, entryId))).toBe('payment_in_progress');
    expect((await world.playerPayments(world.player))!.newEntry).toMatchObject({
      teamPaymentInProgress: true,
    });

    await deliver(world, checkoutEvent(teamPayment, 'completed'));

    expect(await ownEntry(world, world.player)).toMatchObject({ state: 'due', active: true });
    await world.startPlayer(world.player, entryId);
    expect(await newest(world)).toMatchObject({ kind: 'player', count: 0 });
  });

  test('is not waited for by a new player while only the leaver’s own payment is pending', async () => {
    const { world } = await paidWorld({ ...SPLIT, parent });
    const leaving = await accept(world, world.player);
    await world.startPlayer(world.player, leaving);
    await remove(world, leaving);
    await world.join(world.rival);
    const entryId = await world.entryOf(world.rival);

    expect(await ownEntry(world, world.rival)).toMatchObject({ state: 'due', active: false });
    await world.startPlayer(world.rival, entryId);
    expect(await newest(world)).toMatchObject({
      kind: 'late_addition',
      rosterEntryId: entryId,
      count: 1,
    });
  });
});

const rowsOfPayment = async (world: PaymentWorld, paymentId: Id<'payments'>) =>
  (await assessments(world)).filter((row) => row.paymentId === paymentId);

describe.each(PARENTS)('the place of a player who leaves once the %s has started', (parent) => {
  test.each(['removed', 'whose account is deleted'] as const)(
    'stays with a player %s, and the next one added is a late addition',
    async (how) => {
      const world = await paymentWorld({ ...TEAM_ONLY, parent, rostered: 3 });
      const leaving = await accept(world, world.player);
      await payForTeam(world);
      vi.setSystemTime(FIRST_MOMENT_OF_START);
      const before = await assessments(world);

      if (how === 'removed') await remove(world, leaving);
      else await deleteAccount(world, world.player);

      expect(await assessments(world)).toEqual(before);
      await accept(world, world.rival);
      expect(await totals(world)).toEqual(lateFees(1));
      expect(await confirmation(world)).toEqual(['Confirmed']);
    },
  );

  test('is not waited for while the team payment that pays for it is pending', async () => {
    const world = await paymentWorld({ ...SPLIT, parent, rostered: 4 });
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    await world.start();
    const teamPayment = await newest(world);
    await remove(world, (await rowsOfPayment(world, teamPayment._id))[1].rosterEntryId!);
    const entryId = await accept(world, world.player);

    await world.startPlayer(world.player, entryId);

    expect(await newest(world)).toMatchObject({ kind: 'player', count: 1 });
  });

  test('a player removed and added back pays again', async () => {
    const world = await paymentWorld({ ...FREE, parent, minimumRosterSize: 2 });
    const first = await accept(world, world.player);
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    await remove(world, first);
    await world.join(world.player);
    expect(await totals(world)).toEqual(freeFees(3));
  });
});

describe('the place of a player who leaves a season with games before its start date', () => {
  const at = (date: string, time = '12:00:00') => Date.parse(`${date}T${time}Z`);
  const FIRST_GAME = '2030-05-25';
  const DAY_BEFORE = '2030-05-24';
  const DAY_AFTER = '2030-05-26';
  const AFTER_START = '2030-06-05';

  /** Two confirmed teams beside Sand Sharks play the games, which the league's organizer schedules. */
  async function withSchedule(world: PaymentWorld) {
    const { t, season: seasonId } = world;
    const organizer = world.as(world.leagueOrganizer);
    const teamAId = await world.addTeam(world.stranger, 'Net Results');
    const teamBId = await world.addTeam(world.traveller, 'Tide Pool');
    const locationId = await t.run(async (ctx) => {
      for (const id of [teamAId, teamBId]) await ctx.db.patch('teams', id, { confirmedAt: 1 });
      const { leagueId } = (await ctx.db.get('seasons', seasonId))!;
      return (await ctx.db.get('leagues', leagueId))!.locationIds[0];
    });
    const gameOn = (date: string) => ({ teamAId, teamBId, date, startTime: '18:00', locationId });
    const draft = async (date: string) =>
      (await organizer.mutation(api.leagueGames.create, { seasonId, ...gameOn(date) })).gameId;
    return {
      draft,
      publish: async (date: string) => {
        const gameId = await draft(date);
        await organizer.mutation(api.leagueGames.publishSchedule, { seasonId, expected: 1 });
        return gameId;
      },
      move: (gameId: Id<'leagueGames'>, date: string) =>
        organizer.mutation(api.leagueGames.update, { gameId, ...gameOn(date) }),
      remove: (gameId: Id<'leagueGames'>) =>
        organizer.mutation(api.leagueGames.remove, { gameId, shownStatus: 'published' }),
    };
  }

  async function scheduledWorld() {
    const { world } = await paidWorld(TEAM_ONLY);
    return { world, schedule: await withSchedule(world) };
  }

  const carriedPlayer = async (world: PaymentWorld) => (await assessments(world))[1].rosterEntryId!;

  async function expectPlaceKept(world: PaymentWorld, leave: () => Promise<unknown>) {
    const before = await assessments(world);
    await leave();
    expect(await assessments(world)).toEqual(before);
    await accept(world, world.player);
    expect(await totals(world)).toEqual(lateFees(1));
  }

  async function expectPlacePassedOn(world: PaymentWorld) {
    const leaving = await carriedPlayer(world);
    await remove(world, leaving);
    const [released] = await rowsOf(world, leaving);
    expect(released.releasedAt).toBe(Date.now());
    expect(await rowsOf(world, await accept(world, world.player))).toMatchObject([
      { releasedFromAssessmentId: released._id },
    ]);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  }

  test('passes on up to the last second before the date of the first published game', async () => {
    const { world, schedule } = await scheduledWorld();
    await schedule.publish(FIRST_GAME);
    vi.setSystemTime(at(FIRST_GAME, '11:59:59'));
    await expectPlacePassedOn(world);
  });

  test.each([
    ['as that date begins in UTC−12', at(FIRST_GAME)],
    ['the day after', at(DAY_AFTER)],
  ])(
    'stays with a player removed %s, and the next one added is a late addition',
    async (_, now) => {
      const { world, schedule } = await scheduledWorld();
      await schedule.publish(FIRST_GAME);
      vi.setSystemTime(now);
      await expectPlaceKept(world, async () => remove(world, await carriedPlayer(world)));
    },
  );

  test.each(['moved past the start date', 'deleted'])(
    'stays with a player removed after the game was played, though it is %s that day',
    async (change) => {
      const { world, schedule } = await scheduledWorld();
      const gameId = await schedule.publish(FIRST_GAME);
      vi.setSystemTime(at(DAY_AFTER));
      if (change === 'deleted') await schedule.remove(gameId);
      else await schedule.move(gameId, AFTER_START);
      await expectPlaceKept(world, async () => remove(world, await carriedPlayer(world)));
    },
  );

  test('stays with a player removed after the date of a game that moved later before it came', async () => {
    const { world, schedule } = await scheduledWorld();
    const gameId = await schedule.publish(FIRST_GAME);
    vi.setSystemTime(at('2030-05-22'));
    await schedule.move(gameId, AFTER_START);
    vi.setSystemTime(at(DAY_AFTER));
    await expectPlaceKept(world, async () => remove(world, await carriedPlayer(world)));
  });

  test.each(['only a draft game', 'no game'])('passes on with %s before then', async (games) => {
    const { world, schedule } = await scheduledWorld();
    if (games === 'only a draft game') await schedule.draft(FIRST_GAME);
    vi.setSystemTime(at(DAY_AFTER));
    await expectPlacePassedOn(world);
  });

  test('stays with a player whose account is deleted after the first game', async () => {
    const world = await paymentWorld({ ...TEAM_ONLY, rostered: 3 });
    await accept(world, world.rival);
    await payForTeam(world);
    const schedule = await withSchedule(world);
    await schedule.publish(FIRST_GAME);
    vi.setSystemTime(at(DAY_AFTER));
    await expectPlaceKept(world, () => deleteAccount(world, world.rival));
  });

  /** A player whose own payment, which pays for their place, is pending. */
  async function payingWorld() {
    const world = await paymentWorld({ ...PLAYER_ONLY, rostered: 2 });
    const leaving = await accept(world, world.player);
    await world.startPlayer(world.player, leaving);
    return { world, schedule: await withSchedule(world), leaving, payment: await newest(world) };
  }

  test('passes on from a player removed before the first game whose bank payment settles after it', async () => {
    const { world, schedule, leaving, payment } = await payingWorld();
    await schedule.publish(FIRST_GAME);
    vi.setSystemTime(at(DAY_BEFORE));
    await deliver(
      world,
      checkoutEvent(payment, 'completed', { session: { payment_status: 'unpaid' } }),
    );
    await remove(world, leaving);
    expect(await rowsOf(world, leaving)).toMatchObject([{ status: 'reserved' }]);

    vi.setSystemTime(at('2030-05-27'));
    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));

    expect(await rowsOf(world, leaving)).toMatchObject([
      { status: 'carried', releasedAt: at('2030-05-27') },
    ]);
  });

  test('stays with a player removed on the date of a game published later that day, before their payment settles', async () => {
    const { world, schedule, leaving, payment } = await payingWorld();
    vi.setSystemTime(at(FIRST_GAME, '13:00:00'));
    await remove(world, leaving);
    vi.setSystemTime(at(FIRST_GAME, '15:00:00'));
    await schedule.publish(FIRST_GAME);
    vi.setSystemTime(at(FIRST_GAME, '16:00:00'));

    await deliver(world, checkoutEvent(payment, 'completed'));

    const rows = await rowsOf(world, leaving);
    expect(rows).toMatchObject([{ status: 'carried' }]);
    expect(rows[0]).not.toHaveProperty('releasedAt');
    expect(await assessments(world)).toHaveLength(1);
  });

  test('is not waited for by a new player while the team payment that pays for it is pending', async () => {
    const world = await paymentWorld({ ...SPLIT, rostered: 4 });
    const schedule = await withSchedule(world);
    await schedule.publish(FIRST_GAME);
    vi.setSystemTime(at(DAY_AFTER));
    await world.start();
    await remove(world, await carriedPlayer(world));
    const entryId = await accept(world, world.player);

    await world.startPlayer(world.player, entryId);

    expect(await newest(world)).toMatchObject({ kind: 'player', count: 1 });
  });

  test('the team page has the earliest date a game was published for, also after it moved', async () => {
    const { world, schedule } = await scheduledWorld();
    const gameId = await schedule.publish(FIRST_GAME);
    await schedule.move(gameId, AFTER_START);
    expect((await teamPage(world, world.captain))!.season).toMatchObject({
      earliestPublishedGameDate: FIRST_GAME,
    });
  });

  test('the team page has no such date with only a draft game', async () => {
    const { world, schedule } = await scheduledWorld();
    await schedule.draft(DAY_BEFORE);
    expect((await teamPage(world, world.captain))!.season).not.toHaveProperty(
      'earliestPublishedGameDate',
    );
  });
});

describe('the place of a player who leaves a tournament once its games are made', () => {
  const tournamentWorld = () =>
    paidWorld({ ...TEAM_ONLY, parent: 'tournament' }).then(({ world }) => world);
  const somePlayer = async (world: PaymentWorld) => (await assessments(world))[1].rosterEntryId!;

  test.each(['pool', 'bracket'] as const)(
    'stays with a player removed after a %s game, and the next one added is a late addition',
    async (stage) => {
      const world = await tournamentWorld();
      vi.setSystemTime(NOW + 1);
      await world.makeGames(stage);
      const before = await assessments(world);

      await remove(world, await somePlayer(world));

      expect(await assessments(world)).toEqual(before);
      await accept(world, world.player);
      expect(await totals(world)).toEqual(lateFees(1));
    },
  );

  test.each(['pool', 'bracket'] as const)(
    'does not pass on again when the %s games are made again, or the start date moves later',
    async (stage) => {
      const world = await tournamentWorld();
      await world.makeGames(stage);
      const firstGameAt = await world.getFirstGameAt();
      expect(firstGameAt).toBeDefined();
      vi.setSystemTime(NOW + DAY);
      await remove(world, await somePlayer(world));
      vi.setSystemTime(NOW + 2 * DAY);
      await world.makeGames(stage);
      await world.patchParent({ startDate: '2030-07-01' });

      await accept(world, world.player);

      expect(await totals(world)).toEqual(lateFees(1));
      expect(await world.getFirstGameAt()).toBe(firstGameAt);
    },
  );

  test('passes on when they left before the first game and their payment is paid after it', async () => {
    const world = await paymentWorld({ ...PLAYER_ONLY, parent: 'tournament', rostered: 2 });
    const leaving = await accept(world, world.player);
    await world.startPlayer(world.player, leaving);
    const payment = await newest(world);
    await remove(world, leaving);
    vi.setSystemTime(NOW + MINUTE);
    await world.makeGames('bracket');

    await deliver(world, checkoutEvent(payment, 'completed'));

    expect(await rowsOf(world, leaving)).toMatchObject([
      { status: 'carried', releasedAt: NOW + MINUTE },
    ]);
    expect(await rowsOf(world, await rosteredEntry(world, world.captain))).toMatchObject([
      { status: 'prepaid_slot', paymentId: payment._id },
    ]);
  });

  test('is not waited for while the team payment that pays for it is pending', async () => {
    const world = await paymentWorld({ ...SPLIT, parent: 'tournament', rostered: 4 });
    await world.start();
    await world.makeGames('pool');
    vi.setSystemTime(NOW + MINUTE);
    await remove(world, await somePlayer(world));
    const entryId = await accept(world, world.player);

    await world.startPlayer(world.player, entryId);

    expect(await newest(world)).toMatchObject({ kind: 'player', count: 1 });
  });

  test('stays free once freed before the first game', async () => {
    const world = await tournamentWorld();
    await remove(world, await somePlayer(world));
    vi.setSystemTime(NOW + MINUTE);
    await world.makeGames('bracket');
    await accept(world, world.player);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  });
});

describe('the place of a player who leaves a tournament whose start date moves', () => {
  /** A start date cannot come before the registration deadline. */
  const closeRegistrationEarly = (world: PaymentWorld) =>
    world.t.run((ctx) =>
      ctx.db.patch('tournaments', world.gulf, { registrationDeadline: '2030-05-10' }),
    );

  type Change = FunctionReturnType<typeof api.tournaments.updateDetails>;

  async function movableWorld() {
    const { world } = await paidWorld({ ...TEAM_ONLY, parent: 'tournament' });
    const organizer = world.as(world.organizer);
    const held = () =>
      world.t.run(async (ctx) => editableOf((await ctx.db.get('tournaments', world.gulf))!));
    /** As an organizer saves the form. */
    const moveStart = async (startDate: string): Promise<Change> => {
      const expected = await held();
      return organizer.mutation(api.tournaments.updateDetails, {
        ...expected,
        tournamentId: world.gulf,
        startDate,
        endDate: startDate,
        expected,
      });
    };
    const undo = (change: Change) =>
      organizer.mutation(api.tournaments.undoUpdateDetails, {
        tournamentId: world.gulf,
        ...change,
      });
    /** One player leaves and another comes, which bills a late addition where the place stays behind. */
    const swap = async (
      leaving: Id<'rosterEntries'> | undefined,
      coming: Person,
    ): Promise<Id<'rosterEntries'>> => {
      await remove(world, leaving ?? (await assessments(world))[1].rosterEntryId!);
      return accept(world, coming);
    };
    return { world, moveStart, undo, swap };
  }

  test('stays with the player once the start date has come, wherever it moves then', async () => {
    const { world, moveStart, swap } = await movableWorld();
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    await moveStart('2030-07-01');
    const first = await swap(undefined, world.player);
    expect(await totals(world)).toEqual(lateFees(1));

    await moveStart('2030-08-01');
    await swap(first, world.rival);
    await moveStart('2030-06-01');
    expect(await totals(world)).toEqual(lateFees(2));
  });

  test('stays with a player who left on the start date, before it moved', async () => {
    const { world, moveStart } = await movableWorld();
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    await remove(world, (await assessments(world))[1].rosterEntryId!);
    vi.setSystemTime(FIRST_MOMENT_OF_START + 60 * MINUTE);
    await moveStart('2030-07-01');
    await accept(world, world.player);
    expect(await totals(world)).toEqual(lateFees(1));
  });

  test('stays with the player when an Undo is what moves the start date later', async () => {
    const { world, moveStart, undo, swap } = await movableWorld();
    vi.setSystemTime(FIRST_MOMENT_OF_START - 2 * DAY);
    const earlier = await moveStart('2030-05-31');
    vi.setSystemTime(FIRST_MOMENT_OF_START - 60 * MINUTE);
    await undo(earlier);
    await swap(undefined, world.player);
    expect(await totals(world)).toEqual(lateFees(1));
  });

  test('passes on after a start date saved by mistake is undone, until the real one comes', async () => {
    const { world, moveStart, undo, swap } = await movableWorld();
    await closeRegistrationEarly(world);
    vi.setSystemTime(FIRST_MOMENT_OF_START - 10 * DAY);
    const mistake = await moveStart('2030-05-20');
    await undo(mistake);
    const first = await swap(undefined, world.player);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });

    vi.setSystemTime(FIRST_MOMENT_OF_START);
    await moveStart('2030-07-01');
    await swap(first, world.rival);
    expect(await totals(world)).toEqual(lateFees(1));
  });

  test('stays with the player when past dates saved before the start hide that it came', async () => {
    const { world, moveStart, swap } = await movableWorld();
    await closeRegistrationEarly(world);
    vi.setSystemTime(FIRST_MOMENT_OF_START - DAY);
    await moveStart('2030-05-20');
    await moveStart('2030-05-19');
    vi.setSystemTime(FIRST_MOMENT_OF_START + DAY);
    await moveStart('2030-07-01');
    await swap(undefined, world.player);
    expect(await totals(world)).toEqual(lateFees(1));
  });

  test('passes on from a player who left before the real start date, whatever past dates follow it', async () => {
    const { world, moveStart } = await movableWorld();
    await closeRegistrationEarly(world);
    vi.setSystemTime(FIRST_MOMENT_OF_START - DAY);
    await moveStart('2030-05-20');
    await remove(world, (await assessments(world))[1].rosterEntryId!);
    vi.setSystemTime(FIRST_MOMENT_OF_START + DAY);
    await moveStart('2030-05-25');
    await moveStart('2030-07-01');
    await accept(world, world.player);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  });

  test('stays with a player who left between two start dates that both came and moved', async () => {
    const { world, moveStart } = await movableWorld();
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    await moveStart('2030-07-01');
    await remove(world, (await assessments(world))[1].rosterEntryId!);
    vi.setSystemTime(Date.parse('2030-07-01T12:00:00Z'));
    await moveStart('2030-08-01');
    await accept(world, world.player);
    expect(await totals(world)).toEqual(lateFees(1));
  });

  test('stays with the player after a move and its Undo', async () => {
    const { world, moveStart, undo, swap } = await movableWorld();
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    const change = await moveStart('2030-07-01');
    await swap(undefined, world.player);
    await undo(change);
    expect(await totals(world)).toEqual(lateFees(1));
  });

  test('passes on until the new start date when it moves before it has come', async () => {
    const { world, moveStart, swap } = await movableWorld();
    vi.setSystemTime(LAST_MOMENT_BEFORE_START);
    await moveStart('2030-07-01');
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    const first = await swap(undefined, world.player);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });

    vi.setSystemTime(Date.parse('2030-07-01T12:00:00Z'));
    await swap(first, world.rival);
    expect(await totals(world)).toEqual(lateFees(1));
  });

  test('passes on in a tournament that had no team when its start date moved', async () => {
    const { world, moveStart, swap } = await movableWorld();
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    await world.t.run((ctx) => ctx.db.patch('tournaments', world.gulf, { teamCount: 0 }));
    await moveStart('2030-07-01');
    await swap(undefined, world.player);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  });

  test('the team page says that a start date has come and moved', async () => {
    const { world, moveStart } = await movableWorld();
    const startMoved = async () => (await teamPage(world, world.captain))!.tournament!.startMoved;
    vi.setSystemTime(LAST_MOMENT_BEFORE_START);
    await moveStart('2030-06-02');
    expect(await startMoved()).toBeUndefined();
    vi.setSystemTime(FIRST_MOMENT_OF_START + DAY);
    await moveStart('2030-07-01');
    expect(await startMoved()).toBe(true);
  });
});

describe.each(PARENTS)('who sees which players of a %s team are not active', (parent) => {
  async function lateGuardian() {
    const { world } = await paidWorld({ ...SPLIT, parent });
    const guardian = await world.join(world.guardian);
    const minor = await world.join(world.guardian, 'Leo Ray');
    const teammate = await world.join(world.player);
    return { world, guardian, minor, teammate };
  }

  test('the captain and the organizers see everyone’s, others only their own and their minors’', async () => {
    const { world, guardian, minor, teammate } = await lateGuardian();
    for (const who of [world.captain, world.organizer, world.admin]) {
      expect(await inactiveSeenBy(world, who)).toEqual([guardian, minor, teammate]);
    }
    expect(await inactiveSeenBy(world, world.guardian)).toEqual([guardian, minor]);
    expect(await inactiveSeenBy(world, world.player)).toEqual([teammate]);
  });

  test('a player on another team sees nothing about it', async () => {
    const { world } = await lateGuardian();
    await world.addTeam(world.rival, 'Net Results');
    const page = (await teamPage(world, world.rival))!;
    expect(page.inactiveEntryIds).toEqual([]);
    expect(page.tournament ?? page.season).toMatchObject({ startDate: '2030-06-01' });
    expect(JSON.stringify(page)).not.toMatch(/"active"|releasedAt|billed|late/i);
  });

  test('other people are refused', async () => {
    const { world } = await lateGuardian();
    for (const who of [world.otherOrganizer, world.foreignAdmin, world.stranger]) {
      await expect(teamPage(world, who)).rejects.toThrow();
    }
    await expect(world.t.query(api.teams.getForMember, { teamId: world.teamId })).rejects.toThrow();
  });

  test('the page says whether there is a price', async () => {
    for (const prices of [TEAM_ONLY, SPLIT, PLAYER_ONLY]) {
      const world = await paymentWorld({ ...prices, parent });
      const page = (await teamPage(world, world.captain))!;
      expect(page.tournament ?? page.season).toMatchObject({ hasPrice: true });
    }
    const free = await paymentWorld({ ...FREE, parent });
    const page = (await teamPage(free, free.captain))!;
    expect(page.tournament ?? page.season).not.toHaveProperty('hasPrice');
  });

  test('a removed player is not active, whatever was paid for them', async () => {
    const { world } = await paidWorld({ ...TEAM_ONLY, parent });
    const [, leaving] = (await assessments(world)).map((row) => row.rosterEntryId!);
    vi.setSystemTime(FIRST_MOMENT_OF_START);
    await remove(world, leaving);
    const active = await world.t.run(async (ctx) => [
      ...(await activeRosterEntryIds(ctx, (await ctx.db.get('teams', world.teamId))!)),
    ]);
    expect(active).toHaveLength(3);
    expect(active).not.toContain(leaving);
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

describe('any order of joining, leaving, and paying, on both sides of the start', () => {
  const PRICINGS = { TEAM_ONLY, SPLIT, PLAYER_ONLY, FREE };
  /** When places stop passing on, halfway through each sequence. */
  const ENDS = [
    { parent: 'season', end: 'the start' },
    { parent: 'tournament', end: 'the start' },
    { parent: 'tournament', end: 'the first game' },
  ] as const;
  const RUNS = ENDS.flatMap((ending) =>
    Object.entries(PRICINGS).flatMap(([name, prices]) =>
      Array.from({ length: 6 }, (_, seed) => ({ ...ending, name, prices, seed: seed + 1 })),
    ),
  );
  const STEPS = 36;

  test.each(RUNS)(
    'pays for each place once ($parent, up to $end, $name, sequence $seed)',
    async ({ parent, end, prices, seed }) => {
      const pick = randomFrom(seed);
      const world = await paymentWorld({ ...prices, parent });
      const { t, teamId } = world;
      let people = 0;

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
      const join = onTeam(async (ctx, team) => {
        people += 1;
        const userId = await ctx.db.insert('users', {
          authUserId: `auth-late-${people}`,
          name: `Player ${people}`,
          adultConfirmedAt: 1,
        });
        const inviteId = await insertTeamInvite(ctx, team, {
          email: `late-${people}@example.test`,
          tokenHash: `hash-${people}`,
          expiresAt: Date.now() + DAY,
          invitedByUserId: team.captainUserId,
        });
        await acceptTeamInvite(ctx, inviteId, userId, {
          joinSelf: true,
          minorName: pick(3) === 0 ? `Minor ${people}` : null,
        });
      });
      const leave = onTeam(async (ctx) => {
        const entry = await anEntry(ctx);
        if (entry) await removeRosterEntry(ctx, entry, world.admin.userId);
      });
      const send = (type: Parameters<typeof checkoutEvent>[1]) => async () => {
        const started = (await world.payments()).filter((row) => row.checkoutSessionId);
        if (started.length === 0) return;
        const event = checkoutEvent(started[pick(started.length)], type);
        await deliver(world, event);
        if (pick(2) === 0) await deliver(world, event);
      };
      const steps = [
        join,
        join,
        leave,
        leave,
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
        onTeam(async (ctx) => {
          const entry = await anEntry(ctx);
          const user = entry && (await ctx.db.get('users', entry.userId));
          // The captain stays, so someone can start the team payment.
          if (user && user._id !== world.captain.userId)
            await deleteUserRecord(ctx, user.authUserId);
        }),
        async () => {
          await world.start().catch(() => undefined);
        },
        async () => {
          const payer = await t.run(async (ctx) => {
            const entry = await anEntry(ctx);
            const user = entry && (await ctx.db.get('users', entry.userId));
            return user && { user, entryId: entry._id };
          });
          if (payer) await world.startPlayer(payer.user, payer.entryId).catch(() => undefined);
        },
        send('completed'),
        send('completed'),
        send('async_payment_failed'),
        send('expired'),
      ];

      for (let step = 0; step < STEPS; step++) {
        if (step === STEPS / 2) {
          if (end === 'the start') vi.setSystemTime(FIRST_MOMENT_OF_START);
          else await world.makeGames('bracket');
        }
        vi.advanceTimersByTime(1_000);
        await steps[pick(steps.length)]();

        const now = await t.run(async (ctx) => ({
          team: (await ctx.db.get('teams', teamId))!,
          parent: await world.getParent(ctx),
          entries: await ctx.db.query('rosterEntries').collect(),
          places: await ctx.db.query('feeAssessments').collect(),
          payments: await ctx.db.query('payments').collect(),
          fees: await ctx.db.query('billedFees').collect(),
          groups: await ctx.db.query('billedFeeGroups').collect(),
          active: [...(await activeRosterEntryIds(ctx, (await ctx.db.get('teams', teamId))!))],
        }));
        const rostered = now.entries.filter(({ status }) => status === 'rostered');
        const teamPaid = now.payments.some(
          ({ kind, status }) => kind === 'team' && status === 'paid',
        );
        const paidPlayers = now.payments.filter(
          ({ kind, status }) => PLAYER_PAYMENT_KINDS.some((is) => is === kind) && status === 'paid',
        );
        expect({
          confirmed: now.team.confirmedAt !== undefined,
          unpaidEntryCount: now.team.unpaidEntryCount,
        }).toEqual(
          evaluateTeam({
            parent: now.parent,
            teamPrice: !now.parent.teamPriceCents ? 'none' : teamPaid ? 'paid' : 'due',
            rosteredEntryIds: rostered.map(({ _id }) => _id),
            assessments: now.places,
            paidPlayerPrices: paidPlayers,
          }),
        );

        const named = now.places.flatMap(({ rosterEntryId }) => rosterEntryId ?? []);
        expect(new Set(named).size).toBe(named.length);
        const sources = now.places.flatMap(
          ({ releasedFromAssessmentId }) => releasedFromAssessmentId ?? [],
        );
        const released = now.places.filter(({ releasedAt }) => releasedAt !== undefined);
        expect(sources.toSorted()).toEqual(released.map(({ _id }) => _id).toSorted());

        const kept = now.places.filter(({ releasedAt }) => releasedAt === undefined);
        for (const { _id, status, count } of now.payments) {
          const holds = status === 'pending' || status === 'paid' ? count : 0;
          expect(kept.filter(({ paymentId }) => paymentId === _id)).toHaveLength(holds);
        }
        for (const { _id, rosterEntryId } of now.fees) {
          if (rosterEntryId === undefined) continue;
          expect(kept.filter(({ billedFeeId }) => billedFeeId === _id)).toHaveLength(1);
        }
        for (const group of now.groups) {
          const inGroup = now.fees.filter(({ groupId }) => groupId === group._id);
          expect(group.count).toBe(inGroup.length);
          expect(group.amountCents).toBe(
            inGroup.reduce((sum, { amountCents }) => sum + amountCents, 0),
          );
        }

        const held = new Set(
          kept.filter(({ status }) => status !== 'reserved').map((row) => row.rosterEntryId),
        );
        expect(now.active.toSorted()).toEqual(
          rostered.flatMap(({ _id }) => (held.has(_id) ? [_id] : [])).toSorted(),
        );
        const free = kept.filter((row) => !row.rosterEntryId && row.status !== 'reserved');
        const unassessed = rostered.filter(({ _id }) => !named.includes(_id));
        expect(Math.min(free.length, unassessed.length)).toBe(0);
        if (prices === FREE || (prices === TEAM_ONLY && teamPaid)) {
          expect(now.active).toHaveLength(rostered.length);
        }
        if (prices !== FREE && prices !== TEAM_ONLY) expect(now.groups).toEqual([]);
      }
    },
  );
});
