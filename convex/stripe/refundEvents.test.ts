/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Doc, Id } from '../_generated/dataModel';
import type { PaymentRefusal } from '../lib/paymentRefusal';
import { removeRosterEntry } from '../lib/rosterWrites';
import {
  checkoutEvent,
  deliver,
  disputeEvent,
  NOW,
  OTHER_ACCOUNT,
  paidFreeAgent,
  paymentWorld,
  refundEvent,
  stubPaymentEnv,
  type DisputeFields,
  type PaymentRecords,
  type PaymentWorld,
} from '../paymentWorld.setup';
import { registrationWorld, type RegistrationKind } from '../registrationWorld.setup';
import schema from '../schema';

const SECONDS = NOW / 1000;
const DEC_10 = Date.UTC(2026, 11, 10) / 1000;
const DEC_20 = Date.UTC(2026, 11, 20) / 1000;
const APPLIED = { status: 200, text: 'applied' };

type TableName = keyof typeof schema.tables;

/** Every stored row but the processed events, so a test proves what an event did not touch. */
const everyTable = (world: PaymentRecords) =>
  world.t.run(async (ctx) => {
    const names = (Object.keys(schema.tables) as TableName[]).filter(
      (name) => name !== 'stripeEvents',
    );
    const rows = await Promise.all(names.map((name) => ctx.db.query(name).collect()));
    const scheduled = await ctx.db.system.query('_scheduled_functions').collect();
    return { ...Object.fromEntries(names.map((name, index) => [name, rows[index]])), scheduled };
  });

type Snapshot = Awaited<ReturnType<typeof everyTable>> & { payments?: Doc<'payments'>[] };

/** The snapshot with the refund and dispute fields taken off its payments. */
function withoutAdjustments(snapshot: Snapshot): object {
  const isAdjustment = (field: string) => /^(refunded|dispute)/.test(field);
  return {
    ...snapshot,
    payments: snapshot.payments!.map((payment) =>
      Object.fromEntries(Object.entries(payment).filter(([field]) => !isAdjustment(field))),
    ),
  };
}

async function pay(
  world: PaymentRecords,
  start: () => Promise<unknown>,
  paymentIntentId: string,
): Promise<Doc<'payments'>> {
  await start();
  const pending = (await world.payments()).at(-1)!;
  const session = { payment_intent: paymentIntentId };
  expect(await deliver(world, checkoutEvent(pending, 'completed', { session }))).toEqual(APPLIED);
  return paymentNow(world, pending._id);
}

const paymentNow = async (world: PaymentRecords, paymentId: Id<'payments'>) =>
  (await world.payments()).find(({ _id }) => _id === paymentId)!;

/** A confirmed team of four whose $400.00 team price is paid. */
async function paidTeam() {
  const world = await paymentWorld({ rostered: 4 });
  const payment = await pay(world, () => world.start(), 'pi_team');
  return { world, payment };
}

async function paidPlayer() {
  const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 6_000 });
  const entryId = await world.join(world.player);
  const payment = await pay(world, () => world.startPlayer(world.player, entryId), 'pi_player');
  return { world, payment };
}

/** A player added past the places the team price paid for, who has paid their own. */
async function paidLateAddition() {
  const world = await paymentWorld({ rostered: 4, playerPriceCents: 6_000 });
  await pay(world, () => world.start(), 'pi_team');
  const entryId = await world.join(world.player);
  const payment = await pay(world, () => world.startPlayer(world.player, entryId), 'pi_late');
  expect(payment.kind).toBe('late_addition');
  return { world, payment };
}

/** A free agent who has paid and is on no team yet. */
async function paidWaitingFreeAgent() {
  const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 6_000 });
  const { payment } = await paidFreeAgent(world, world.player);
  return { world, payment };
}

async function paidRegistration(kind: RegistrationKind) {
  const world = await registrationWorld({ kind });
  const registration = await world.register();
  const payment = await pay(world, () => world.start(registration), 'pi_registration');
  return { world, payment };
}

const PAID_WORLDS: [string, () => Promise<{ world: PaymentRecords; payment: Doc<'payments'> }>][] =
  [
    ['a team payment', paidTeam],
    ['a player payment', paidPlayer],
    ['a late addition’s payment', paidLateAddition],
    ['a waiting free agent’s payment', paidWaitingFreeAgent],
    ['a camp registration’s payment', () => paidRegistration('camp')],
    ['a training registration’s payment', () => paidRegistration('series')],
  ];

const teamOf = (world: PaymentWorld) =>
  world.t.run(async (ctx) => (await ctx.db.get('teams', world.teamId))!);

const captainWords = async (world: PaymentWorld) => (await world.teamPayment())!.adjustments;

/** The warnings the event route logs; Better Auth also warns, once a test file. */
const eventWarnings = () =>
  vi
    .mocked(console.warn)
    .mock.calls.map(([line]) => String(line))
    .filter((line) => line.startsWith('Stripe event'));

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

describe('charge.refunded', () => {
  test('records what is refunded in all, beside a payment that stays paid', async () => {
    const { world, payment } = await paidTeam();

    const event = refundEvent(payment, { amount_refunded: 2_000 }, { created: SECONDS + 5 });
    expect(await deliver(world, event)).toEqual(APPLIED);

    expect(await paymentNow(world, payment._id)).toEqual({
      ...payment,
      refundedAmount: 2_000,
      refundedAt: NOW + 5_000,
    });
    expect(await captainWords(world)).toEqual(['Partly refunded ($20.00)']);
    expect(eventWarnings()).toEqual([]);
  });

  test('a second refund raises the total, up to a full one', async () => {
    const { world, payment } = await paidTeam();
    await deliver(world, refundEvent(payment, { amount_refunded: 2_000 }));

    await deliver(
      world,
      refundEvent(payment, { amount_refunded: 40_000 }, { created: SECONDS + 9 }),
    );

    expect(await paymentNow(world, payment._id)).toMatchObject({
      status: 'paid',
      refundedAmount: 40_000,
      refundedAt: NOW + 9_000,
    });
    expect(await captainWords(world)).toEqual(['Refunded']);
  });

  test.each([
    { late: 2_000, name: 'a smaller total' },
    { late: 3_000, name: 'the same total' },
  ])('$name that arrives late changes nothing', async ({ late }) => {
    const { world, payment } = await paidTeam();
    await deliver(
      world,
      refundEvent(payment, { amount_refunded: 3_000 }, { created: SECONDS + 9 }),
    );
    const refunded = await paymentNow(world, payment._id);

    const event = refundEvent(payment, { amount_refunded: late }, { created: SECONDS + 20 });
    expect(await deliver(world, event)).toEqual(APPLIED);

    expect(await paymentNow(world, payment._id)).toEqual(refunded);
    expect(refunded.refundedAmount).toBe(3_000);
  });

  test('two refunds that arrive together keep the larger total', async () => {
    const { world, payment } = await paidTeam();
    await Promise.all(
      [3_000, 2_000].map((amount_refunded) =>
        deliver(world, refundEvent(payment, { amount_refunded })),
      ),
    );
    expect((await paymentNow(world, payment._id)).refundedAmount).toBe(3_000);
  });
});

describe('charge.dispute events', () => {
  type Step = [
    type: Parameters<typeof disputeEvent>[1],
    dispute: DisputeFields,
    /** Seconds after the first event. */
    after: number,
  ];

  /** Delivers the steps in order; each is applied, whether or not it changes the payment. */
  async function disputed(steps: readonly Step[]) {
    const { world, payment } = await paidTeam();
    for (const [type, dispute, after] of steps) {
      const event = disputeEvent(payment, type, dispute, { created: SECONDS + after });
      expect(await deliver(world, event)).toEqual(APPLIED);
    }
    return { world, payment, stored: await paymentNow(world, payment._id) };
  }

  test('created stores the dispute and when a response is due', async () => {
    const { world, payment, stored } = await disputed([['created', { due_by: DEC_10 }, 0]]);

    expect(stored).toEqual({
      ...payment,
      disputeId: 'du_1',
      disputeAmount: 40_000,
      disputeStatus: 'open',
      disputeNeedsResponse: true,
      disputeEvidenceDueBy: DEC_10 * 1000,
      disputeEventCreated: NOW,
    });
    expect(await captainWords(world)).toEqual(['Disputed']);
    expect(eventWarnings()).toEqual([]);
  });

  test.each([0, null])('stores no due date for due_by %s', async (due_by) => {
    const { stored } = await disputed([['created', { due_by }, 0]]);
    expect(stored.disputeStatus).toBe('open');
    expect(stored).not.toHaveProperty('disputeEvidenceDueBy');
  });

  test('stores the part of the payment that is disputed', async () => {
    const { stored } = await disputed([['created', { amount: 20_000 }, 0]]);
    expect(stored.disputeAmount).toBe(20_000);
  });

  test('a newer update replaces the due date and whether a response is needed', async () => {
    const opened: Step = ['created', { status: 'warning_needs_response', due_by: DEC_10 }, 0];
    const escalated: Step = ['updated', { status: 'needs_response', due_by: DEC_20 }, 10];
    const answered: Step = ['updated', { status: 'under_review' }, 20];

    expect((await disputed([opened, escalated])).stored).toMatchObject({
      disputeStatus: 'open',
      disputeNeedsResponse: true,
      disputeEvidenceDueBy: DEC_20 * 1000,
    });
    const { stored } = await disputed([opened, escalated, answered]);
    expect(stored).toMatchObject({ disputeStatus: 'open', disputeNeedsResponse: false });
    expect(stored).not.toHaveProperty('disputeEvidenceDueBy');
  });

  test.each(['updated', 'closed'] as const)(
    '%s stores a dispute whose created event never came',
    async (type) => {
      const { stored } = await disputed([[type, { status: 'under_review' }, 0]]);
      expect(stored).toMatchObject({ disputeId: 'du_1', disputeStatus: 'open' });
    },
  );

  test.each([
    ['needs_response', 'open', true, ['Disputed']],
    ['warning_needs_response', 'open', true, ['Disputed']],
    ['under_review', 'open', false, ['Disputed']],
    ['warning_under_review', 'open', false, ['Disputed']],
    ['a_status_from_a_later_api', 'open', false, ['Disputed']],
    ['won', 'closed', false, undefined],
    ['warning_closed', 'closed', false, undefined],
    ['prevented', 'closed', false, undefined],
    ['lost', 'lost', false, ['Dispute lost']],
  ] as const)('Stripe’s %s is stored as %s', async (status, stored, needsResponse, words) => {
    const { world, stored: payment } = await disputed([
      ['created', { status: 'needs_response' }, 0],
      ['updated', { status }, 10],
    ]);
    expect(payment).toMatchObject({
      status: 'paid',
      disputeStatus: stored,
      disputeNeedsResponse: needsResponse,
    });
    expect(await captainWords(world)).toEqual(words);
  });

  test.each<{ name: string; steps: Step[]; status: string; needsResponse: boolean }>([
    {
      name: 'a late created never reopens a lost dispute',
      steps: [
        ['closed', { status: 'lost' }, 10],
        ['created', {}, 0],
      ],
      status: 'lost',
      needsResponse: false,
    },
    {
      name: 'an older update never reopens a lost dispute',
      steps: [
        ['closed', { status: 'lost' }, 10],
        ['updated', { status: 'needs_response' }, 9],
      ],
      status: 'lost',
      needsResponse: false,
    },
    {
      name: 'an update of the same second never reopens a lost dispute',
      steps: [
        ['closed', { status: 'lost' }, 10],
        ['updated', { status: 'under_review' }, 10],
      ],
      status: 'lost',
      needsResponse: false,
    },
    {
      name: 'an update of the same second never reopens a dispute that was won',
      steps: [
        ['closed', { status: 'won' }, 10],
        ['updated', { status: 'under_review' }, 10],
      ],
      status: 'closed',
      needsResponse: false,
    },
    {
      name: 'a closing of the same second as the created event applies',
      steps: [
        ['created', {}, 0],
        ['closed', { status: 'lost' }, 0],
      ],
      status: 'lost',
      needsResponse: false,
    },
    {
      name: 'a newer event reopens a lost dispute',
      steps: [
        ['closed', { status: 'lost' }, 10],
        ['updated', { status: 'needs_response' }, 20],
      ],
      status: 'open',
      needsResponse: true,
    },
    {
      name: 'a reopened dispute can be won',
      steps: [
        ['closed', { status: 'lost' }, 10],
        ['updated', { status: 'needs_response' }, 20],
        ['closed', { status: 'won' }, 30],
      ],
      status: 'closed',
      needsResponse: false,
    },
  ])('$name', async ({ steps, status, needsResponse }) => {
    const { stored } = await disputed(steps);
    expect(stored).toMatchObject({ disputeStatus: status, disputeNeedsResponse: needsResponse });
  });

  describe('of a second dispute on the same charge', () => {
    const second: DisputeFields = { id: 'du_2', amount: 10_000 };

    test.each(['won', 'lost'] as const)('replaces one that is %s when newer', async (status) => {
      const { world, stored } = await disputed([
        ['closed', { status, due_by: DEC_10 }, 10],
        ['created', second, 20],
      ]);
      expect(stored).toMatchObject({
        disputeId: 'du_2',
        disputeAmount: 10_000,
        disputeStatus: 'open',
        disputeNeedsResponse: true,
        disputeEventCreated: NOW + 20_000,
      });
      expect(stored).not.toHaveProperty('disputeEvidenceDueBy');
      expect(await captainWords(world)).toEqual(['Disputed']);
    });

    test.each<{ name: string; first: Step; after: number }>([
      { name: 'one that is open', first: ['created', {}, 0], after: 20 },
      { name: 'one lost since', first: ['closed', { status: 'lost' }, 10], after: 5 },
      { name: 'one lost in the same second', first: ['closed', { status: 'lost' }, 10], after: 10 },
    ])('never replaces $name', async ({ first, after }) => {
      const { stored: kept } = await disputed([first]);
      const { stored } = await disputed([first, ['created', second, after]]);
      const disputeOf = ({ disputeId, disputeStatus, disputeEventCreated }: Doc<'payments'>) => ({
        disputeId,
        disputeStatus,
        disputeEventCreated,
      });
      expect(disputeOf(stored)).toEqual(disputeOf(kept));
      expect(stored.disputeId).toBe('du_1');
    });
  });
});

const REFUND = (payment: Doc<'payments'>) => refundEvent(payment, {});
const LOST = (payment: Doc<'payments'>) => disputeEvent(payment, 'closed', { status: 'lost' });
const ADJUSTMENTS = [
  ['a full refund', REFUND],
  ['a partial refund', (payment: Doc<'payments'>) => refundEvent(payment, { amount_refunded: 1 })],
  ['an opened dispute', (payment: Doc<'payments'>) => disputeEvent(payment, 'created')],
  ['an updated dispute', (payment: Doc<'payments'>) => disputeEvent(payment, 'updated')],
  ['a lost dispute', LOST],
] as const;

describe('nothing else moves', () => {
  describe.each(PAID_WORLDS)('with %s', (_, open) => {
    test.each(ADJUSTMENTS)(
      '%s changes only the payment’s own record of it',
      async (_name, event) => {
        const { world, payment } = await open();
        const before = await everyTable(world);
        const calls = await world.calls();

        expect(await deliver(world, event(payment))).toEqual(APPLIED);

        const after = await everyTable(world);
        expect(withoutAdjustments(after)).toEqual(withoutAdjustments(before));
        expect(after).not.toEqual(before);
        expect(await world.calls()).toEqual(calls);
      },
    );
  });

  test.each([
    ['a full refund', REFUND],
    ['a lost dispute', LOST],
  ])('after %s the team stays confirmed and cannot pay again', async (_, event) => {
    const { world, payment } = await paidTeam();
    expect((await teamOf(world)).confirmedAt).toBeDefined();

    await deliver(world, event(payment));
    // A roster change looks at the team again, with the refunded payment in place.
    const captainEntry = await world.entryOf(world.captain);
    await world.t.run(async (ctx) => {
      const entries = await ctx.db.query('rosterEntries').collect();
      const last = entries.filter(({ _id }) => _id !== captainEntry).at(-1)!;
      await removeRosterEntry(ctx, last, world.captain.userId);
    });
    await world.join(world.player);

    expect(await teamOf(world)).toMatchObject({ unpaidEntryCount: 0 });
    expect((await teamOf(world)).confirmedAt).toBeDefined();
    await expect(world.start()).rejects.toMatchObject({
      data: { code: 'already_paid' satisfies PaymentRefusal },
    });
    expect((await world.billed()).fees).toEqual([]);
  });

  test.each([
    ['a full refund', REFUND],
    ['a lost dispute', LOST],
  ])('after %s a player stays active and cannot pay again', async (_, event) => {
    const { world, payment } = await paidPlayer();
    await deliver(world, event(payment));
    const [own] = (await world.playerPayments(world.player))!.own;
    expect(own).toMatchObject({ state: 'paid', active: true });
    await expect(world.startPlayer(world.player, own.rosterEntryId)).rejects.toMatchObject({
      data: { code: 'already_paid' satisfies PaymentRefusal },
    });
  });
});

describe('a player removed during Checkout and rostered again, who paid both times', () => {
  async function paidTwice() {
    const world = await paymentWorld({ teamPriceCents: null, playerPriceCents: 6_000 });
    const removed = await world.join(world.player);
    await world.startPlayer(world.player, removed);
    const first = await world.onlyPayment();
    await world.t.run(async (ctx) =>
      removeRosterEntry(ctx, (await ctx.db.get('rosterEntries', removed))!, world.captain.userId),
    );
    const rostered = await world.join(world.player);
    const second = await pay(world, () => world.startPlayer(world.player, rostered), 'pi_second');
    const session = { payment_intent: 'pi_first' };
    await deliver(world, checkoutEvent(first, 'completed', { session }));
    return { world, first: await paymentNow(world, first._id), second };
  }

  test.each([
    ['refund', REFUND, 'Earlier payment: Refunded'],
    ['lost dispute', LOST, 'Earlier payment: Dispute lost'],
  ])('a %s of the first is recorded on it, and shown as the earlier payment', async (...row) => {
    const [, event, words] = row;
    const { world, first, second } = await paidTwice();
    expect([first.status, second.status]).toEqual(['paid', 'paid']);
    const before = await everyTable(world);

    expect(await deliver(world, event(first))).toEqual(APPLIED);

    expect(await paymentNow(world, second._id)).toEqual(second);
    expect(await paymentNow(world, first._id)).not.toEqual(first);
    expect(withoutAdjustments(await everyTable(world))).toEqual(withoutAdjustments(before));
    expect((await world.playerPayments(world.player))!.own).toMatchObject([
      { state: 'paid', paymentId: second._id, adjustments: [words] },
    ]);
    const rowOf = async (who: PaymentWorld['player']) =>
      (await world.playerPayments(who))!.rows!.find(
        ({ rosterEntryId }) => rosterEntryId === second.rosterEntryId,
      );
    expect(await rowOf(world.leagueOrganizer)).toMatchObject({
      state: 'paid',
      adjustments: [words],
    });
    expect(await rowOf(world.captain)).not.toHaveProperty('adjustments');
  });

  test('refunds of both read apart, the current payment first', async () => {
    const { world, first, second } = await paidTwice();
    await deliver(world, REFUND(first));
    await deliver(world, refundEvent(second, { amount_refunded: 2_000 }));
    expect((await world.playerPayments(world.player))!.own[0].adjustments).toEqual([
      'Partly refunded ($20.00)',
      'Earlier payment: Refunded',
    ]);
  });
});

describe('the pipeline', () => {
  const EVENTS = [
    ['a refund', REFUND],
    ['a dispute', (payment: Doc<'payments'>) => disputeEvent(payment, 'created')],
  ] as const;

  async function expectNothing(
    world: PaymentWorld,
    delivery: () => ReturnType<typeof deliver>,
    expected: { status: number; text?: string },
  ) {
    const before = await everyTable(world);
    expect(await delivery()).toMatchObject(expected);
    expect(await everyTable(world)).toEqual(before);
  }

  test.each(EVENTS)('%s delivered twice is applied once', async (_, event) => {
    const { world, payment } = await paidTeam();
    const sent = event(payment);
    await deliver(world, sent);
    await expectNothing(world, () => deliver(world, sent), { status: 200, text: 'duplicate' });
  });

  test.each(EVENTS)('%s with a bad signature is refused and not recorded', async (_, event) => {
    const { world, payment } = await paidTeam();
    const events = () => world.t.run((ctx) => ctx.db.query('stripeEvents').collect());
    const recorded = await events();
    await expectNothing(world, () => deliver(world, event(payment), { secret: 'wrong' }), {
      status: 400,
    });
    expect(await events()).toEqual(recorded);
  });

  test.each([
    ['a refund on an account nobody has', refundEvent, 'acct_of_nobody', 'ignored_unknown_account'],
    ["a refund on another organization's", refundEvent, OTHER_ACCOUNT, 'rejected_mismatch'],
  ] as const)('%s changes nothing', async (_, event, account, text) => {
    const { world, payment } = await paidTeam();
    const sent = event(payment, {}, { account });
    await expectNothing(world, () => deliver(world, sent), { status: 200, text });
  });

  test('a dispute on another organization’s account changes nothing', async () => {
    const { world, payment } = await paidTeam();
    const sent = disputeEvent(payment, 'created', {}, { account: OTHER_ACCOUNT });
    await expectNothing(world, () => deliver(world, sent), {
      status: 200,
      text: 'rejected_mismatch',
    });
  });

  test.each([
    ['a charge of another amount', (p: Doc<'payments'>) => refundEvent(p, { amount: 39_999 })],
    ['a charge in another currency', (p: Doc<'payments'>) => refundEvent(p, { currency: 'eur' })],
    [
      'a dispute above the payment',
      (p: Doc<'payments'>) => disputeEvent(p, 'created', { amount: 40_001 }),
    ],
    [
      'a dispute in another currency',
      (p: Doc<'payments'>) => disputeEvent(p, 'created', { currency: 'eur' }),
    ],
  ])('%s changes nothing', async (_, event) => {
    const { world, payment } = await paidTeam();
    await expectNothing(world, () => deliver(world, event(payment)), {
      status: 200,
      text: 'rejected_mismatch',
    });
  });

  test('an account the organization has connected since is not the payment’s', async () => {
    const { world, payment } = await paidTeam();
    await world.patchPayment(payment._id, { stripeAccountId: 'acct_before' });
    await expectNothing(world, () => deliver(world, REFUND(payment)), {
      status: 200,
      text: 'rejected_mismatch',
    });
  });

  test.each([
    ['a PaymentIntent no payment has', 'pi_from_the_dashboard'],
    ['no PaymentIntent', null],
  ])('%s is ignored', async (_, payment_intent) => {
    const { world, payment } = await paidTeam();
    // A payment with no PaymentIntent must not match a charge that has none.
    await world.patchPayment(payment._id, { paymentIntentId: undefined });
    for (const sent of [
      refundEvent(payment, { payment_intent }),
      disputeEvent(payment, 'created', { payment_intent }),
    ]) {
      await expectNothing(world, () => deliver(world, sent), {
        status: 200,
        text: 'ignored_unknown_payment',
      });
    }
  });

  test.each(EVENTS)('%s of a payment that is not paid asks for a review', async (_, event) => {
    const { world, payment } = await paidTeam();
    await world.patchPayment(payment._id, { status: 'expired' });
    await expectNothing(world, () => deliver(world, event(payment)), {
      status: 200,
      text: 'owner_review',
    });
  });

  test('each event runs on its own route only', async () => {
    const { world, payment } = await paidTeam();
    const onPlatform = { ...REFUND(payment), account: undefined };
    await expectNothing(world, () => deliver(world, onPlatform, { route: 'platform' }), {
      status: 200,
      text: 'ignored_type',
    });
    const feeRefund = { ...REFUND(payment), id: 'evt_fee', type: 'application_fee.refunded' };
    await expectNothing(world, () => deliver(world, feeRefund), {
      status: 200,
      text: 'ignored_type',
    });
  });

  test.each([
    ['application_fee.refunded', 'owner_review'],
    ['application_fee.created', 'ignored_type'],
  ])('%s on the platform route records %s and nothing else', async (type, text) => {
    const { world } = await paidTeam();
    const calls = await world.calls();
    const event = {
      id: 'evt_application_fee',
      object: 'event',
      livemode: false,
      type,
      created: SECONDS,
      data: { object: { id: 'fee_1', object: 'application_fee', amount: 2_000 } },
    };
    await expectNothing(world, () => deliver(world, event, { route: 'platform' }), {
      status: 200,
      text,
    });
    expect(await world.calls()).toEqual(calls);
  });
});
