/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import type { Doc } from '../_generated/dataModel';
import {
  checkoutEvent,
  connectAgain,
  DAY,
  deliver,
  disconnect,
  disputeEvent,
  homePayment,
  MINUTE,
  NOW,
  paymentWorld,
  refundEvent,
  refusal,
  runDue,
  stubPaymentEnv,
  waitingChecks,
  type PaymentRecords,
} from '../paymentWorld.setup';
import { CHECKOUT_SUBJECTS, checkoutWorld } from '../registrationWorld.setup';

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

type CheckoutWorld = Awaited<ReturnType<typeof checkoutWorld>>['world'];

/** What the payer of the one payment sees of it. */
async function shown(world: CheckoutWorld) {
  if ('homeRows' in world) return world.homePayment();
  const payment = await world.onlyPayment();
  return payment.freeAgentId === undefined ? world.teamPayment() : homePayment(world, world.player);
}

const logged = (): unknown[] => vi.mocked(console.error).mock.calls.flat();

const settle = ({ t }: PaymentRecords, { _id }: Doc<'payments'>, paid: boolean) =>
  t.mutation(internal.payments.settleUnconfirmed, { paymentId: _id, paid });

/** A disconnected account's sessions can't be read. */
const makeUnreadable = (world: PaymentRecords, { _id }: Doc<'payments'>) =>
  world.patchPayment(_id, { checkoutSessionId: 'cs_fake_unknown' });

const feesBilled = async (world: PaymentRecords) =>
  (await world.billed()).fees.map(({ reason, amountCents }) => [reason, amountCents]);

describe.each(CHECKOUT_SUBJECTS)(
  'the open payment of a %s whose account is disconnected',
  (subject) => {
    async function unconfirmed() {
      const opened = await checkoutWorld(subject);
      await disconnect(opened.world);
      await runDue(opened.world);
      return opened;
    }

    test('stays pending, and its payer reads that it can’t be confirmed, before and after a reconnect', async () => {
      const { world, payment, start } = await checkoutWorld(subject);
      expect(await shown(world)).not.toHaveProperty('unconfirmed');

      await disconnect(world);
      expect(await shown(world)).toMatchObject({
        ...{ state: 'pending', availability: 'unavailable', unconfirmed: true },
      });
      expect(await refusal(start())).toEqual({ code: 'payments_unavailable' });

      await connectAgain(world);
      expect(await shown(world)).toMatchObject({
        ...{ state: 'pending', availability: 'available', unconfirmed: true },
      });
      expect(await refusal(start())).toEqual({ code: 'checkout_expiring' });
      vi.setSystemTime(payment.checkoutExpiresAt + DAY);
      expect(await refusal(start())).toEqual({ code: 'checkout_expiring' });
      expect(await world.onlyPayment()).toEqual(payment);
    });

    test('is paid when its event comes after the disconnect, or after a reconnect, and once only', async () => {
      for (const back of [false, true]) {
        const { world, payment, carried } = await unconfirmed();
        if (back) await connectAgain(world);
        const event = checkoutEvent(payment, 'completed');
        expect((await deliver(world, event)).text).toBe('applied');
        expect((await deliver(world, event)).text).toBe('duplicate');
        expect((await deliver(world, checkoutEvent(payment, 'expired'))).text).toBe('applied');
        expect((await world.onlyPayment()).status).toBe('paid');
        expect(await world.places()).toEqual(carried);
        expect(await shown(world)).toMatchObject({ state: 'paid' });
        expect(await shown(world)).not.toHaveProperty('unconfirmed');
      }
    });

    test('shows a refund and a dispute of the old account after another is connected', async () => {
      const { world, payment } = await unconfirmed();
      await deliver(world, checkoutEvent(payment, 'completed'));
      await connectAgain(world);
      const paid = await world.onlyPayment();
      const { text } = await deliver(world, refundEvent(paid, { amount_refunded: 500 }));
      expect(text).toBe('applied');
      expect((await deliver(world, disputeEvent(paid, 'created'))).text).toBe('applied');
      expect(await world.onlyPayment()).toMatchObject({
        ...{ status: 'paid', refundedAmount: 500, disputeStatus: 'open' },
      });
    });

    test('is not asked about again once Stripe refuses to say, and its id is logged once', async () => {
      const { world, payment, reserved } = await unconfirmed();
      await makeUnreadable(world, payment);
      vi.mocked(console.error).mockClear();

      vi.advanceTimersByTime(payment.checkoutExpiresAt + 15 * MINUTE - Date.now());
      await runDue(world);

      expect(logged()).toEqual([
        `Payment ${payment._id} can't be confirmed, because its Stripe account is disconnected: resource_missing`,
      ]);
      expect(await waitingChecks(world)).toEqual([]);
      expect((await world.onlyPayment()).status).toBe('pending');
      expect(await world.places()).toEqual(reserved);
    });

    test('settled as paid by the owner, is what its event would have made it', async () => {
      const byEvent = await checkoutWorld(subject);
      await deliver(byEvent.world, checkoutEvent(byEvent.payment, 'completed'));

      const { world, payment, carried, start } = await unconfirmed();
      vi.setSystemTime(payment.checkoutExpiresAt);
      expect(await settle(world, payment, true)).toBeNull();

      expect(await world.onlyPayment()).toMatchObject({ status: 'paid', paidAt: Date.now() });
      expect(await world.places()).toEqual(carried);
      expect(await feesBilled(world)).toEqual(await feesBilled(byEvent.world));
      expect(await shown(world)).toMatchObject({ state: 'paid' });
      await connectAgain(world);
      expect(await refusal(start())).toEqual({ code: 'already_paid' });
      expect(await waitingChecks(world)).toHaveLength(1);
      await world.t.action(internal.payments.checkCheckout, { paymentId: payment._id });
      expect(await world.onlyPayment()).toMatchObject({ status: 'paid' });
    });

    test('settled as paid by the owner, takes its PaymentIntent from an event that arrives later', async () => {
      const { world, payment } = await unconfirmed();
      vi.setSystemTime(payment.checkoutExpiresAt);
      await settle(world, payment, true);
      const settled = await world.onlyPayment();
      expect(settled.paymentIntentId).toBeUndefined();

      await deliver(world, checkoutEvent(payment, 'completed'));

      expect(await world.onlyPayment()).toEqual({
        ...settled,
        paymentIntentId: expect.stringMatching(/^pi_/) as string,
      });
    });

    test('settled as unpaid by the owner, can be paid again on the new account', async () => {
      const { world, payment, start } = await unconfirmed();
      vi.setSystemTime(payment.checkoutExpiresAt);
      await settle(world, payment, false);

      expect((await world.onlyPayment()).status).toBe('expired');
      expect(await world.places()).toEqual([]);
      expect(await shown(world)).toMatchObject({ state: 'due' });
      expect(await shown(world)).not.toHaveProperty('unconfirmed');

      const account = await connectAgain(world);
      await start();
      expect((await world.payments())[1]).toMatchObject({
        ...{ status: 'pending', stripeAccountId: account },
      });
      expect((await deliver(world, checkoutEvent(payment, 'completed'))).text).toBe('owner_review');
    });
  },
);

describe('payments.settleUnconfirmed', () => {
  const opened = async () => {
    const world = await paymentWorld();
    await world.start();
    return { world, payment: await world.onlyPayment() };
  };

  const REFUSED = [
    {
      why: 'a Checkout that has not expired',
      prepare: async () => {
        const { world, payment } = await opened();
        await disconnect(world);
        vi.setSystemTime(payment.checkoutExpiresAt - MINUTE);
        return { world, payment };
      },
    },
    {
      why: 'an account that is still connected',
      prepare: async () => {
        const { world, payment } = await opened();
        await world.setAccountStatus('restricted');
        vi.setSystemTime(payment.checkoutExpiresAt);
        return { world, payment };
      },
    },
    ...(['paid', 'failed', 'expired'] as const).map((status) => ({
      why: `a payment that is ${status}`,
      prepare: async () => {
        const { world, payment } = await opened();
        await disconnect(world);
        await world.patchPayment(payment._id, { status });
        vi.setSystemTime(payment.checkoutExpiresAt);
        return { world, payment };
      },
    })),
    {
      why: 'a payment on the account connected since',
      prepare: async () => {
        const world = await paymentWorld();
        await disconnect(world);
        await connectAgain(world);
        await world.start();
        const payment = await world.onlyPayment();
        vi.setSystemTime(payment.checkoutExpiresAt);
        return { world, payment };
      },
    },
  ];

  test.each(REFUSED)('throws and writes nothing for $why', async ({ prepare }) => {
    const { world, payment } = await prepare();
    const before = [await world.onlyPayment(), await world.places(), await world.billed()];
    for (const paid of [true, false]) {
      await expect(settle(world, payment, paid)).rejects.toThrow(/can be settled/i);
    }
    expect([await world.onlyPayment(), await world.places(), await world.billed()]).toEqual(before);
  });

  test('a bank payment that was settling is unconfirmed too, and can be settled', async () => {
    const { world, payment } = await opened();
    const session = { payment_status: 'unpaid' };
    await deliver(world, checkoutEvent(payment, 'completed', { session }));
    await disconnect(world);
    expect(await shown(world)).toMatchObject({ state: 'processing', unconfirmed: true });
    vi.setSystemTime(payment.checkoutExpiresAt);
    await settle(world, payment, false);
    expect((await world.onlyPayment()).status).toBe('expired');
  });
});

test.each(['player', 'late_addition'] as const)(
  'a %s payment is unconfirmed for its payer, and settled',
  async (kind) => {
    const world = await paymentWorld({ minimumRosterSize: 1, playerPriceCents: 6_000 });
    await world.start();
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
    const payer = kind === 'player' ? world.captain : world.player;
    const entryId =
      kind === 'player' ? await world.entryOf(world.captain) : await world.join(world.player);
    await world.startPlayer(payer, entryId);
    const payment = (await world.payments()).at(-1)!;
    expect(payment.kind).toBe(kind);

    await disconnect(world);
    const own = async () => (await world.playerPayments(payer))!.own;
    expect(await own()).toMatchObject([{ state: 'pending', unconfirmed: true }]);
    vi.setSystemTime(payment.checkoutExpiresAt);
    await settle(world, payment, true);
    expect(await own()).toMatchObject([{ state: 'paid', active: true }]);
    expect((await world.billed()).fees).toEqual([]);
  },
);

test('a payment whose session was never stored is due, and closes by itself', async () => {
  const world = await paymentWorld();
  await world.start();
  const payment = await world.onlyPayment();
  await world.patchPayment(payment._id, { checkoutSessionId: undefined, checkoutUrl: undefined });
  await disconnect(world);
  const before = await world.teamPayment();
  expect(before).toMatchObject({ state: 'due' });
  expect(before).not.toHaveProperty('unconfirmed');
  const account = await connectAgain(world);

  await world.start();

  const payments = await world.payments();
  expect(payments.map(({ status, stripeAccountId }) => [status, stripeAccountId])).toEqual([
    ['expired', payment.stripeAccountId],
    ['pending', account],
  ]);
});

test('an organizer who marks a price paid offline is told that the payment it waits for can’t be confirmed', async () => {
  const quote = (world: Awaited<ReturnType<typeof paymentWorld>>, target: object) =>
    world.as(world.admin).query(api.payments.offlineQuote, target);
  const world = await paymentWorld({ minimumRosterSize: 1, playerPriceCents: 6_000 });
  await world.start();
  const rosterEntryId = await world.entryOf(world.captain);
  expect((await quote(world, { teamId: world.teamId })).refusal).toEqual({
    code: 'payment_in_progress',
  });
  await disconnect(world);
  expect((await quote(world, { teamId: world.teamId })).refusal).toEqual({
    ...{ code: 'payment_in_progress', unconfirmed: true },
  });
  expect((await quote(world, { rosterEntryId })).refusal).toEqual({
    ...{ code: 'payment_in_progress', teamPayment: 'open', unconfirmed: true },
  });

  const session = { payment_status: 'unpaid' };
  await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed', { session }));
  expect((await quote(world, { teamId: world.teamId })).refusal).toEqual({
    ...{ code: 'payment_processing', unconfirmed: true },
  });
});
