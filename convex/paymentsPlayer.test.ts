/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { FORBIDDEN_CODE } from './lib/forbidden';
import type { PaymentRefusal } from './lib/paymentRefusal';
import { PREVIEW_ORIGIN_PATTERN } from './lib/previewOrigin';
import { removeRosterEntry } from './lib/rosterWrites';
import { deleteUserRecord } from './lib/users';
import {
  ACCOUNT,
  checkoutEvent,
  deliver,
  disputeEvent,
  MINUTE,
  NOW,
  OTHER_ACCOUNT,
  PARENTS,
  paymentWorld,
  refundEvent,
  SITE_URL,
  stubPaymentEnv,
  waitingChecks,
  type PaymentWorld,
} from './paymentWorld.setup';
import { savedMinorId } from './savedMinors.setup';

const PLAYER_PRICED = {
  teamPriceCents: null,
  playerPriceCents: 6_000,
  minimumRosterSize: 4,
} as const;
const SPLIT = { teamPriceCents: 40_000, playerPriceCents: 3_000, minimumRosterSize: 4 } as const;
const UNSETTLED = { session: { payment_status: 'unpaid' } };

async function refusal(call: Promise<unknown>): Promise<unknown> {
  const failure: unknown = await call.then(
    () => 'no refusal',
    (error: unknown) => error,
  );
  return failure instanceof ConvexError ? (failure.data as { code?: unknown }).code : failure;
}

const code = (value: PaymentRefusal) => value;

type Parent = PaymentWorld['parent'];

async function playerWorld(
  parent: Parent,
  options: Parameters<typeof paymentWorld>[0] = PLAYER_PRICED,
) {
  const world = await paymentWorld({ ...options, parent });
  const entryId = await world.join(world.player);
  return { world, entryId, pay: () => world.startPlayer(world.player, entryId) };
}

const newest = async (world: PaymentWorld) => (await world.payments()).at(-1)!;

const assessmentOf = (world: PaymentWorld, entryId: Id<'rosterEntries'>) =>
  world.t.run(async (ctx) =>
    (await ctx.db.query('feeAssessments').collect())
      .filter(({ rosterEntryId }) => rosterEntryId === entryId)
      .map(({ status, paymentId }) => ({ status, paymentId })),
  );

const ownState = async (world: PaymentWorld, who = world.player) =>
  (await world.playerPayments(who))!.own.map(({ state }) => state);

async function payForTeam(world: PaymentWorld) {
  await world.start();
  const payment = await newest(world);
  await deliver(world, checkoutEvent(payment, 'completed'));
  return payment;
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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(PARENTS)('payments.start for a roster entry of a %s', (parent) => {
  test('reserves the entry and opens one Checkout on the organization account', async () => {
    const { world, entryId, pay } = await playerWorld(parent);

    const { url } = await pay();

    const payment = await world.onlyPayment();
    const page = `${SITE_URL}/app/teams/${world.teamId}`;
    expect(url).toBe(`${page}?playerPayment=${payment._id}`);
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
      rosterEntryId: entryId,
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
      entriesCarried: 1,
      slotsCarried: 0,
      checkoutLineItems: [{ name: `${world.parentName} player price: Sand Sharks`, amount: 6_000 }],
      checkoutSuccessUrl: url,
      checkoutCancelUrl: `${page}?playerPayment=cancelled&entry=${entryId}`,
    });
    expect(payment.checkoutCustomerEmail).toBeUndefined();
    expect(await assessmentOf(world, entryId)).toEqual([
      { status: 'reserved', paymentId: payment._id },
    ]);
    expect(await waitingChecks(world)).toEqual([payment.createdAt + 50 * MINUTE]);
  });

  test('charges the floor when it is larger than the percentage', async () => {
    const { world, pay } = await playerWorld(parent, { ...PLAYER_PRICED, playerPriceCents: 3_000 });
    await pay();
    expect(await world.calls()).toMatchObject([{ amount: 3_000, fee: 200 }]);
    expect(await world.onlyPayment()).toMatchObject({ count: 1, percentPart: 150, floorPart: 200 });
  });

  test.each([
    { playerPriceCents: 6_000, amount: 6_300, fee: 300 },
    { playerPriceCents: 3_000, amount: 3_200, fee: 200 },
  ])(
    'adds a shown fee of $fee, and the page shows the same amount before and during the payment',
    async ({ playerPriceCents, amount, fee }) => {
      const { world, pay } = await playerWorld(parent, {
        ...PLAYER_PRICED,
        playerPriceCents,
        feeShownToPayer: true,
      });
      const shown = { priceCents: playerPriceCents, amountCents: amount, platformFeeCents: fee };
      expect((await world.playerPayments(world.player))!.own).toMatchObject([
        { state: 'due', ...shown },
      ]);

      await pay();

      expect(await world.calls()).toMatchObject([{ amount, fee }]);
      expect((await world.onlyPayment()).checkoutLineItems[1]).toEqual({
        name: 'Platform fee',
        amount: fee,
      });
      expect((await world.playerPayments(world.player))!.own).toMatchObject([
        { state: 'pending', ...shown },
      ]);
    },
  );

  test('sends Stripe the payer’s email and nothing that names the minor', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
    const entryId = await world.join(world.guardian, 'Leopold Quillfeather');
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
    const fetchSpy = vi.fn<typeof fetch>(() =>
      Promise.resolve(Response.json({ id: 'cs_1', url: 'https://checkout.example.test/cs_1' })),
    );
    vi.stubGlobal('fetch', fetchSpy);

    await world.startPlayer(world.guardian, entryId);

    const [address, init] = fetchSpy.mock.calls[0];
    const sent = new URLSearchParams(init?.body as string);
    const { _id: paymentId } = await world.onlyPayment();
    const page = `${SITE_URL}/app/teams/${world.teamId}`;
    expect(sent.get('line_items[0][price_data][product_data][name]')).toBe(
      `${world.parentName} player price: Sand Sharks`,
    );
    expect(sent.get('customer_email')).toBe('guardian@example.test');
    expect(sent.get('success_url')).toBe(`${page}?playerPayment=${paymentId}`);
    expect(sent.get('cancel_url')).toBe(`${page}?playerPayment=cancelled&entry=${entryId}`);
    const request = `${JSON.stringify(address)} ${sent.toString()} ${JSON.stringify([
      ...new Headers(init?.headers),
    ])}`;
    expect(request).not.toMatch(/Leopold|Quillfeather/i);
  });

  test('opens the same Checkout on a second press, and once for two at the same time', async () => {
    const { world, pay } = await playerWorld(parent);

    const [first, second] = await Promise.all([pay(), pay()]);

    expect(second).toEqual(first);
    expect(await pay()).toEqual(first);
    const payment = await world.onlyPayment();
    expect(new Set((await world.calls()).map((call) => call.idempotencyKey))).toEqual(
      new Set([`checkout:${payment._id}`]),
    );
    expect(await world.places()).toEqual(['entry reserved']);
  });

  test('replaces a payment with no session that is too close to its expiry for Stripe', async () => {
    const { world, entryId, pay } = await playerWorld(parent);
    await pay();
    const first = await world.onlyPayment();
    await world.patchPayment(first._id, { checkoutSessionId: undefined, checkoutUrl: undefined });

    vi.setSystemTime(first.createdAt + 4 * MINUTE + 1);
    await pay();

    const [replaced, second] = await world.payments();
    expect(replaced.status).toBe('expired');
    expect(second).toMatchObject({ status: 'pending', count: 1 });
    expect(await assessmentOf(world, entryId)).toEqual([
      { status: 'reserved', paymentId: second._id },
    ]);
    expect((await world.calls()).at(-1)?.idempotencyKey).toBe(`checkout:${second._id}`);
  });

  describe('refuses, and reserves and calls nothing', () => {
    async function expectRefused(
      world: PaymentWorld,
      call: () => Promise<unknown>,
      expected: string,
    ) {
      const before = { payments: await world.payments(), places: await world.places() };
      const calls = await world.calls();
      expect(await refusal(call())).toBe(expected);
      expect({ payments: await world.payments(), places: await world.places() }).toEqual(before);
      expect(await world.calls()).toEqual(calls);
    }

    test('a Checkout past its expiry until it has closed', async () => {
      const { world, pay } = await playerWorld(parent);
      await pay();
      vi.setSystemTime((await world.onlyPayment()).checkoutExpiresAt);
      await expectRefused(world, pay, code('checkout_expiring'));
    });

    test('a bank payment in progress', async () => {
      const { world, pay } = await playerWorld(parent);
      await pay();
      await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed', UNSETTLED));
      await expectRefused(world, pay, code('payment_processing'));
      expect(await ownState(world)).toEqual(['processing']);
    });

    test('an entry whose player price is paid', async () => {
      const { world, pay } = await playerWorld(parent);
      await pay();
      await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
      await expectRefused(world, pay, code('already_paid'));
    });

    test('an entry a pending team payment has reserved', async () => {
      const { world, pay } = await playerWorld(parent, SPLIT);
      await world.start();
      await expectRefused(world, pay, code('payment_in_progress'));
      expect(await ownState(world)).toEqual(['team_payment_in_progress']);
    });

    test('a removed entry', async () => {
      const { world, entryId, pay } = await playerWorld(parent);
      await world.t.run(async (ctx) =>
        removeRosterEntry(ctx, (await ctx.db.get('rosterEntries', entryId))!, world.captain.userId),
      );
      await expectRefused(world, pay, code('not_rostered'));
    });

    test('no player price', async () => {
      const { world, pay } = await playerWorld(parent, {});
      await expectRefused(world, pay, code('not_priced'));
      expect(await world.playerPayments(world.player)).toBeNull();
    });

    test('a deployment with no SITE_URL', async () => {
      const { world, pay } = await playerWorld(parent);
      vi.stubEnv('SITE_URL', undefined);
      await expectRefused(world, pay, code('site_url_unset'));
    });

    test.each(['creating', 'onboarding', 'restricted'] as const)(
      'an organization whose account is %s',
      async (status) => {
        const { world, pay } = await playerWorld(parent);
        await world.setAccountStatus(status);
        await expectRefused(world, pay, code('payments_unavailable'));
        expect(await world.playerPayments(world.player)).toMatchObject({
          availability: 'unavailable',
        });
      },
    );

    test('an organization with no account', async () => {
      const { world, pay } = await playerWorld(parent);
      await world.t.run(async (ctx) => {
        for (const row of await ctx.db.query('connectedAccounts').collect()) {
          await ctx.db.delete('connectedAccounts', row._id);
        }
      });
      await expectRefused(world, pay, code('payments_unavailable'));
    });

    test.each([
      ['a preview', { PREVIEW_ORIGIN_PATTERN }, 'payments_not_configured', 'not_configured'],
      ['any other deployment', {}, 'payments_unavailable', 'unavailable'],
    ] as const)(
      'with no Stripe key on %s, where a paid entry still reads paid',
      async (_, variables, expected, availability) => {
        const { world, pay } = await playerWorld(parent);
        const captainEntry = await world.entryOf(world.captain);
        await world.startPlayer(world.captain, captainEntry);
        await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
        vi.stubEnv('IS_TEST', undefined);
        for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);
        const fetchSpy = vi.fn<typeof fetch>();
        vi.stubGlobal('fetch', fetchSpy);

        expect(await refusal(pay())).toBe(expected);

        expect(await world.payments()).toHaveLength(1);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(await world.playerPayments(world.player)).toMatchObject({
          own: [{ state: 'due' }],
          availability,
        });
        expect(await world.playerPayments(world.captain)).toMatchObject({
          own: [{ state: 'paid' }],
          availability,
        });
      },
    );

    test('arguments that name both a team and an entry, neither, the wrong one, or an amount', async () => {
      const { world, entryId } = await playerWorld(parent, SPLIT);
      const { teamId } = world;
      const mixed = [
        { kind: 'player', rosterEntryId: entryId, teamId },
        { kind: 'team', teamId, rosterEntryId: entryId },
        { kind: 'player', teamId },
        { kind: 'team', rosterEntryId: entryId },
        { kind: 'player' },
        { kind: 'player', rosterEntryId: entryId, amount: 1 },
      ];
      for (const args of mixed) {
        for (const who of [world.captain, world.player]) {
          await expect(
            world.as(who).action(api.payments.start, args as never),
            JSON.stringify(args),
          ).rejects.toThrow();
        }
      }
      expect(await world.payments()).toEqual([]);
      expect(await world.calls()).toEqual([]);
    });
  });

  describe('with a team price too', () => {
    test('charges only the percentage once the team payment has paid for the entry', async () => {
      const { world, entryId, pay } = await playerWorld(parent, SPLIT);
      const team = await payForTeam(world);
      const before = await assessmentOf(world, entryId);
      expect(before).toEqual([{ status: 'carried', paymentId: team._id }]);

      await pay();

      const payment = await newest(world);
      expect(payment).toMatchObject({ kind: 'player', count: 0, owed: 150, entriesCarried: 0 });
      expect((await world.calls()).at(-1)).toMatchObject({ amount: 3_000, fee: 150 });
      await deliver(world, checkoutEvent(payment, 'completed'));
      expect((await newest(world)).status).toBe('paid');
      expect(await assessmentOf(world, entryId)).toEqual(before);
      expect(await ownState(world)).toEqual(['paid']);
    });

    test('charges only the percentage for an entry that filled a prepaid slot', async () => {
      const world = await paymentWorld({ ...SPLIT, parent });
      await payForTeam(world);
      const entryId = await world.join(world.player);

      await world.startPlayer(world.player, entryId);

      expect(await newest(world)).toMatchObject({ count: 0, owed: 150 });
      expect(await world.places()).toHaveLength(4);
    });

    test('takes a free prepaid slot first when the entry holds none yet', async () => {
      const { world, entryId, pay } = await playerWorld(parent, SPLIT);
      await payForTeam(world);
      await world.t.run(async (ctx) => {
        const rows = await ctx.db.query('feeAssessments').collect();
        const held = rows.find((row) => row.rosterEntryId === entryId)!;
        await ctx.db.patch('feeAssessments', held._id, {
          rosterEntryId: undefined,
          status: 'prepaid_slot',
        });
      });

      await pay();

      expect(await newest(world)).toMatchObject({ kind: 'player', count: 0 });
      expect((await assessmentOf(world, entryId)).map(({ status }) => status)).toEqual([
        'prepaid_slot',
      ]);
    });

    test('waits for a pending team payment whose empty place the entry may take', async () => {
      const world = await paymentWorld({ ...SPLIT, parent });
      await world.start();
      const team = await world.onlyPayment();
      const entryId = await world.join(world.player);

      expect(await refusal(world.startPlayer(world.player, entryId))).toBe(
        code('payment_in_progress'),
      );
      expect(await ownState(world)).toEqual(['team_payment_in_progress']);
      expect(await world.calls()).toHaveLength(1);

      await deliver(world, checkoutEvent(team, 'completed'));
      expect(await assessmentOf(world, entryId)).toEqual([
        { status: 'prepaid_slot', paymentId: team._id },
      ]);
      expect(await ownState(world)).toEqual(['due']);
      await world.startPlayer(world.player, entryId);
      expect(await newest(world)).toMatchObject({ count: 0 });
    });

    test('may pay again once the team payment expires', async () => {
      const { world, pay } = await playerWorld(parent, SPLIT);
      await world.start();
      await deliver(world, checkoutEvent(await world.onlyPayment(), 'expired'));
      await pay();
      expect(await newest(world)).toMatchObject({ kind: 'player', count: 1 });
    });

    test('a replaced payment waits when the team has started paying meanwhile, and stays as it was', async () => {
      const { world, pay } = await playerWorld(parent, SPLIT);
      await pay();
      const first = await world.onlyPayment();
      await world.patchPayment(first._id, { checkoutSessionId: undefined, checkoutUrl: undefined });
      await world.start();
      const places = await world.places();

      vi.setSystemTime(first.createdAt + 5 * MINUTE);

      expect(await refusal(pay())).toBe(code('payment_in_progress'));
      expect((await world.payments())[0].status).toBe('pending');
      expect(await world.places()).toEqual(places);
    });

    test('a team payment and a player payment at the same time pay for the entry once', async () => {
      for (const teamFirst of [true, false]) {
        const { world, entryId, pay } = await playerWorld(parent, SPLIT);
        const outcomes = Promise.allSettled(
          teamFirst ? [world.start(), pay()] : [pay(), world.start()],
        );
        await outcomes;

        for (const payment of await world.payments()) {
          await deliver(world, checkoutEvent(payment, 'completed'));
        }
        const paid = await world.payments();
        expect(await assessmentOf(world, entryId)).toHaveLength(1);
        expect(paid.reduce((sum, { count }) => sum + count, 0)).toBe(4);
        expect(await world.places()).toHaveLength(4);
      }
    });
  });
});

describe('a 2v2 tournament', () => {
  test('charges a partner who joins the player price once, with the floor in its fee', async () => {
    const world = await paymentWorld({
      parent: 'tournament',
      teamPriceCents: null,
      playerPriceCents: 4_000,
    });
    const entryId = await world.join(world.player);
    await world.startPlayer(world.player, entryId);

    const payment = await world.onlyPayment();
    expect(payment).toMatchObject({ count: 1, tournamentId: world.gulf });
    expect(payment).not.toHaveProperty('seasonId');
    expect(await world.calls()).toMatchObject([{ amount: 4_000, fee: 200 }]);
    await deliver(world, checkoutEvent(payment, 'completed'));
    expect(await ownState(world)).toEqual(['paid']);
    expect(await world.billed()).toEqual({ fees: [], groups: [] });
  });

  test('takes the percentage alone from a captain whose place the team price has paid for', async () => {
    const world = await paymentWorld({
      parent: 'tournament',
      teamPriceCents: 8_000,
      playerPriceCents: 2_000,
    });
    await payForTeam(world);

    await world.startPlayer(world.captain, await world.entryOf(world.captain));

    expect(await newest(world)).toMatchObject({ count: 0 });
    expect((await world.calls()).at(-1)).toMatchObject({ amount: 2_000, fee: 100 });
  });
});

describe.each(PARENTS)('access to a player payment of a %s', (parent) => {
  test('only the entry’s own adult, or the minor’s guardian, may pay', async () => {
    const { world, entryId } = await playerWorld(parent);
    const minorEntry = await world.join(world.guardian, 'Leo Ray');
    await world.addTeam(world.rival, 'Net Results');
    const others = [
      world.captain,
      world.rival,
      world.organizer,
      world.admin,
      world.foreignAdmin,
      world.stranger,
    ];
    for (const who of [...others, world.guardian]) {
      expect(await refusal(world.startPlayer(who, entryId)), who.name).toBe(FORBIDDEN_CODE);
    }
    for (const who of [...others, world.player]) {
      expect(await refusal(world.startPlayer(who, minorEntry)), who.name).toBe(FORBIDDEN_CODE);
    }
    await expect(
      world.t.action(api.payments.start, { kind: 'player', rosterEntryId: entryId }),
    ).rejects.toThrow('Sign in required');
    expect(await world.payments()).toEqual([]);

    await world.startPlayer(world.guardian, minorEntry);
    expect(await world.onlyPayment()).toMatchObject({
      rosterEntryId: minorEntry,
      payerUserId: world.guardian.userId,
    });
  });

  test('an entry that is gone reads as forbidden', async () => {
    const { world, entryId, pay } = await playerWorld(parent);
    await world.t.run((ctx) => ctx.db.delete('rosterEntries', entryId));
    expect(await refusal(pay())).toBe(FORBIDDEN_CODE);
  });
});

describe.each(PARENTS)('payments.playerPayments of a %s team', (parent) => {
  test('gives a teammate and a guardian only their own entries, with no other row', async () => {
    const { world, entryId } = await playerWorld(parent);
    const minorEntry = await world.join(world.guardian, 'Leo Ray');

    expect(await world.playerPayments(world.player)).toEqual({
      own: [
        {
          rosterEntryId: entryId,
          active: false,
          state: 'due',
          paymentId: null,
          priceCents: 6_000,
          amountCents: 6_000,
        },
      ],
      availability: 'available',
      newEntry: {
        priceCents: 6_000,
        amountCents: 6_000,
        freePrepaidSlots: 0,
        teamPaymentInProgress: false,
      },
    });
    const guardian = await world.playerPayments(world.guardian);
    expect(guardian).not.toHaveProperty('rows');
    expect(guardian!.own).toMatchObject([{ rosterEntryId: minorEntry, minorName: 'Leo Ray' }]);
  });

  test('gives the captain, its organizer, and an admin every row, with a state and nothing else', async () => {
    const { world, entryId, pay } = await playerWorld(parent);
    const minorEntry = await world.join(world.guardian, 'Leo Ray');
    const captainEntry = await world.entryOf(world.captain);
    await pay();
    await deliver(world, checkoutEvent(await newest(world), 'completed'));
    await world.startPlayer(world.guardian, minorEntry);
    await deliver(world, checkoutEvent(await newest(world), 'completed', UNSETTLED));

    for (const who of [world.captain, world.organizer, world.admin]) {
      const answer = await world.playerPayments(who);
      expect(answer!.rows).toEqual([
        { rosterEntryId: captainEntry, state: 'due' },
        { rosterEntryId: entryId, state: 'paid' },
        { rosterEntryId: minorEntry, state: 'processing' },
      ]);
      expect(answer!.own.map(({ rosterEntryId }) => rosterEntryId)).toEqual(
        who === world.captain ? [captainEntry] : [],
      );
      expect(answer!.newEntry === null).toBe(who !== world.captain);
      expect(JSON.stringify(answer)).not.toContain('Leo');
    }
  });

  describe('with a refund and a dispute', () => {
    const WORDS = 'Partly refunded ($20.00) · Disputed';
    const ANY_WORD = /refund|dispute/i;

    async function adjustedWorld(whose: 'player' | 'minor') {
      const { world, entryId, pay } = await playerWorld(parent);
      const minorEntry = await world.join(world.guardian, 'Leo Ray');
      await pay();
      await deliver(world, checkoutEvent(await newest(world), 'completed'));
      await world.startPlayer(world.guardian, minorEntry);
      const session = { payment_intent: 'pi_minor' };
      await deliver(world, checkoutEvent(await newest(world), 'completed', { session }));
      const [player, minor] = await world.payments();
      const payment = whose === 'player' ? player : minor;
      await deliver(world, refundEvent(payment, { amount_refunded: 2_000 }));
      await deliver(world, disputeEvent(payment, 'created'));
      return { world, entryId, minorEntry };
    }

    test('gives the words to the payer, its organizer, and an admin', async () => {
      const { world, entryId } = await adjustedWorld('player');

      expect((await world.playerPayments(world.player))!.own).toMatchObject([
        { rosterEntryId: entryId, state: 'paid', adjustments: [WORDS] },
      ]);
      for (const who of [world.organizer, world.admin]) {
        const { rows } = (await world.playerPayments(who))!;
        expect(rows!.filter((row) => 'adjustments' in row)).toEqual([
          { rosterEntryId: entryId, state: 'paid', adjustments: [WORDS] },
        ]);
      }
    });

    test('gives a guardian the words of their minor’s payment', async () => {
      const { world, minorEntry } = await adjustedWorld('minor');
      expect((await world.playerPayments(world.guardian))!.own).toMatchObject([
        { rosterEntryId: minorEntry, minorName: 'Leo Ray', adjustments: [WORDS] },
      ]);
      expect(JSON.stringify(await world.playerPayments(world.player))).not.toMatch(ANY_WORD);
    });

    test('gives the captain, a teammate, and an opponent none of it, from any read', async () => {
      const { world, entryId } = await adjustedWorld('player');
      await world.addTeam(world.rival, 'Net Results');

      const captain = await world.playerPayments(world.captain);
      expect(captain!.rows).toContainEqual({ rosterEntryId: entryId, state: 'paid' });
      const reads = [captain, await world.playerPayments(world.guardian)];
      for (const who of [world.captain, world.guardian, world.rival]) {
        const team = { teamId: world.teamId };
        reads.push(
          (await world.as(who).query(api.teams.getForMember, team)) as never,
          (await world.as(who).query(api.teams.listForSeasonMember, team)) as never,
        );
      }
      expect(JSON.stringify(reads)).not.toMatch(ANY_WORD);
      expect(await refusal(world.playerPayments(world.rival))).toBe(FORBIDDEN_CODE);
    });

    test('gives a captain who also organizes it the words', async () => {
      const { world, entryId } = await adjustedWorld('player');
      await world.t.run((ctx) =>
        ctx.db.patch('teams', world.teamId, { captainUserId: world.organizer.userId }),
      );
      expect((await world.playerPayments(world.organizer))!.rows).toContainEqual({
        rosterEntryId: entryId,
        state: 'paid',
        adjustments: [WORDS],
      });
    });
  });

  describe('of someone rostered again after a removal', () => {
    async function rosteredAgain(
      who: 'player' | 'minor' | 'renamed minor' | 'minor an organizer renamed',
      newName = who === 'renamed minor' ? 'Leo Stone' : 'leo  ray',
    ) {
      const world = await paymentWorld({ ...PLAYER_PRICED, parent });
      const person = who === 'player' ? world.player : world.guardian;
      const first = await world.join(person, who === 'player' ? undefined : 'Leo Ray');
      await world.startPlayer(person, first);
      await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
      if (who === 'minor an organizer renamed') {
        await world.as(world.organizer).mutation(api.rosterEntries.renameMinor, {
          rosterEntryId: first,
          minorName: 'Leonard Stone',
        });
      }
      await world.t.run(async (ctx) =>
        removeRosterEntry(ctx, (await ctx.db.get('rosterEntries', first))!, world.captain.userId),
      );
      if (who === 'renamed minor') {
        const guardian = world.as(person);
        const minorId = await savedMinorId(guardian, 'Leo Ray');
        await guardian.mutation(api.minors.rename, { minorId, name: newName });
      }
      const again = await world.join(person, who === 'player' ? undefined : newName);
      await deliver(world, refundEvent(await world.onlyPayment(), {}));
      return { world, person, again };
    }

    test.each(['player', 'minor', 'renamed minor', 'minor an organizer renamed'] as const)(
      'the refund of the payment before it shows beside the price that is due (%s)',
      async (who) => {
        const { world, person, again } = await rosteredAgain(who);
        const words = { state: 'due', adjustments: ['Earlier payment: Refunded'] };
        expect((await world.playerPayments(person))!.own).toMatchObject([
          { rosterEntryId: again, ...words },
        ]);
        expect((await world.playerPayments(world.admin))!.rows).toContainEqual({
          rosterEntryId: again,
          ...words,
        });
      },
    );

    test('another minor of the same guardian does not get it', async () => {
      const { world, person } = await rosteredAgain('minor', 'Mia Ray');
      expect((await world.playerPayments(person))!.own[0]).not.toHaveProperty('adjustments');
    });

    test('a payment whose player deleted their account is recorded and shown to nobody', async () => {
      const { world, entryId, pay } = await playerWorld(parent);
      await pay();
      await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
      await world.t.run((ctx) => deleteUserRecord(ctx, world.player.authUserId));
      expect(await world.t.run((ctx) => ctx.db.get('rosterEntries', entryId))).toBeNull();

      const event = refundEvent(await world.onlyPayment(), {});
      expect((await deliver(world, event)).text).toBe('applied');

      expect((await world.onlyPayment()).refundedAmount).toBe(6_000);
      const { rows } = (await world.playerPayments(world.admin))!;
      expect(rows!.filter((row) => 'adjustments' in row)).toEqual([]);
    });
  });

  test('refuses everyone else', async () => {
    const { world, entryId } = await playerWorld(parent);
    await world.addTeam(world.rival, 'Net Results');
    for (const who of [world.rival, world.otherOrganizer, world.foreignAdmin, world.stranger]) {
      expect(await refusal(world.playerPayments(who)), who.name).toBe(FORBIDDEN_CODE);
    }
    await expect(
      world.t.query(api.payments.playerPayments, { teamId: world.teamId }),
    ).rejects.toThrow('Sign in required');
    await world.t.run(async (ctx) =>
      removeRosterEntry(ctx, (await ctx.db.get('rosterEntries', entryId))!, world.captain.userId),
    );
    expect(await refusal(world.playerPayments(world.player))).toBe(FORBIDDEN_CODE);
  });

  test('keeps a guardian’s own payment and their minor’s apart', async () => {
    const world = await paymentWorld({ ...PLAYER_PRICED, parent });
    const own = await world.join(world.guardian);
    await world.join(world.guardian, 'Leo Ray');

    await world.startPlayer(world.guardian, own);
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));

    expect(
      (await world.playerPayments(world.guardian))!.own.map(({ minorName, state }) => [
        minorName,
        state,
      ]),
    ).toEqual([
      [undefined, 'paid'],
      ['Leo Ray', 'due'],
    ]);
  });

  test('is on the team page of those who may read it, and never on an opponent’s', async () => {
    const { world } = await playerWorld(parent);
    await world.addTeam(world.rival, 'Net Results');
    const page = (who: typeof world.player) =>
      world.as(who).query(api.teams.getForMember, { teamId: world.teamId });

    for (const who of [world.captain, world.player, world.organizer, world.admin]) {
      expect((await page(who))?.hasPlayerPrice, who.name).toBe(true);
    }
    const opponent = await page(world.rival);
    expect(opponent).not.toHaveProperty('hasPlayerPrice');
    expect(Object.keys(opponent!.roster[0]).sort()).toEqual([
      'isCaptain',
      'isViewer',
      'minor',
      'name',
      'rosterEntryId',
      'viewerCanRemove',
      'viewerCanRename',
    ]);
    await world.patchParent({ playerPriceCents: undefined });
    expect(await page(world.player)).not.toHaveProperty('hasPlayerPrice');
  });
});

describe.each(PARENTS)('events about a player payment of a %s', (parent) => {
  async function pendingPayment() {
    const { world, entryId, pay } = await playerWorld(parent);
    await pay();
    return { world, entryId, payment: await world.onlyPayment() };
  }

  test('a paid Checkout carries the entry, once', async () => {
    const { world, entryId, payment } = await pendingPayment();
    const event = checkoutEvent(payment, 'completed');

    expect((await deliver(world, event)).text).toBe('applied');
    const paid = await world.onlyPayment();
    expect(paid).toMatchObject({ status: 'paid', paymentIntentId: 'pi_1' });
    expect(await assessmentOf(world, entryId)).toEqual([
      { status: 'carried', paymentId: payment._id },
    ]);
    expect(await ownState(world)).toEqual(['paid']);

    expect((await deliver(world, event)).text).toBe('duplicate');
    await deliver(world, checkoutEvent(payment, 'expired'));
    expect(await world.onlyPayment()).toEqual(paid);
    expect(await world.places()).toEqual(['entry carried']);
  });

  test.each([
    ['async_payment_failed', 'failed', 'failed'],
    ['expired', 'expired', 'due'],
  ] as const)(
    '%s frees the entry, which stays rostered and reads %s',
    async (type, status, state) => {
      const { world, entryId, payment } = await pendingPayment();

      await deliver(world, checkoutEvent(payment, type));

      expect((await world.onlyPayment()).status).toBe(status);
      expect(await assessmentOf(world, entryId)).toEqual([]);
      expect(await ownState(world)).toEqual([state]);
      expect(
        await world.t.run(async (ctx) => (await ctx.db.get('rosterEntries', entryId))?.status),
      ).toBe('rostered');
      await world.startPlayer(world.player, entryId);
      expect(await newest(world)).toMatchObject({ status: 'pending', count: 1 });
    },
  );

  test.each([
    ['a wrong signature', {}, { secret: 'wrong' }],
    ['an unknown account', { account: 'acct_of_nobody' }, {}],
    ["another organization's account", { account: OTHER_ACCOUNT }, {}],
    ['another session', { session: { id: 'cs_made_by_org' } }, {}],
    ['another amount', { session: { amount_total: 100 } }, {}],
  ])('%s changes nothing', async (_, options, delivery) => {
    const { world, payment } = await pendingPayment();
    await deliver(world, checkoutEvent(payment, 'completed', options), delivery);
    expect(await world.onlyPayment()).toEqual(payment);
    expect(await world.places()).toEqual(['entry reserved']);
  });

  test.each(['removed from the roster', 'whose account is deleted'] as const)(
    'keeps the payment and the fee record of a player %s while it is pending',
    async (how) => {
      const { world, entryId, payment } = await pendingPayment();
      await world.t.run(async (ctx) => {
        if (how === 'whose account is deleted') {
          return deleteUserRecord(ctx, world.player.authUserId);
        }
        const entry = (await ctx.db.get('rosterEntries', entryId))!;
        await removeRosterEntry(ctx, entry, world.captain.userId);
      });

      await deliver(world, checkoutEvent(payment, 'completed'));

      expect((await world.onlyPayment()).status).toBe('paid');
      expect(await assessmentOf(world, entryId)).toEqual([
        { status: 'carried', paymentId: payment._id },
      ]);
    },
  );

  test.each([
    ['expired', { status: 'expired', paymentStatus: 'unpaid' }, 'expired', []],
    ['paid', { status: 'complete', paymentStatus: 'paid' }, 'paid', ['entry carried']],
  ] as const)(
    'the Checkout check settles a payment Stripe says is %s when no event came',
    async (_, session, status, places) => {
      const { world, payment } = await pendingPayment();
      await world.t.mutation(internal.testing.setFakeCheckoutSession, {
        sessionId: payment.checkoutSessionId!,
        ...session,
      });
      vi.setSystemTime(payment.checkoutExpiresAt + 15 * MINUTE);

      await world.t.action(internal.payments.checkCheckout, { paymentId: payment._id });

      expect((await world.onlyPayment()).status).toBe(status);
      expect(await world.places()).toEqual(places);
    },
  );
});

describe.each(PARENTS)('the confirmation of a %s team', (parent) => {
  const teamOf = (world: PaymentWorld) =>
    world.t.run(async (ctx) => (await ctx.db.get('teams', world.teamId))!);

  async function payEach(world: PaymentWorld, people: readonly PaymentWorld['player'][]) {
    for (const who of people) {
      await world.startPlayer(who, await world.entryOf(who));
      await deliver(world, checkoutEvent(await newest(world), 'completed'));
    }
  }

  test.each([
    ['a player price only', PLAYER_PRICED],
    ['a team price and a player price', SPLIT],
  ])('follows the last player’s payment with %s', async (_, prices) => {
    const world = await paymentWorld({ ...prices, parent });
    const joined = [world.player, world.rival, world.traveller];
    for (const who of joined) await world.join(who);
    if (prices.teamPriceCents !== null) await payForTeam(world);
    expect(await teamOf(world)).toMatchObject({ unpaidEntryCount: 4 });

    await payEach(world, joined);
    expect(await teamOf(world)).toMatchObject({ unpaidEntryCount: 1 });
    expect((await teamOf(world)).confirmedAt).toBeUndefined();

    await payEach(world, [world.captain]);
    expect(await teamOf(world)).toMatchObject({
      unpaidEntryCount: 0,
      confirmedAt: expect.any(Number) as number,
    });
  });
});

function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
}

describe.each(PARENTS)('any order of team and player payments in a %s', (parent) => {
  const SEEDS = Array.from({ length: 16 }, (_, seed) => seed + 1);

  test.each(SEEDS)('pays for each place once (sequence %i)', async (seed) => {
    const pick = randomFrom(seed);
    const world = await paymentWorld({ ...SPLIT, parent });
    const waiting = [world.player, world.rival, world.rivalPlayer, world.stranger, world.traveller];
    const joined = [world.captain];
    const anyPayment = async () => {
      const started = (await world.payments()).filter((row) => row.checkoutSessionId);
      return started.length === 0 ? null : started[pick(started.length)];
    };
    const send = (type: Parameters<typeof checkoutEvent>[1]) => async () => {
      const payment = await anyPayment();
      if (payment) await deliver(world, checkoutEvent(payment, type));
    };
    const steps = [
      async () => {
        const next = waiting.pop();
        if (!next) return;
        await world.join(next);
        joined.push(next);
      },
      async () => {
        const who = joined[pick(joined.length)];
        await world.startPlayer(who, await world.entryOf(who)).catch(() => undefined);
      },
      async () => {
        await world.start().catch(() => undefined);
      },
      async () => {
        const payment = await anyPayment();
        if (payment?.status === 'pending' && payment.checkoutCompletedAt === undefined) {
          await world.patchPayment(payment._id, {
            checkoutSessionId: undefined,
            checkoutUrl: undefined,
          });
        }
      },
      send('completed'),
      send('async_payment_failed'),
      send('expired'),
    ];

    for (let step = 0; step < 40; step++) {
      vi.advanceTimersByTime(90_000);
      await steps[pick(steps.length)]();
      const { payments, places } = await world.t.run(async (ctx) => ({
        payments: await ctx.db.query('payments').collect(),
        places: await ctx.db.query('feeAssessments').collect(),
      }));
      const named = places.flatMap(({ rosterEntryId }) => rosterEntryId ?? []);
      expect(new Set(named).size).toBe(named.length);
      const held = (payment: Doc<'payments'>) =>
        places.filter(({ paymentId }) => paymentId === payment._id);
      for (const payment of payments) {
        const expected = payment.status === 'pending' || payment.status === 'paid';
        expect(held(payment)).toHaveLength(expected ? payment.count : 0);
        for (const { status } of held(payment)) {
          expect(status === 'reserved').toBe(payment.status === 'pending');
        }
        if (payment.kind !== 'team' && payment.count === 0 && payment.status === 'paid') {
          expect(named).toContain(payment.rosterEntryId);
        }
      }
      const paidEntries = payments
        .filter(({ kind, status }) => kind !== 'team' && status === 'paid')
        .map(({ rosterEntryId }) => rosterEntryId);
      expect(new Set(paidEntries).size).toBe(paidEntries.length);
    }
  });
});
