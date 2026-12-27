/// <reference types="vite/client" />
import type { FunctionArgs } from 'convex/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { internal } from '../_generated/api';
import type { Doc } from '../_generated/dataModel';
import {
  checkoutEvent,
  DAY,
  deliver,
  MINUTE,
  NOW,
  PARENTS,
  paymentWorld,
  stubPaymentEnv,
  waitingChecks,
  type PaymentWorld,
  type PaymentWorldOptions,
} from '../paymentWorld.setup';

type SessionState = Omit<FunctionArgs<typeof internal.testing.setFakeCheckoutSession>, 'sessionId'>;

async function checkoutWorld(parent: PaymentWorldOptions['parent']) {
  const world = await paymentWorld({ parent, minimumRosterSize: 4 });
  await world.start();
  return { world, payment: await world.onlyPayment() };
}

const setSession = (world: PaymentWorld, payment: Doc<'payments'>, state: SessionState) =>
  world.t.mutation(internal.testing.setFakeCheckoutSession, {
    sessionId: payment.checkoutSessionId!,
    ...state,
  });

const retrieves = async (world: PaymentWorld) =>
  (await world.calls()).filter(({ operation }) => operation === 'checkout.sessions.retrieve');

/** Runs the check as its schedule would, at the time the first one is due. */
async function runCheck(world: PaymentWorld, payment: Doc<'payments'>): Promise<number> {
  const at = Math.max(Date.now(), payment.checkoutExpiresAt + 15 * MINUTE);
  vi.setSystemTime(at);
  await world.t.run(async (ctx) => {
    for (const { _id, state } of await ctx.db.system.query('_scheduled_functions').collect()) {
      if (state.kind === 'pending') await ctx.scheduler.cancel(_id);
    }
  });
  await world.t.action(internal.payments.checkCheckout, { paymentId: payment._id });
  return at;
}

const minutesUntil = async (world: PaymentWorld, at: number) =>
  (await waitingChecks(world)).map((time) => Math.round((time - at) / MINUTE));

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

describe.each(PARENTS)('the Checkout check of a team payment in a %s', (parent) => {
  const worldWithCheckout = () => checkoutWorld(parent);

  test('runs by itself 15 minutes after the expiry, and the next press starts a new payment', async () => {
    const { world, payment } = await worldWithCheckout();
    await setSession(world, payment, { status: 'expired', paymentStatus: 'unpaid' });

    vi.advanceTimersByTime(50 * MINUTE - 1_000);
    await world.t.finishInProgressScheduledFunctions();
    expect((await world.onlyPayment()).status).toBe('pending');
    await world.t.finishAllScheduledFunctions(vi.runAllTimers);

    expect((await world.onlyPayment()).status).toBe('expired');
    expect(await world.places()).toEqual([]);
    expect(await retrieves(world)).toEqual([
      { operation: 'checkout.sessions.retrieve', account: payment.stripeAccountId },
    ]);
    await world.start();
    expect((await world.payments()).map(({ status }) => status)).toEqual(['expired', 'pending']);
  });

  test('marks a payment paid as its event would', async () => {
    const { world, payment } = await worldWithCheckout();
    await setSession(world, payment, {
      status: 'complete',
      paymentStatus: 'paid',
      paymentIntentStatus: 'succeeded',
    });

    await runCheck(world, payment);

    expect(await world.onlyPayment()).toMatchObject({
      status: 'paid',
      paymentIntentId: `pi_fake_${payment._id}`,
    });
    expect(await world.places()).toEqual([
      'entry carried',
      'slot prepaid_slot',
      'slot prepaid_slot',
      'slot prepaid_slot',
    ]);
    expect(await waitingChecks(world)).toEqual([]);
  });

  test.each(['processing', 'requires_action'])(
    'asks again in 24 hours while the PaymentIntent is %s',
    async (paymentIntentStatus) => {
      const { world, payment } = await worldWithCheckout();
      await setSession(world, payment, {
        status: 'complete',
        paymentStatus: 'unpaid',
        paymentIntentStatus,
      });

      const at = await runCheck(world, payment);

      const checked = await world.onlyPayment();
      expect(checked.status).toBe('pending');
      expect(checked.checkoutCompletedAt).toBeDefined();
      expect(await world.places()).toHaveLength(4);
      expect(await minutesUntil(world, at)).toEqual([24 * 60]);
    },
  );

  test.each(['requires_payment_method', 'canceled'])(
    'fails the payment when the PaymentIntent is %s',
    async (paymentIntentStatus) => {
      const { world, payment } = await worldWithCheckout();
      await setSession(world, payment, {
        status: 'complete',
        paymentStatus: 'unpaid',
        paymentIntentStatus,
      });

      await runCheck(world, payment);

      expect((await world.onlyPayment()).status).toBe('failed');
      expect(await world.places()).toEqual([]);
      expect(await waitingChecks(world)).toEqual([]);
    },
  );

  test('asks again in 15 minutes while the session is open', async () => {
    const { world, payment } = await worldWithCheckout();

    const at = await runCheck(world, payment);

    expect(await world.onlyPayment()).toEqual(payment);
    expect(await minutesUntil(world, at)).toEqual([15]);
  });

  test('expires a payment that never got a session, with no call to Stripe', async () => {
    const { world, payment } = await worldWithCheckout();
    await world.patchPayment(payment._id, { checkoutSessionId: undefined, checkoutUrl: undefined });

    await runCheck(world, payment);

    expect((await world.onlyPayment()).status).toBe('expired');
    expect(await world.places()).toEqual([]);
    expect(await retrieves(world)).toEqual([]);
    expect(await waitingChecks(world)).toEqual([]);
  });

  test.each(['completed', 'expired'] as const)(
    'does nothing once the %s event is applied',
    async (type) => {
      const { world, payment } = await worldWithCheckout();
      await deliver(world, checkoutEvent(payment, type));
      const settled = await world.onlyPayment();

      await runCheck(world, payment);

      expect(await world.onlyPayment()).toEqual(settled);
      expect(await retrieves(world)).toEqual([]);
      expect(await waitingChecks(world)).toEqual([]);
    },
  );

  test('changes nothing for a session of another amount, and names only the payment in the log', async () => {
    const { world, payment } = await worldWithCheckout();
    await setSession(world, payment, { status: 'complete', paymentStatus: 'paid' });
    await world.patchPayment(payment._id, { amount: 39_999 });

    await runCheck(world, payment);

    expect((await world.onlyPayment()).status).toBe('pending');
    expect(await world.places()).toHaveLength(4);
    expect(await waitingChecks(world)).toEqual([]);
    expect(vi.mocked(console.warn).mock.calls).toEqual([
      [`Checkout check of payment ${payment._id}: rejected_mismatch`],
    ]);
  });

  test('changes nothing for another session', async () => {
    const { world, payment } = await worldWithCheckout();
    const nextCheckId = await world.t.run((ctx) =>
      ctx.scheduler.runAfter(MINUTE, internal.payments.checkCheckout, { paymentId: payment._id }),
    );

    await world.t.mutation(internal.payments.finishCheck, {
      paymentId: payment._id,
      nextCheckId,
      sessionId: 'cs_another',
      amountTotal: payment.amount,
      currency: 'usd',
      paymentIntentId: 'pi_1',
      result: 'paid',
    });

    expect(await world.onlyPayment()).toEqual(payment);
  });

  test('asks again in 15 minutes after a Stripe error', async () => {
    const { world, payment } = await worldWithCheckout();
    await world.patchPayment(payment._id, { checkoutSessionId: 'cs_fake_unknown' });

    const at = await runCheck(world, payment);

    expect((await world.onlyPayment()).status).toBe('pending');
    expect(await minutesUntil(world, at)).toEqual([15]);
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [`Checkout check failed for payment ${payment._id}: resource_missing`],
    ]);
  });

  test('stops 14 days after the expiry', async () => {
    const { world, payment } = await worldWithCheckout();
    vi.setSystemTime(payment.checkoutExpiresAt + 14 * DAY);

    await runCheck(world, payment);

    expect(await world.onlyPayment()).toEqual(payment);
    expect(await retrieves(world)).toEqual([]);
    expect(await waitingChecks(world)).toEqual([]);
    expect(vi.mocked(console.warn).mock.calls).toEqual([
      [`Checkout check stopped with payment ${payment._id} still pending`],
    ]);
  });
});
