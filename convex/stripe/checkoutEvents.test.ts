/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Doc } from '../_generated/dataModel';
import { addRosterEntry, removeRosterEntry } from '../lib/rosterWrites';
import { deleteUserRecord } from '../lib/users';
import {
  checkoutEvent,
  deliver,
  NOW,
  OTHER_ACCOUNT,
  paymentWorld,
  stubPaymentEnv,
  waitingChecks,
  type PaymentRecords,
  type PaymentWorldOptions,
} from '../paymentWorld.setup';
import { CHECKOUT_SUBJECTS, checkoutWorld } from '../registrationWorld.setup';

async function worldWithCheckout(options?: PaymentWorldOptions) {
  const world = await paymentWorld({ minimumRosterSize: 4, ...options });
  await world.start();
  return { world, payment: await world.onlyPayment() };
}

async function expectUnchanged(
  world: PaymentRecords,
  payment: Doc<'payments'>,
  reserved: string[],
) {
  expect(await world.onlyPayment()).toEqual(payment);
  expect(await world.places()).toEqual(reserved);
}

/** Better Auth also warns, once a test file, when the first request arrives. */
const eventWarnings = () =>
  vi
    .mocked(console.warn)
    .mock.calls.map(([line]) => String(line))
    .filter((line) => line.startsWith('Stripe event'));

const unpaid = { session: { payment_status: 'unpaid' } };
const applied = { status: 200, text: 'applied' };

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

describe.each(CHECKOUT_SUBJECTS)('Checkout Session events of a %s payment', (subject) => {
  test('a paid Checkout marks the payment paid and carries its places, once', async () => {
    const { world, payment, carried } = await checkoutWorld(subject);
    const event = checkoutEvent(payment, 'completed');

    expect(await deliver(world, event)).toEqual(applied);

    const paid = await world.onlyPayment();
    expect(paid).toMatchObject({ status: 'paid', paymentIntentId: 'pi_1' });
    expect(paid.paidAt).toBeGreaterThanOrEqual(NOW);
    expect(paid.checkoutCustomerEmail).toBeUndefined();
    expect(await world.places()).toEqual(carried);
    expect(await deliver(world, event)).toEqual({ status: 200, text: 'duplicate' });
    expect(await world.onlyPayment()).toEqual(paid);
    expect(await world.places()).toEqual(carried);
    expect(eventWarnings()).toEqual([]);
  });

  test('a bad signature answers 400 and changes nothing', async () => {
    const { world, payment, reserved } = await checkoutWorld(subject);

    const answer = await deliver(world, checkoutEvent(payment, 'completed'), { secret: 'wrong' });

    expect(answer.status).toBe(400);
    await expectUnchanged(world, payment, reserved);
  });

  test('a bank payment stays pending until it settles', async () => {
    const { world, payment, carried, reserved } = await checkoutWorld(subject);

    expect(await deliver(world, checkoutEvent(payment, 'completed', unpaid))).toEqual(applied);
    const processing = await world.onlyPayment();
    expect(processing.status).toBe('pending');
    expect(processing.checkoutCompletedAt).toBeGreaterThanOrEqual(NOW);
    expect(await world.places()).toEqual(reserved);

    expect(await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'))).toEqual(
      applied,
    );
    expect(await world.onlyPayment()).toMatchObject({ status: 'paid', paymentIntentId: 'pi_1' });
    expect(await world.places()).toEqual(carried);
  });

  test('a bank payment that settles before its Checkout is reported complete stays paid', async () => {
    const { world, payment } = await checkoutWorld(subject);

    await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));
    const paid = await world.onlyPayment();
    await deliver(world, checkoutEvent(payment, 'completed', unpaid));

    expect(await world.onlyPayment()).toEqual(paid);
  });

  test.each([
    ['async_payment_failed', 'failed'],
    ['expired', 'expired'],
  ] as const)('%s closes the payment as %s and frees its places', async (type, status) => {
    const { world, payment } = await checkoutWorld(subject);

    expect(await deliver(world, checkoutEvent(payment, type))).toEqual(applied);

    const closed = await world.onlyPayment();
    expect(closed.status).toBe(status);
    expect(closed.checkoutCustomerEmail).toBeUndefined();
    expect(await world.places()).toEqual([]);
  });

  test('nothing changes a paid payment', async () => {
    const { world, payment, carried } = await checkoutWorld(subject);
    await deliver(world, checkoutEvent(payment, 'completed'));
    const paid = await world.onlyPayment();

    for (const type of ['expired', 'async_payment_failed', 'completed'] as const) {
      expect(await deliver(world, checkoutEvent(payment, type))).toEqual(applied);
    }

    expect(await world.onlyPayment()).toEqual(paid);
    expect(await world.places()).toEqual(carried);
  });

  test.each(['expired', 'async_payment_failed'] as const)(
    'a paid event after %s changes nothing and asks for a review',
    async (type) => {
      const { world, payment } = await checkoutWorld(subject);
      await deliver(world, checkoutEvent(payment, type));
      const closed = await world.onlyPayment();

      const answer = await deliver(world, checkoutEvent(payment, 'completed', { id: 'evt_late' }));

      expect(answer).toEqual({ status: 200, text: 'owner_review' });
      expect(await world.onlyPayment()).toEqual(closed);
      expect(await world.places()).toEqual([]);
      expect(eventWarnings()).toEqual([
        'Stripe event evt_late (checkout.session.completed): owner_review',
      ]);
    },
  );

  test('an expiry does not free the places of a bank payment in progress', async () => {
    const { world, payment, reserved } = await checkoutWorld(subject);
    await deliver(world, checkoutEvent(payment, 'completed', unpaid));

    await deliver(world, checkoutEvent(payment, 'expired'));

    expect((await world.onlyPayment()).status).toBe('pending');
    expect(await world.places()).toEqual(reserved);
  });

  test.each([
    ["another organization's account", { account: OTHER_ACCOUNT }],
    [
      'a session of the organization with a copied payment id',
      { session: { id: 'cs_made_by_org' } },
    ],
    ['another amount', { session: { amount_total: 100 } }],
    ['no amount', { session: { amount_total: null } }],
    ['another currency', { session: { currency: 'eur' } }],
  ])('rejects %s and changes nothing', async (_, options) => {
    const { world, payment, reserved } = await checkoutWorld(subject);

    const event = checkoutEvent(payment, 'completed', { id: 'evt_mismatch', ...options });

    expect(await deliver(world, event)).toEqual({ status: 200, text: 'rejected_mismatch' });
    await expectUnchanged(world, payment, reserved);
    expect(eventWarnings()).toEqual([
      'Stripe event evt_mismatch (checkout.session.completed): rejected_mismatch',
    ]);
  });

  test('rejects an event for a payment whose session is not stored yet', async () => {
    const { world, payment } = await checkoutWorld(subject);
    const event = checkoutEvent(payment, 'completed');
    await world.patchPayment(payment._id, { checkoutSessionId: undefined });

    expect((await deliver(world, event)).text).toBe('rejected_mismatch');
    expect((await world.onlyPayment()).status).toBe('pending');
  });

  test('ignores a session that names no payment', async () => {
    const { world, payment, reserved } = await checkoutWorld(subject);

    for (const metadata of [
      null,
      {},
      { paymentId: '' },
      { paymentId: 'abc' },
      { paymentId: world.a },
    ]) {
      const event = checkoutEvent(payment, 'completed', { session: { metadata } });
      expect(await deliver(world, event)).toEqual({ status: 200, text: 'ignored_unknown_payment' });
    }

    await expectUnchanged(world, payment, reserved);
  });

  test('ignores an account no organization has', async () => {
    const { world, payment, reserved } = await checkoutWorld(subject);

    const event = checkoutEvent(payment, 'completed', { account: 'acct_of_nobody' });

    expect(await deliver(world, event)).toEqual({ status: 200, text: 'ignored_unknown_account' });
    await expectUnchanged(world, payment, reserved);
  });

  test('applies two events at the same time once', async () => {
    const { world, payment, carried } = await checkoutWorld(subject);

    await Promise.all([
      deliver(world, checkoutEvent(payment, 'completed')),
      deliver(world, checkoutEvent(payment, 'expired')),
    ]);

    const { status } = await world.onlyPayment();
    expect(await world.places()).toEqual(status === 'paid' ? carried : []);
  });
});

describe('a season team whose roster changes while its payment is pending', () => {
  test.each(['removed from the roster', 'whose account is deleted'] as const)(
    'keeps the fee record of a player %s while the payment is pending, and passes their place on',
    async (how) => {
      const { world, payment } = await worldWithCheckout({ rostered: 2 });
      await world.t.run(async (ctx) => {
        if (how === 'whose account is deleted') return deleteUserRecord(ctx, 'auth-player-1');
        const entries = await ctx.db.query('rosterEntries').collect();
        await removeRosterEntry(ctx, entries.at(-1)!, world.captain.userId);
      });

      await deliver(world, checkoutEvent(payment, 'completed'));

      expect((await world.onlyPayment()).status).toBe('paid');
      expect(await world.places()).toEqual([
        'entry carried',
        'entry carried',
        'slot prepaid_slot',
        'slot prepaid_slot',
        'slot prepaid_slot',
      ]);
      const places = await world.t.run((ctx) => ctx.db.query('feeAssessments').collect());
      const released = places.filter(({ releasedAt }) => releasedAt !== undefined);
      expect(released).toHaveLength(1);
      expect(
        places.flatMap(({ releasedFromAssessmentId }) => releasedFromAssessmentId ?? []),
      ).toEqual([released[0]._id]);
    },
  );

  test('gives a player who joined while the payment was pending one of its empty places', async () => {
    const { world, payment } = await worldWithCheckout();
    await world.t.run(async (ctx) => {
      await addRosterEntry(ctx, (await ctx.db.get('teams', world.teamId))!, {
        userId: world.player.userId,
        source: 'invite',
        addedByUserId: world.player.userId,
      });
    });

    await deliver(world, checkoutEvent(payment, 'completed'));

    expect(await world.places()).toEqual([
      'entry carried',
      'entry prepaid_slot',
      'slot prepaid_slot',
      'slot prepaid_slot',
    ]);
    expect(await waitingChecks(world)).toHaveLength(1);
  });
});

test('a partner who joins a tournament team that has paid is charged and billed nothing', async () => {
  const { world, payment } = await worldWithCheckout({
    parent: 'tournament',
    minimumRosterSize: 2,
  });
  await deliver(world, checkoutEvent(payment, 'completed'));
  const paid = await world.onlyPayment();

  await world.join(world.player);

  expect(await world.payments()).toEqual([paid]);
  expect(await world.places()).toEqual(['entry carried', 'entry prepaid_slot']);
  expect(await world.billed()).toEqual({ fees: [], groups: [] });
  expect(await world.playerPayments(world.player)).toBeNull();
});
