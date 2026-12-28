/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import type { PaymentRefusal } from './lib/paymentRefusal';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import { insertPlacedFreeAgent, removeRosterEntry } from './lib/rosterWrites';
import { TEAM_MESSAGES } from './lib/teamInput';
import { deleteUserRecord } from './lib/users';
import {
  accept,
  ACCOUNT,
  addPlatformBill,
  checkoutEvent,
  deliver,
  disputeEvent,
  freeAgentOf,
  inviteTo,
  MINUTE,
  NOW,
  paidFreeAgent,
  paymentWorld,
  place,
  refundEvent,
  refusal,
  registerTeam,
  removeAccount,
  SEASON_SLUGS,
  SITE_URL,
  startFreeAgent,
  stubPaymentEnv,
  written,
  type PaymentWorld,
  type PaymentWorldOptions,
} from './paymentWorld.setup';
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
const PAYMENTS_UNAVAILABLE = { code: 'payments_unavailable', organizationName: 'Org A' };
const UNPAID = { code: 'freeAgentUnpaid', message: TEAM_MESSAGES.freeAgentUnpaid };
const SEASON_STARTED = Date.parse('2030-06-05T12:00:00Z');

const refusedAs = (code: PaymentRefusal | typeof FORBIDDEN_CODE) => ({ code });

/** Registers through the public function, as the page does. */
const register = ({ as }: PaymentWorld, who: Person) =>
  as(who).mutation(api.freeAgents.register, SEASON_SLUGS);

const registerPage = ({ as }: PaymentWorld, who: Person) =>
  as(who).query(api.seasons.getForRegistration, SEASON_SLUGS);

const homePayment = async ({ as }: PaymentWorld, who: Person) =>
  (await as(who).query(api.freeAgents.listMine, {}))[0]?.payment;

const organizerRows = async ({ as, leagueOrganizer }: PaymentWorld) =>
  (await as(leagueOrganizer).query(api.freeAgents.listForOrganizer, SEASON_SLUGS))!.rows;

const organizerPayment = async (world: PaymentWorld) => (await organizerRows(world))[0]?.payment;

const freeAgentRow = ({ t }: PaymentWorld, freeAgentId: Id<'freeAgents'>) =>
  t.run((ctx) => ctx.db.get('freeAgents', freeAgentId));

const paymentRow = async (world: PaymentWorld, paymentId: Id<'payments'>) =>
  (await world.payments()).find(({ _id }) => _id === paymentId)!;

const assessments = ({ t }: PaymentWorld) =>
  t.run((ctx) => ctx.db.query('feeAssessments').collect());

const teamRow = ({ t, teamId }: PaymentWorld, id = teamId) =>
  t.run(async (ctx) => (await ctx.db.get('teams', id))!);

const freePlaces = async (world: PaymentWorld, teamId = world.teamId) =>
  (await assessments(world)).filter(
    (row) => row.teamId === teamId && row.rosterEntryId === undefined,
  ).length;

const rosteredEntry = ({ t }: PaymentWorld, who: Person) =>
  t.run(async (ctx) => {
    const entries = await ctx.db.query('rosterEntries').collect();
    return entries.find((row) => row.userId === who.userId && row.status === 'rostered')!;
  });

const removeFromTeam = async (world: PaymentWorld, who: Person) => {
  const entry = await rosteredEntry(world, who);
  await world
    .as(world.leagueOrganizer)
    .mutation(api.rosterEntries.remove, { rosterEntryId: entry._id });
  return entry;
};

const deleteAccount = ({ t }: PaymentWorld, who: Person) =>
  t.run((ctx) => deleteUserRecord(ctx, who.authUserId));

/** So the captain's own entry takes no place that comes free. */
async function payAsCaptain(world: PaymentWorld): Promise<void> {
  await world.startPlayer(world.captain, await world.entryOf(world.captain));
  const payment = (await world.payments()).at(-1)!;
  await deliver(
    world,
    checkoutEvent(payment, 'completed', { session: { payment_intent: 'pi_captain' } }),
  );
}

async function payForTeam(world: PaymentWorld): Promise<Doc<'payments'>> {
  await world.start();
  const payment = (await world.payments()).at(-1)!;
  await deliver(world, checkoutEvent(payment, 'completed'));
  return paymentRow(world, payment._id);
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

describe('registering as a free agent in a season with a player price', () => {
  test('answers the free agent’s id, and they wait with their payment due', async () => {
    const world = await paymentWorld(PLAYER_PRICED);

    const answer = await register(world, world.player);

    const [row] = (await written(world)).freeAgents;
    expect(answer).toEqual({
      freeAgentId: row._id,
      status: 'waiting',
      registeredAt: row.registeredAt,
    });
    expect(await world.payments()).toEqual([]);
    expect(await registerPage(world, world.player)).toMatchObject({
      freeAgent: { status: 'waiting', registeredAt: row.registeredAt, paymentDue: true },
    });
  });

  test.each(['missing', 'onboarding', 'restricted'] as const)(
    'is refused while the account is %s, and writes nothing',
    async (status) => {
      const world = await paymentWorld(PLAYER_PRICED);
      if (status === 'missing') await removeAccount(world);
      else await world.setAccountStatus(status);
      const before = await written(world);

      expect(await refusal(register(world, world.player))).toEqual(PAYMENTS_UNAVAILABLE);

      expect(await written(world)).toEqual(before);
      expect((await registerPage(world, world.player))!.payments).toBe('unavailable');
    },
  );

  test('someone who already waits is told so first, whatever the account', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await register(world, world.player);
    await removeAccount(world);

    expect(await refusal(register(world, world.player))).toMatchObject({
      code: 'alreadyFreeAgent',
    });
  });

  test('goes on while the organization has a past-due bill, because their payment carries the fee', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await addPlatformBill(world);

    const { freeAgentId } = await register(world, world.player);

    await startFreeAgent(world, world.player, freeAgentId);
    expect(await world.onlyPayment()).toMatchObject({ status: 'pending', shortfall: 0 });
  });

  test('works on a deployment with no payments, where they are also placed as before', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await removeAccount(world);
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);

    const { freeAgentId } = await register(world, world.player);
    const page = (await registerPage(world, world.player))!;
    expect(page.payments).toBe('not_configured');
    expect(page.freeAgent).not.toHaveProperty('paymentDue');
    expect((await organizerRows(world))[0]).not.toHaveProperty('payment');

    await place(world, freeAgentId);
    expect(await freeAgentRow(world, freeAgentId)).toMatchObject({ status: 'placed' });
    expect(await assessments(world)).toEqual([]);
  });

  test.each([
    { name: 'the player price alone', prices: PLAYER_PRICED },
    { name: 'beside a team price', prices: SPLIT },
  ])('the register page says what they pay: $name', async ({ prices }) => {
    const world = await paymentWorld(prices);
    expect((await registerPage(world, world.player))!.freeAgentPayment).toEqual({
      priceCents: 6_000,
      amountCents: 6_000,
    });
    expect(await world.t.query(api.seasons.getForRegistration, SEASON_SLUGS)).not.toHaveProperty(
      'freeAgentPayment',
    );
  });
});

describe.each([
  { name: 'only a team price', prices: { teamPriceCents: 40_000 } },
  { name: 'no price', prices: { teamPriceCents: null } },
])('a season with $name', ({ prices }) => {
  test.each(['missing', 'onboarding', 'restricted', 'active'] as const)(
    'registers a free agent, with nothing to pay, while the account is %s',
    async (status) => {
      const world = await paymentWorld(prices);
      if (status === 'missing') await removeAccount(world);
      else await world.setAccountStatus(status);
      expect(await registerPage(world, world.player)).not.toHaveProperty('freeAgentPayment');

      const { freeAgentId, registeredAt } = await register(world, world.player);

      expect((await registerPage(world, world.player))!.freeAgent).toEqual({
        status: 'waiting',
        registeredAt,
      });
      expect(await homePayment(world, world.player)).toBeUndefined();
      expect(await organizerPayment(world)).toBeUndefined();
      expect(await refusal(startFreeAgent(world, world.player, freeAgentId))).toEqual(
        refusedAs('not_priced'),
      );
      expect(await world.payments()).toEqual([]);
    },
  );
});

test('with only a team price, a placed free agent takes a paid place, or is billed past them, as before', async () => {
  const world = await paymentWorld({ minimumRosterSize: 2 });
  await payForTeam(world);

  await place(world, await freeAgentOf(world, world.player));
  expect(await world.places()).toEqual(['entry carried', 'entry prepaid_slot']);
  expect((await world.billed()).fees).toEqual([]);

  await place(world, await freeAgentOf(world, world.traveller));
  expect((await world.billed()).fees).toMatchObject([
    { reason: 'team_only_late_addition', amountCents: 200 },
  ]);
});

test('with no price, a placed free agent is billed the floor, as before', async () => {
  const world = await paymentWorld({ teamPriceCents: null });
  const before = (await world.billed()).fees.length;
  await place(world, await freeAgentOf(world, world.player));
  const { fees } = await world.billed();
  expect(fees).toHaveLength(before + 1);
  expect(fees.at(-1)).toMatchObject({ reason: 'free_season', amountCents: 200 });
});

describe('payments.start for a free agent', () => {
  test('opens one Checkout for the player price, naming the league and season and no person', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    const before = await written(world);

    const { url } = await startFreeAgent(world, world.player, freeAgentId);

    const payment = await world.onlyPayment();
    expect(url).toBe(`${SITE_URL}/app?freeAgentPayment=${payment._id}`);
    expect(await world.calls()).toEqual([
      {
        operation: 'checkout.sessions.create',
        account: ACCOUNT,
        idempotencyKey: `checkout:${payment._id}`,
        amount: 6_000,
        fee: 300,
      },
    ]);
    expect(payment).toMatchObject({
      kind: 'player',
      freeAgentId,
      seasonId: world.season,
      payerUserId: world.player.userId,
      status: 'pending',
      amount: 6_000,
      base: 6_000,
      count: 1,
      percentPart: 300,
      floorPart: 200,
      owed: 300,
      carried: 300,
      shortfall: 0,
      entriesCarried: 0,
      slotsCarried: 0,
      checkoutLineItems: [{ name: 'Summer 2030 player price: Coed 4s', amount: 6_000 }],
      checkoutSuccessUrl: url,
      checkoutCancelUrl: `${SITE_URL}/app?freeAgentPayment=cancelled&freeAgent=${freeAgentId}`,
    });
    expect(payment).not.toHaveProperty('teamId');
    expect(payment).not.toHaveProperty('rosterEntryId');
    expect({ ...(await written(world)), payments: [] }).toEqual(before);
  });

  test('takes the floor when it is larger than the percentage', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, playerPriceCents: 3_000 });
    await startFreeAgent(world, world.player, await freeAgentOf(world, world.player));
    expect(await world.calls()).toMatchObject([{ amount: 3_000, fee: 200 }]);
  });

  test('charges a fee shown to the payer, the same amount on the page, Home, and Checkout', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, feeShownToPayer: true });
    const shown = { priceCents: 6_000, amountCents: 6_300, platformFeeCents: 300 };
    expect((await registerPage(world, world.player))!.freeAgentPayment).toEqual(shown);
    const freeAgentId = await freeAgentOf(world, world.player);
    expect(await homePayment(world, world.player)).toMatchObject({ state: 'due', ...shown });

    await startFreeAgent(world, world.player, freeAgentId);

    expect(await world.calls()).toMatchObject([{ amount: 6_300, fee: 300 }]);
    expect(await homePayment(world, world.player)).toMatchObject({ state: 'pending', ...shown });
  });

  test('throws before it writes when the price can’t carry its whole fee', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, feeFloorCents: 5_980 });
    const freeAgentId = await freeAgentOf(world, world.player);
    await expect(startFreeAgent(world, world.player, freeAgentId)).rejects.toThrow('whole fee');
    expect(await world.payments()).toEqual([]);
  });

  test('two presses at once, or from two tabs, share one payment and one Checkout', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    const press = () => startFreeAgent(world, world.player, freeAgentId);

    const [first, second] = await Promise.all([press(), press()]);
    const third = await press();

    expect(second).toEqual(first);
    expect(third).toEqual(first);
    const payment = await world.onlyPayment();
    const keys = (await world.calls()).map((call) => call.idempotencyKey);
    expect(new Set(keys)).toEqual(new Set([`checkout:${payment._id}`]));
  });

  test('refuses a second payment while a bank payment settles, and once it is paid', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    const press = () => startFreeAgent(world, world.player, freeAgentId);
    await press();
    const payment = await world.onlyPayment();

    await deliver(world, checkoutEvent(payment, 'completed', UNSETTLED));
    expect(await refusal(press())).toEqual(refusedAs('payment_processing'));
    expect(await homePayment(world, world.player)).toMatchObject({ state: 'processing' });
    expect((await registerPage(world, world.player))!.freeAgent).not.toHaveProperty('paymentDue');

    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));
    expect(await refusal(press())).toEqual(refusedAs('already_paid'));
    expect(await homePayment(world, world.player)).toMatchObject({ state: 'paid' });
    expect((await registerPage(world, world.player))!.freeAgent).not.toHaveProperty('paymentDue');
    expect(await world.payments()).toHaveLength(1);
  });

  test.each([
    { how: 'fails', type: 'async_payment_failed', state: 'failed' },
    { how: 'expires', type: 'expired', state: 'due' },
  ] as const)('a Checkout that $how leaves them registered, with Pay', async ({ type, state }) => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    await startFreeAgent(world, world.player, freeAgentId);

    await deliver(world, checkoutEvent(await world.onlyPayment(), type));

    expect(await freeAgentRow(world, freeAgentId)).toMatchObject({ status: 'waiting' });
    expect(await homePayment(world, world.player)).toMatchObject({ state, amountCents: 6_000 });
    await startFreeAgent(world, world.player, freeAgentId);
    expect((await world.payments()).map(({ status }) => status)).toEqual([
      type === 'expired' ? 'expired' : 'failed',
      'pending',
    ]);
  });

  test('they can still pay after registration closes', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    vi.setSystemTime(SEASON_STARTED);
    await startFreeAgent(world, world.player, freeAgentId);
    expect((await world.onlyPayment()).status).toBe('pending');
  });

  test.each(['stranger', 'captain', 'leagueOrganizer', 'admin', 'foreignAdmin'] as const)(
    'refuses %s, who is not the free agent',
    async (who) => {
      const world = await paymentWorld(PLAYER_PRICED);
      const freeAgentId = await freeAgentOf(world, world.player);
      expect(await refusal(startFreeAgent(world, world[who], freeAgentId))).toEqual(
        refusedAs(FORBIDDEN_CODE),
      );
      expect(await world.payments()).toEqual([]);
    },
  );

  test('refuses an unknown id as another person’s, and a signed-out caller', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    await expect(
      world.t.action(api.payments.start, { kind: 'free_agent', freeAgentId }),
    ).rejects.toThrow('Sign in required');
    await world.t.run((ctx) => ctx.db.delete('freeAgents', freeAgentId));
    expect(await refusal(startFreeAgent(world, world.player, freeAgentId))).toEqual(
      refusedAs(FORBIDDEN_CODE),
    );
  });

  test('throws for the id with another kind, beside another id, or left out', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    const caller = world.as(world.player);
    for (const args of [
      { kind: 'player', freeAgentId },
      { kind: 'free_agent', teamId: world.teamId },
      { kind: 'free_agent', freeAgentId, teamId: world.teamId },
      { kind: 'free_agent' },
    ] as const) {
      await expect(caller.action(api.payments.start, args)).rejects.toThrow('A payment is for one');
    }
    expect(await world.payments()).toEqual([]);
  });

  test('refuses someone placed with nothing paid, whose roster entry owes the price instead', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await world.t.run(async (ctx) =>
      insertPlacedFreeAgent(ctx, (await ctx.db.get('teams', world.teamId))!, world.player.userId),
    );
    const [{ _id }] = (await written(world)).freeAgents;
    expect(await refusal(startFreeAgent(world, world.player, _id))).toEqual(
      refusedAs('not_waiting'),
    );
    expect((await registerPage(world, world.player))!.freeAgent).not.toHaveProperty('paymentDue');
  });

  test.each([
    { status: 'restricted', code: 'payments_unavailable' },
    { status: 'onboarding', code: 'payments_unavailable' },
  ] as const)('refuses while the account is $status', async ({ status, code }) => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    await world.setAccountStatus(status);
    expect(await refusal(startFreeAgent(world, world.player, freeAgentId))).toEqual(
      refusedAs(code),
    );
    expect(await homePayment(world, world.player)).toMatchObject({
      state: 'due',
      availability: 'unavailable',
    });
  });
});

describe('who sees a free agent’s payment', () => {
  test('one who waited unpaid from before has it due on Home and on the season page', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await freeAgentOf(world, world.player);
    expect(await homePayment(world, world.player)).toEqual({
      state: 'due',
      paymentId: null,
      priceCents: 6_000,
      amountCents: 6_000,
      availability: 'available',
    });
    expect(await organizerPayment(world)).toEqual({ state: 'due' });
  });

  test('the free agent sees only their own; the organizers see a state and no amount', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await paidFreeAgent(world, world.player);
    await freeAgentOf(world, world.traveller);

    expect(await homePayment(world, world.player)).toMatchObject({ state: 'paid' });
    expect(await homePayment(world, world.traveller)).toMatchObject({ state: 'due' });
    expect((await organizerRows(world)).map(({ payment }) => payment)).toEqual([
      { state: 'paid' },
      { state: 'due' },
    ]);
    for (const who of [world.captain, world.stranger, world.foreignAdmin]) {
      expect(
        await refusal(world.as(who).query(api.freeAgents.listForOrganizer, SEASON_SLUGS)),
      ).toEqual(refusedAs(FORBIDDEN_CODE));
    }
  });

  test('the organizers see an open Checkout as due, and a bank payment as processing', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await startFreeAgent(world, world.player, await freeAgentOf(world, world.player));
    expect(await organizerPayment(world)).toEqual({ state: 'due' });
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed', UNSETTLED));
    expect(await organizerPayment(world)).toEqual({ state: 'processing' });
  });
});

describe('a refund or a dispute before placement', () => {
  test.each([
    { what: 'a full refund', amount: 6_000, text: 'Refunded' },
    { what: 'a part refund', amount: 2_000, text: 'Partly refunded ($20.00)' },
  ])('$what is on both pages, and they can still be placed', async ({ amount, text }) => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { freeAgentId, payment } = await paidFreeAgent(world, world.player);

    await deliver(world, refundEvent(payment, { amount_refunded: amount }));

    expect(await homePayment(world, world.player)).toMatchObject({
      state: 'paid',
      adjustments: [text],
    });
    expect(await organizerPayment(world)).toEqual({ state: 'paid', adjustments: [text] });
    expect(await refusal(startFreeAgent(world, world.player, freeAgentId))).toEqual(
      refusedAs('already_paid'),
    );
    await place(world, freeAgentId);
    expect(await freeAgentRow(world, freeAgentId)).toMatchObject({ status: 'placed' });
  });

  test('a dispute reads on both pages', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { payment } = await paidFreeAgent(world, world.player);
    await deliver(world, disputeEvent(payment, 'created'));
    expect(await homePayment(world, world.player)).toMatchObject({ adjustments: ['Disputed'] });
    expect(await organizerPayment(world)).toMatchObject({ adjustments: ['Disputed'] });
  });
});

describe('placing a free agent in a season with a player price', () => {
  test('hands the payment to the roster entry, with one fee record and nothing billed', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { freeAgentId, payment } = await paidFreeAgent(world, world.player);

    await place(world, freeAgentId);

    const entry = await rosteredEntry(world, world.player);
    expect(await paymentRow(world, payment._id)).toEqual({
      ...payment,
      teamId: world.teamId,
      rosterEntryId: entry._id,
    });
    expect(await assessments(world)).toEqual([
      expect.objectContaining({
        organizationId: world.a,
        seasonId: world.season,
        teamId: world.teamId,
        rosterEntryId: entry._id,
        paymentId: payment._id,
        status: 'carried',
      }),
    ]);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
    expect(await refusal(world.startPlayer(world.player, entry._id))).toEqual(
      refusedAs('already_paid'),
    );
    expect(await refusal(startFreeAgent(world, world.player, freeAgentId))).toEqual(
      refusedAs('already_paid'),
    );
    expect(
      await refusal(
        world
          .as(world.leagueOrganizer)
          .mutation(api.payments.markOffline, { rosterEntryId: entry._id }),
      ),
    ).toEqual(refusedAs('already_paid'));
    expect((await world.playerPayments(world.player))!.own).toMatchObject([
      { state: 'paid', active: true, paymentId: payment._id },
    ]);
  });

  test.each([
    { state: 'due', prepare: () => Promise.resolve() },
    {
      state: 'open',
      prepare: async (world: PaymentWorld, freeAgentId: Id<'freeAgents'>) => {
        await startFreeAgent(world, world.player, freeAgentId);
      },
    },
    {
      state: 'processing',
      prepare: async (world: PaymentWorld, freeAgentId: Id<'freeAgents'>) => {
        await startFreeAgent(world, world.player, freeAgentId);
        await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed', UNSETTLED));
      },
    },
  ])('refuses one whose payment is $state, and writes nothing', async ({ prepare }) => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    await prepare(world, freeAgentId);
    const before = await written(world);

    expect(await refusal(place(world, freeAgentId))).toEqual(UNPAID);

    expect(await written(world)).toEqual(before);
  });

  test('beside the paid event, they end waiting and paid, or placed and paid', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const freeAgentId = await freeAgentOf(world, world.player);
    await startFreeAgent(world, world.player, freeAgentId);
    const event = checkoutEvent(await world.onlyPayment(), 'completed');

    const [placed] = await Promise.all([refusal(place(world, freeAgentId)), deliver(world, event)]);

    const payment = await world.onlyPayment();
    const { status } = (await freeAgentRow(world, freeAgentId))!;
    expect(payment.status).toBe('paid');
    expect(status).toBe(placed === 'no refusal' ? 'placed' : 'waiting');
    expect(payment.teamId).toBe(status === 'placed' ? world.teamId : undefined);
    expect(await assessments(world)).toHaveLength(status === 'placed' ? 1 : 0);
  });

  test('two organizers at once place them once', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { freeAgentId } = await paidFreeAgent(world, world.player);
    const results = await Promise.all([
      refusal(place(world, freeAgentId, world.admin)),
      refusal(place(world, freeAgentId, world.leagueOrganizer)),
    ]);
    expect(results.filter((result) => result === 'no refusal')).toHaveLength(1);
    expect(await assessments(world)).toHaveLength(1);
  });

  test.each(['restricted', 'with a past-due bill'] as const)(
    'goes on while the organization is %s, because nothing is left to charge',
    async (state) => {
      const world = await paymentWorld(PLAYER_PRICED);
      const { freeAgentId } = await paidFreeAgent(world, world.player);
      if (state === 'restricted') await world.setAccountStatus('restricted');
      else await addPlatformBill(world);

      await place(world, freeAgentId);

      expect(await freeAgentRow(world, freeAgentId)).toMatchObject({ status: 'placed' });
    },
  );

  test('a refusal for another reason leaves the payment as it was', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { freeAgentId } = await paidFreeAgent(world, world.player);
    await world.t.run((ctx) => ctx.db.patch('seasons', world.season, { maxRosterSize: 1 }));
    const before = await written(world);
    expect(await refusal(place(world, freeAgentId))).toMatchObject({ code: 'teamFull' });
    expect(await written(world)).toEqual(before);
  });

  test('completes and confirms the smallest roster', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, minimumRosterSize: 2 });
    await payAsCaptain(world);
    expect((await teamRow(world)).confirmedAt).toBeUndefined();

    const { freeAgentId } = await paidFreeAgent(world, world.player);
    await place(world, freeAgentId);

    const team = await teamRow(world);
    expect(team.confirmedAt).toBeTypeOf('number');
    expect(team.unpaidEntryCount).toBe(0);
  });

  test('before the team pays: the team’s count leaves them out', async () => {
    const world = await paymentWorld({ ...SPLIT, minimumRosterSize: 4 });
    const { freeAgentId } = await paidFreeAgent(world, world.player);
    await place(world, freeAgentId);

    const payment = await payForTeam(world);

    expect(payment).toMatchObject({ count: 3, entriesCarried: 1, slotsCarried: 2 });
    expect(await freePlaces(world)).toBe(2);
  });

  test('while the team’s Checkout is open: no place of it is used up', async () => {
    const world = await paymentWorld({ ...SPLIT, minimumRosterSize: 4 });
    const { freeAgentId } = await paidFreeAgent(world, world.player);
    await world.start();
    const pending = (await world.payments()).at(-1)!;

    await place(world, freeAgentId);
    await deliver(world, checkoutEvent(pending, 'completed'));

    expect(await freePlaces(world)).toBe(3);
  });

  test('after the team has paid: its free paid places are unchanged', async () => {
    const world = await paymentWorld({ ...SPLIT, minimumRosterSize: 4 });
    await payForTeam(world);
    const { freeAgentId } = await paidFreeAgent(world, world.player);
    expect(await freePlaces(world)).toBe(3);

    await place(world, freeAgentId);

    expect(await freePlaces(world)).toBe(3);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  });
});

describe('the placement of a free agent on the team page', () => {
  const placementsSeenBy = async (world: PaymentWorld, who: Person) =>
    (await world.as(who).query(api.teams.getForMember, { teamId: world.teamId }))!.roster.map(
      ({ placement }) => placement,
    );

  test('says that a payment leaves with them, and only to those who manage the team', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { freeAgentId } = await paidFreeAgent(world, world.player);
    await place(world, freeAgentId);
    for (const who of [world.captain, world.admin]) {
      expect(await placementsSeenBy(world, who)).toEqual([undefined, { takesPayment: true }]);
    }
    expect(await placementsSeenBy(world, world.player)).toEqual([undefined, undefined]);
  });

  test('says that nothing leaves with them when the team pays for their place', async () => {
    const world = await paymentWorld({ minimumRosterSize: 2 });
    await payForTeam(world);
    await place(world, await freeAgentOf(world, world.player));
    expect(await placementsSeenBy(world, world.captain)).toEqual([
      undefined,
      { takesPayment: false },
    ]);
  });
});

describe('a placed free agent who is removed', () => {
  test.each([
    { when: 'before the season starts', at: NOW + MINUTE },
    { when: 'after the season starts', at: SEASON_STARTED },
  ])('keeps the payment for the next team: $when', async ({ at }) => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { freeAgentId, payment } = await paidFreeAgent(world, world.player);
    const secondTeamId = await world.addTeam(world.rival, 'Net Results');
    await place(world, freeAgentId);
    vi.setSystemTime(at);

    const left = await removeFromTeam(world, world.player);

    expect(await freeAgentRow(world, freeAgentId)).toMatchObject({ status: 'waiting' });
    expect(await paymentRow(world, payment._id)).toEqual(payment);
    expect(await homePayment(world, world.player)).toMatchObject({ state: 'paid' });
    expect(await organizerPayment(world)).toEqual({ state: 'paid' });
    expect(await assessments(world)).toMatchObject([{ rosterEntryId: left._id, releasedAt: at }]);
    expect(await freePlaces(world)).toBe(0);

    await place(world, freeAgentId, world.admin, secondTeamId);

    const entry = await rosteredEntry(world, world.player);
    expect(await world.onlyPayment()).toEqual({
      ...payment,
      teamId: secondTeamId,
      rosterEntryId: entry._id,
    });
    const unreleased = (await assessments(world)).filter(
      ({ releasedAt }) => releasedAt === undefined,
    );
    expect(unreleased).toMatchObject([{ rosterEntryId: entry._id, status: 'carried' }]);
    expect(await freePlaces(world)).toBe(0);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
    expect(await refusal(world.startPlayer(world.player, entry._id))).toEqual(
      refusedAs('already_paid'),
    );
  });

  test('comes back to the same team with the same payment', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, minimumRosterSize: 1 });
    const { freeAgentId, payment } = await paidFreeAgent(world, world.player);
    await place(world, freeAgentId);
    await removeFromTeam(world, world.player);
    await place(world, freeAgentId);
    expect((await world.playerPayments(world.player))!.own).toMatchObject([
      { state: 'paid', active: true, paymentId: payment._id },
    ]);
    expect((await world.playerPayments(world.captain))!.rows).toMatchObject([
      { state: 'due' },
      { state: 'paid' },
    ]);
  });

  test('gives back nothing of the team’s own paid places', async () => {
    const world = await paymentWorld({ ...SPLIT, minimumRosterSize: 4 });
    await payForTeam(world);
    const { freeAgentId } = await paidFreeAgent(world, world.player);
    await place(world, freeAgentId);
    await removeFromTeam(world, world.player);
    expect(await freePlaces(world)).toBe(3);
  });

  test('removing a minor of theirs from the team leaves their own payment where it is', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { freeAgentId, payment } = await paidFreeAgent(world, world.guardian);
    await place(world, freeAgentId);
    const minorEntryId = await world.join(world.guardian, 'Leo Ray');
    const attached = await paymentRow(world, payment._id);

    await world.t.run(async (ctx) =>
      removeRosterEntry(
        ctx,
        (await ctx.db.get('rosterEntries', minorEntryId))!,
        world.captain.userId,
      ),
    );

    expect(await paymentRow(world, payment._id)).toEqual(attached);
    expect(await freeAgentRow(world, freeAgentId)).toMatchObject({ status: 'placed' });
  });

  test('a player who paid on the team, and was never a free agent, still leaves a free paid place', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await payAsCaptain(world);
    const entryId = await world.join(world.player);
    await world.startPlayer(world.player, entryId);
    const payment = (await world.payments()).at(-1)!;
    await deliver(world, checkoutEvent(payment, 'completed'));
    await removeFromTeam(world, world.player);
    expect(await freePlaces(world)).toBe(1);
    expect(await paymentRow(world, payment._id)).toMatchObject({ teamId: world.teamId });
  });
});

test('a refund after placement leaves them on the team, beside their paid price', async () => {
  const world = await paymentWorld(PLAYER_PRICED);
  const { freeAgentId, payment } = await paidFreeAgent(world, world.player);
  await place(world, freeAgentId);
  await deliver(world, refundEvent(payment, {}));
  expect((await rosteredEntry(world, world.player)).teamId).toBe(world.teamId);
  expect((await world.playerPayments(world.player))!.own).toMatchObject([
    { state: 'paid', adjustments: ['Refunded'] },
  ]);
});

test('a paid free agent is refused an invite and a team of their own, and the payment stays', async () => {
  const world = await paymentWorld(PLAYER_PRICED);
  const { payment } = await paidFreeAgent(world, world.player);
  const waiting = { code: 'waitingFreeAgent', message: TEAM_MESSAGES.waitingFreeAgent };
  const token = await inviteTo(world, world.player);
  expect(await refusal(accept(world, world.player, token))).toEqual(waiting);
  expect(await refusal(registerTeam(world, world.player))).toEqual(waiting);
  expect(await world.onlyPayment()).toEqual(payment);
});

describe('a free agent who deletes their account', () => {
  test('with a Checkout open: the payment stays, and a later paid event applies', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await startFreeAgent(world, world.player, await freeAgentOf(world, world.player));
    const pending = await world.onlyPayment();

    await deleteAccount(world, world.player);

    expect((await written(world)).freeAgents).toEqual([]);
    expect(await world.onlyPayment()).toEqual(pending);
    expect(await deliver(world, checkoutEvent(pending, 'completed'))).toEqual({
      status: 200,
      text: 'applied',
    });
    expect((await world.onlyPayment()).status).toBe('paid');
    expect(await organizerRows(world)).toEqual([]);
  });

  test('once paid and waiting: the payment stays, and a refund still reaches it', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    const { payment } = await paidFreeAgent(world, world.player);
    await deleteAccount(world, world.player);
    expect(await world.onlyPayment()).toEqual(payment);
    expect((await deliver(world, refundEvent(payment, {}))).text).toBe('applied');
    expect((await world.onlyPayment()).refundedAmount).toBe(6_000);
  });

  test('once placed, before the season starts: the team gets one free paid place', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await payAsCaptain(world);
    const { freeAgentId, payment } = await paidFreeAgent(world, world.player);
    await place(world, freeAgentId);
    const attached = await paymentRow(world, payment._id);

    await deleteAccount(world, world.player);

    expect(await freePlaces(world)).toBe(1);
    expect(await paymentRow(world, payment._id)).toEqual(attached);
    expect(attached.teamId).toBe(world.teamId);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  });

  test('once removed from the team: the team gets no free paid place', async () => {
    const world = await paymentWorld(PLAYER_PRICED);
    await payAsCaptain(world);
    const { freeAgentId, payment } = await paidFreeAgent(world, world.player);
    await place(world, freeAgentId);
    await removeFromTeam(world, world.player);
    await deleteAccount(world, world.player);
    expect(await freePlaces(world)).toBe(0);
    expect((await paymentRow(world, payment._id)).teamId).toBeUndefined();
  });
});
