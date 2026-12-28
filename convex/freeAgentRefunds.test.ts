/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { ORGANIZER_FREE_AGENTS_LIMIT } from './freeAgents';
import { FORBIDDEN_CODE } from './lib/forbidden';
import {
  checkoutEvent,
  deleteAccount,
  deliver,
  disputeEvent,
  freeAgentOf,
  homePayment,
  NOW,
  organizerPayment,
  organizerRows,
  paidFreeAgent,
  paymentWorld,
  place,
  refundEvent,
  refusal,
  removeFromTeam,
  SEASON_SLUGS,
  startFreeAgent,
  stubPaymentEnv,
  type PaymentWorld,
  type PaymentWorldOptions,
} from './paymentWorld.setup';
import { fieldsOf, insertLeagueWithProgram } from './test.setup';
import type { Person } from './tournamentWorld.setup';

const PLAYER_PRICED = {
  teamPriceCents: null,
  playerPriceCents: 6_000,
} as const satisfies PaymentWorldOptions;
const SPLIT = {
  teamPriceCents: 40_000,
  playerPriceCents: 6_000,
} as const satisfies PaymentWorldOptions;
/** The first moment of the start date, in the last time zone to reach it. */
const SEASON_STARTS = Date.parse('2030-06-01T12:00:00Z');
const SEASON_STARTED = Date.parse('2030-06-05T12:00:00Z');
const LATER = { created: NOW / 1000 + 60 };

const list = ({ as, leagueOrganizer }: PaymentWorld, who: Person = leagueOrganizer) =>
  as(who).query(api.freeAgents.listForOrganizer, SEASON_SLUGS);

const unplaced = async (world: PaymentWorld) => (await list(world))!.unplacedPayments;

const owedOnBothPages = async (world: PaymentWorld) => [
  (await organizerPayment(world))?.refundableCents,
  (await homePayment(world, world.player))?.refundableCents,
];

const mark = ({ as, leagueOrganizer }: PaymentWorld, freeAgentId: Id<'freeAgents'>) =>
  as(leagueOrganizer).mutation(api.payments.markOffline, { freeAgentId });

/** The player has paid and waits for a team. */
async function paidWorld(options: PaymentWorldOptions = PLAYER_PRICED) {
  const world = await paymentWorld(options);
  return { world, ...(await paidFreeAgent(world, world.player)) };
}

/** Writes the payment again, once for each of `copies`, with the fields each one changes. */
const copyPayment = (
  { t }: PaymentWorld,
  payment: Doc<'payments'>,
  copies: Partial<Doc<'payments'>>[],
) =>
  t.run(async (ctx) => {
    for (const copy of copies) await ctx.db.insert('payments', { ...fieldsOf(payment), ...copy });
  });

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

describe('what a waiting free agent is owed', () => {
  test('is what they paid, on the season page and on their Home', async () => {
    const { world } = await paidWorld();
    expect(await owedOnBothPages(world)).toEqual([6_000, 6_000]);
  });

  test('includes a platform fee added on top', async () => {
    const { world, payment } = await paidWorld({ ...PLAYER_PRICED, feeShownToPayer: true });
    expect(payment.amount).toBe(6_300);
    expect(await owedOnBothPages(world)).toEqual([6_300, 6_300]);
  });

  test('is less by a part refund, and nothing after a full one', async () => {
    const { world, payment } = await paidWorld();

    await deliver(world, refundEvent(payment, { amount_refunded: 2_000 }));
    expect(await owedOnBothPages(world)).toEqual([4_000, 4_000]);
    expect(await organizerPayment(world)).not.toHaveProperty('refunded');

    await deliver(world, refundEvent(payment, { amount_refunded: 6_000 }, LATER));
    expect(await owedOnBothPages(world)).toEqual([undefined, undefined]);
    expect(await organizerPayment(world)).toEqual({
      state: 'paid',
      adjustments: ['Refunded'],
      refunded: true,
    });
  });

  test.each([
    { closes: 'lost', owed: undefined },
    { closes: 'won', owed: 6_000 },
  ] as const)(
    'is nothing while a dispute of it all is open, and then $owed once $closes',
    async ({ closes, owed }) => {
      const { world, payment } = await paidWorld();

      await deliver(world, disputeEvent(payment, 'created'));
      expect(await owedOnBothPages(world)).toEqual([undefined, undefined]);
      expect(await organizerPayment(world)).not.toHaveProperty('refunded');

      await deliver(world, disputeEvent(payment, 'closed', { status: closes }, LATER));
      expect(await owedOnBothPages(world)).toEqual([owed, owed]);
    },
  );

  test('leaves out the disputed part and the refunded part, and is never below nothing', async () => {
    const { world, payment } = await paidWorld();
    await deliver(world, disputeEvent(payment, 'created', { amount: 1_500 }));
    expect(await owedOnBothPages(world)).toEqual([4_500, 4_500]);

    await deliver(world, refundEvent(payment, { amount_refunded: 2_000 }));
    expect(await owedOnBothPages(world)).toEqual([2_500, 2_500]);

    await deliver(world, refundEvent(payment, { amount_refunded: 5_000 }, LATER));
    expect(await owedOnBothPages(world)).toEqual([undefined, undefined]);
  });

  test('is nothing once they are placed, and all of it again when they are removed, also after the start', async () => {
    const { world, freeAgentId } = await paidWorld();

    await place(world, freeAgentId);
    expect(await list(world)).toEqual({ rows: [], hasMore: false, unplacedPayments: [] });

    vi.setSystemTime(SEASON_STARTED);
    await removeFromTeam(world, world.player);
    expect(await owedOnBothPages(world)).toEqual([6_000, 6_000]);
  });

  test.each([
    { when: 'before the season starts', removedAt: SEASON_STARTS - 1, left: undefined },
    { when: 'as it starts', removedAt: SEASON_STARTS, left: true },
  ])(
    'someone taken off their team $when is told so only from the start on',
    async ({ removedAt, left }) => {
      const { world, freeAgentId } = await paidWorld();
      const home = async () => {
        const [row] = await world.as(world.player).query(api.freeAgents.listMine, {});
        return row.leftTeamAfterStart;
      };
      expect(await home()).toBeUndefined();
      await place(world, freeAgentId);
      vi.setSystemTime(removedAt);
      await removeFromTeam(world, world.player);
      vi.setSystemTime(SEASON_STARTED);
      expect(await home()).toBe(left);
      expect(await owedOnBothPages(world)).toEqual([6_000, 6_000]);
    },
  );

  test('someone never placed is not told they left a team, before and after the start', async () => {
    const { world } = await paidWorld();
    for (const now of [NOW, SEASON_STARTED]) {
      vi.setSystemTime(now);
      const [row] = await world.as(world.player).query(api.freeAgents.listMine, {});
      expect(row).not.toHaveProperty('leftTeamAfterStart');
    }
  });

  test('is nothing for one who has not paid, whose payment settles, or whom an organizer marked paid offline', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    expect(await organizerPayment(world)).toEqual({ state: 'due' });

    await startFreeAgent(world, world.player, freeAgentId);
    const unsettled = { session: { payment_status: 'unpaid' } };
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed', unsettled));
    expect(await organizerPayment(world)).toEqual({ state: 'processing' });

    const marked = await freeAgentOf(world, world.traveller);
    await mark(world, marked);
    expect((await organizerRows(world))[1].payment).toEqual({ state: 'paid', paidOffline: true });
    expect(await homePayment(world, world.traveller)).not.toHaveProperty('refundableCents');
    expect(await unplaced(world)).toEqual([]);
  });

  test('is nothing in a season with no player price', async () => {
    const world = await paymentWorld({ teamPriceCents: null });
    await freeAgentOf(world, world.player);
    expect(await organizerPayment(world)).toBeUndefined();
    expect(await unplaced(world)).toEqual([]);
  });

  test('one who was refunded in full is still placed, with no new payment', async () => {
    const { world, freeAgentId, payment } = await paidWorld();
    await deliver(world, refundEvent(payment, {}));

    await place(world, freeAgentId);

    expect(await world.onlyPayment()).toMatchObject({ _id: payment._id, teamId: world.teamId });
    expect((await world.calls()).map(({ operation }) => operation)).toEqual([
      'checkout.sessions.create',
    ]);
    expect((await world.billed()).fees).toEqual([]);
  });
});

describe('the payment of a free agent whose account is deleted', () => {
  test('is listed with its amount, its day, and Stripe’s id, and nothing of the person', async () => {
    const { world, payment } = await paidWorld();
    expect(await unplaced(world)).toEqual([]);

    await deleteAccount(world, world.player);

    expect(await list(world)).toEqual({
      rows: [],
      hasMore: false,
      unplacedPayments: [
        {
          paymentId: payment._id,
          amountCents: 6_000,
          paidAt: payment.paidAt,
          stripePaymentId: payment.paymentIntentId,
        },
      ],
    });
  });

  test('is less by a part refund, and leaves the list after a full one', async () => {
    const { world, payment } = await paidWorld();
    await deleteAccount(world, world.player);

    await deliver(world, refundEvent(payment, { amount_refunded: 2_000 }));
    expect(await unplaced(world)).toMatchObject([{ amountCents: 4_000 }]);

    await deliver(world, refundEvent(payment, {}, LATER));
    expect(await unplaced(world)).toEqual([]);
  });

  test('is listed when it settles after the account is gone', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await startFreeAgent(world, world.player, await freeAgentOf(world, world.player));
    const pending = await world.onlyPayment();
    await deleteAccount(world, world.player);
    expect(await unplaced(world)).toEqual([]);

    await deliver(world, checkoutEvent(pending, 'completed'));

    expect(await unplaced(world)).toMatchObject([{ paymentId: pending._id, amountCents: 6_000 }]);
  });

  test('is not listed for one who was placed first, or who never paid', async () => {
    const { world, freeAgentId } = await paidWorld();
    await place(world, freeAgentId);
    await freeAgentOf(world, world.traveller);

    await deleteAccount(world, world.player);
    await deleteAccount(world, world.traveller);

    expect(await list(world)).toEqual({ rows: [], hasMore: false, unplacedPayments: [] });
  });

  test('is listed for one who was taken off their team first', async () => {
    const { world, freeAgentId, payment } = await paidWorld();
    await place(world, freeAgentId);
    await removeFromTeam(world, world.player);
    await deleteAccount(world, world.player);
    expect(await unplaced(world)).toMatchObject([{ paymentId: payment._id }]);
  });

  test('is found behind a full list of free agents who still wait', async () => {
    const { world, payment } = await paidWorld();
    await deleteAccount(world, world.player);
    const waiting = await world.t.run(async (ctx) => {
      await ctx.db.delete('payments', payment._id);
      const ids: Id<'freeAgents'>[] = [];
      for (let i = 0; i < ORGANIZER_FREE_AGENTS_LIMIT; i++) {
        const userId = await ctx.db.insert('users', {
          ...{ authUserId: `auth-many-${i}`, name: `Many ${i}`, adultConfirmedAt: 1 },
        });
        const freeAgentId = await ctx.db.insert('freeAgents', {
          ...{ organizationId: world.a, seasonId: world.season, userId, status: 'waiting' },
          registeredAt: NOW + i,
        });
        await ctx.db.insert('payments', { ...fieldsOf(payment), freeAgentId });
        ids.push(freeAgentId);
      }
      return ids;
    });
    await copyPayment(world, payment, [{}]);

    const { rows, unplacedPayments } = (await list(world))!;

    expect(rows.map(({ freeAgentId }) => freeAgentId)).toEqual(waiting);
    expect(rows.every((row) => row.payment?.refundableCents === 6_000)).toBe(true);
    expect(unplacedPayments).toHaveLength(1);
  });

  test(`is one of at most ${ORGANIZER_FREE_AGENTS_LIMIT}`, async () => {
    const { world, payment } = await paidWorld();
    await deleteAccount(world, world.player);
    await copyPayment(
      world,
      payment,
      Array.from({ length: ORGANIZER_FREE_AGENTS_LIMIT }, () => ({})),
    );
    expect(await unplaced(world)).toHaveLength(ORGANIZER_FREE_AGENTS_LIMIT);
  });
});

test('no other payment is in the list: a team’s, a player’s, a registration’s, or another season’s free agent’s', async () => {
  const { world, payment } = await paidWorld(SPLIT);
  await deleteAccount(world, world.player);
  const [listed] = (await unplaced(world)) ?? [];

  await world.start();
  await deliver(world, checkoutEvent((await world.payments()).at(-1)!, 'completed'));
  const entryId = await world.entryOf(world.captain);
  await world.startPlayer(world.captain, entryId);
  await deliver(world, checkoutEvent((await world.payments()).at(-1)!, 'completed'));
  const otherSeason = await world.t.run(async (ctx) => {
    const season = (await ctx.db.get('seasons', world.season))!;
    return ctx.db.insert('seasons', { ...fieldsOf(season), name: 'Fall 2030', slug: 'fall-2030' });
  });
  await copyPayment(world, payment, [
    { seasonId: otherSeason },
    { seasonId: undefined, freeAgentId: undefined, kind: 'registration' },
  ]);

  const paid = (await world.payments()).filter(({ status }) => status === 'paid');
  expect(paid).toHaveLength(5);
  expect(await unplaced(world)).toEqual([listed]);
});

test('a captain, a player, an organizer of another league, and a signed-out caller are refused, as before', async () => {
  const { world } = await paidWorld();
  await deleteAccount(world, world.player);
  await world.t.run(async (ctx) => {
    const season = (await ctx.db.get('seasons', world.season))!;
    const league = (await ctx.db.get('leagues', season.leagueId))!;
    const { organizationId, sport, locationIds, playersPerSide, gender, level } = league;
    const leagueId = await insertLeagueWithProgram(ctx, {
      ...{ organizationId, sport, locationIds, playersPerSide, gender, level },
      ...{ name: 'Other League', slug: 'other-league', searchText: 'other league' },
      ageGroup: league.ageGroup,
    });
    const memberships = await ctx.db.query('memberships').collect();
    const other = memberships.find(({ userId }) => userId === world.otherOrganizer.userId)!;
    await ctx.db.patch('memberships', other._id, { leagueIds: [leagueId] });
  });
  await world.join(world.traveller);

  for (const who of [
    world.captain,
    world.traveller,
    world.otherOrganizer,
    world.assignedOrganizer,
    world.foreignAdmin,
  ]) {
    expect(await refusal(list(world, who)), who.name).toEqual({ code: FORBIDDEN_CODE });
  }
  expect(await refusal(world.t.query(api.freeAgents.listForOrganizer, SEASON_SLUGS))).toEqual({
    code: FORBIDDEN_CODE,
  });
  expect(await unplaced(world)).toHaveLength(1);
});
