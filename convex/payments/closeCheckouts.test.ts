/// <reference types="vite/client" />
import type { WithoutSystemFields } from 'convex/server';
import Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  ACCOUNT,
  checkoutEvent,
  deliver,
  MINUTE,
  NOW,
  OTHER_ACCOUNT,
  paymentWorld,
  refusal,
  registerTeam,
  runDue,
  stubPaymentEnv,
  type PaymentRecords,
} from '../paymentWorld.setup';
import { OPEN_CHECKOUTS_PAGE_SIZE } from '../payments';
import { CHECKOUT_SUBJECTS, checkoutWorld } from '../registrationWorld.setup';
import {
  stripeGateway,
  type StripeCheckoutSession,
  type StripeGateway,
  type StripeGatewayCtx,
} from '../stripe/gateway';

vi.mock('../stripe/gateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../stripe/gateway')>();
  return { ...actual, stripeGateway: vi.fn(actual.stripeGateway) };
});

type Sessions = StripeGateway['checkout']['sessions'];

/** What Stripe answers in place of the fake gateway. */
const stripe = {
  cardPaymentsActive: true,
  sessions: {} as Partial<Sessions>,
};

let sequence = 0;

/** Stripe tells the system that the account changed. */
function accountUpdated(
  { t }: PaymentRecords,
  account = ACCOUNT,
  id = `evt_account_${++sequence}`,
) {
  const object = { id: account, object: 'account' };
  const event = { id, object: 'event', livemode: false, type: 'account.updated', account };
  return deliver({ t }, { ...event, created: NOW / 1000, data: { object } });
}

async function runAfter(world: PaymentRecords, milliseconds: number): Promise<void> {
  vi.advanceTimersByTime(milliseconds);
  await runDue(world);
}

async function setCardPayments(world: PaymentRecords, active: boolean): Promise<void> {
  stripe.cardPaymentsActive = active;
  vi.advanceTimersByTime(1_000);
  expect(await accountUpdated(world)).toEqual({ status: 200, text: 'applied' });
  await runDue(world);
}

const restrict = (world: PaymentRecords) => setCardPayments(world, false);
const lift = (world: PaymentRecords) => setCardPayments(world, true);

const expires = async (world: PaymentRecords) =>
  (await world.calls()).filter(({ operation }) => operation === 'checkout.sessions.expire');

/** The key ends in the time its closing started, which differs per run. */
const expireKeyOf = (paymentId: Id<'payments'>): unknown =>
  expect.stringMatching(new RegExp(`^checkout-expire:${paymentId}:\\d+$`));

const expireOf = ({ _id, stripeAccountId }: Doc<'payments'>) => ({
  operation: 'checkout.sessions.expire',
  account: stripeAccountId,
  idempotencyKey: expireKeyOf(_id),
});

/** Everything a person holds a place with. */
const places = ({ t }: PaymentRecords) =>
  t.run(async (ctx) => ({
    teams: await ctx.db.query('teams').collect(),
    rosterEntries: await ctx.db.query('rosterEntries').collect(),
    freeAgents: await ctx.db.query('freeAgents').collect(),
    campRegistrations: await ctx.db.query('campRegistrations').collect(),
    trainingRegistrations: await ctx.db.query('trainingRegistrations').collect(),
  }));

/** Another payment like this one, with a Checkout of its own. */
function addPayment(
  { t }: PaymentRecords,
  payment: Doc<'payments'>,
  fields: Partial<Doc<'payments'>> = {},
): Promise<Id<'payments'>> {
  sequence += 1;
  const copy: Partial<Doc<'payments'>> = {
    ...payment,
    checkoutSessionId: `cs_fake_copy_${sequence}`,
    ...fields,
  };
  delete copy._id;
  delete copy._creationTime;
  return t.run((ctx) => ctx.db.insert('payments', copy as WithoutSystemFields<Doc<'payments'>>));
}

const scheduled = ({ t }: PaymentRecords, name: string): Promise<number> =>
  t.run(
    async (ctx) =>
      (await ctx.db.system.query('_scheduled_functions').collect()).filter((job) =>
        job.name.includes(name),
      ).length,
  );

const loggedErrors = (): unknown[] => vi.mocked(console.error).mock.calls.flat();

const CHECKOUT_ADDRESS = 'https://checkout.example.test/c/pay/cs_1';
const outage = () =>
  new Stripe.errors.StripeAPIError({
    type: 'api_error',
    message: `No answer for ${CHECKOUT_ADDRESS}`,
  });

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  stripe.cardPaymentsActive = true;
  stripe.sessions = {};
  const actual = await vi.importActual<typeof import('../stripe/gateway')>('../stripe/gateway');
  vi.mocked(stripeGateway)
    .mockReset()
    .mockImplementation((ctx: StripeGatewayCtx) => {
      const gateway = actual.stripeGateway(ctx);
      return {
        ...gateway,
        accounts: {
          ...gateway.accounts,
          retrieve: (id) =>
            Promise.resolve({
              id,
              cardPaymentsActive: stripe.cardPaymentsActive,
              requirementsDue: [],
            }),
        },
        checkout: { sessions: { ...gateway.checkout.sessions, ...stripe.sessions } },
      };
    });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(CHECKOUT_SUBJECTS)(
  'the open Checkout of a %s, once the account is restricted',
  (subject) => {
    test('is closed, the place stays with its price due, and it is paid once the account is active again', async () => {
      const { world, payment, start } = await checkoutWorld(subject);
      const before = await places(world);

      await restrict(world);

      expect(await expires(world)).toEqual([expireOf(payment)]);
      expect(await world.onlyPayment()).toEqual(payment);
      await deliver(world, checkoutEvent(payment, 'expired'));
      expect((await world.onlyPayment()).status).toBe('expired');
      expect(await places(world)).toEqual(before);
      expect(await refusal(start())).toEqual({ code: 'payments_unavailable' });

      await lift(world);
      await start();

      const second = (await world.payments())[1];
      expect(second).toMatchObject({ status: 'pending', amount: payment.amount });
      await deliver(world, checkoutEvent(second, 'completed'));
      expect((await world.payments()).map(({ status }) => status)).toEqual(['expired', 'paid']);
      expect(await refusal(start())).toEqual({ code: 'already_paid' });
      expect(loggedErrors()).toEqual([]);
    });

    test('keeps the money of a payer who finished first, whose event comes after', async () => {
      const { world, payment, carried } = await checkoutWorld(subject);
      const before = await places(world);
      await world.t.mutation(internal.testing.setFakeCheckoutSession, {
        sessionId: payment.checkoutSessionId!,
        ...{ status: 'complete', paymentStatus: 'paid', paymentIntentStatus: 'succeeded' },
      });

      await restrict(world);
      await runAfter(world, 5 * MINUTE);

      expect(await expires(world)).toEqual([expireOf(payment)]);
      expect(loggedErrors()).toEqual([
        `Checkout of payment ${payment._id} was not closed: checkout_not_open`,
      ]);
      await deliver(world, checkoutEvent(payment, 'completed'));
      expect((await world.onlyPayment()).status).toBe('paid');
      expect(await world.places()).toEqual(carried);
      expect((await places(world)).rosterEntries).toEqual(before.rosterEntries);
    });

    test('is left alone while its bank payment settles, which then counts', async () => {
      const { world, payment } = await checkoutWorld(subject);
      const session = { payment_status: 'unpaid' };
      await deliver(world, checkoutEvent(payment, 'completed', { session }));

      await restrict(world);

      expect(await expires(world)).toEqual([]);
      await deliver(world, checkoutEvent(payment, 'async_payment_succeeded'));
      expect((await world.onlyPayment()).status).toBe('paid');
    });

    test('is closed by the Checkout check when the event that closes it is lost', async () => {
      const { world, payment } = await checkoutWorld(subject);
      await restrict(world);

      await runAfter(world, payment.checkoutExpiresAt + 15 * MINUTE - Date.now());

      expect((await world.onlyPayment()).status).toBe('expired');
      expect(await world.places()).toEqual([]);
    });
  },
);

describe('closing the open Checkouts of a restricted account', () => {
  const openCheckout = async () => {
    const world = await paymentWorld();
    await world.start();
    return { world, payment: await world.onlyPayment(), start: () => world.start() };
  };

  test("closes a team's and a player's", async () => {
    const world = await paymentWorld({ playerPriceCents: 6_000 });
    await world.start();
    const otherTeam = await world.addTeam(world.rival, 'Net Results');
    const rosterEntryId = await world.t.run(
      async (ctx) =>
        (await ctx.db.query('rosterEntries').collect()).find(({ teamId }) => teamId === otherTeam)!
          ._id,
    );
    await world.startPlayer(world.rival, rosterEntryId);
    const payments = await world.payments();
    expect(payments.map(({ kind }) => kind)).toEqual(['team', 'player']);

    await restrict(world);

    expect(await expires(world)).toEqual(payments.map((payment) => expireOf(payment)));
  });

  test('leaves every payment without an open Checkout, and every other organization, alone', async () => {
    const { world, payment } = await openCheckout();
    await world.patchPayment(payment._id, { status: 'paid' });
    await addPayment(world, payment, { checkoutCompletedAt: NOW });
    await addPayment(world, payment, { checkoutSessionId: undefined });
    await addPayment(world, payment, { checkoutExpiresAt: NOW });
    await addPayment(world, payment, { status: 'expired' });
    await addPayment(world, payment, { status: 'failed' });
    await addPayment(world, payment, { organizationId: world.b, stripeAccountId: OTHER_ACCOUNT });
    const before = await world.payments();

    await restrict(world);

    expect(await scheduled(world, 'expireCheckout')).toBe(0);
    expect(await expires(world)).toEqual([]);
    expect(await world.payments()).toEqual(before);
  });

  test('closes each of more than a page once', async () => {
    const { world, payment } = await openCheckout();
    const more = OPEN_CHECKOUTS_PAGE_SIZE + 5;
    const ids = [payment._id];
    for (let copy = 0; copy < more; copy++) ids.push(await addPayment(world, payment));

    await restrict(world);

    const keys = (await expires(world)).map(({ idempotencyKey }) => idempotencyKey!.split(':'));
    expect(keys.map(([, id]) => id).sort()).toEqual([...ids].sort());
    expect(new Set(keys.map(([, , startedAt]) => startedAt)).size).toBe(1);
  });

  test('stops, with nothing closed, when the account is active again before it gets there', async () => {
    const { world, payment, start } = await openCheckout();
    for (let copy = 0; copy < OPEN_CHECKOUTS_PAGE_SIZE; copy++) await addPayment(world, payment);
    await world.setAccountStatus('restricted');
    await world.t.mutation(internal.payments.expireOpenCheckouts, { organizationId: world.a });
    await world.setAccountStatus('active');

    await runDue(world);

    expect(await scheduled(world, 'expireCheckout')).toBe(OPEN_CHECKOUTS_PAGE_SIZE);
    expect(await expires(world)).toEqual([]);
    expect(await start()).toEqual({ url: payment.checkoutUrl });
  });

  test('starts once for one restriction, however often Stripe says it, and again for the next', async () => {
    const { world, payment } = await openCheckout();
    const rounds = () => scheduled(world, 'expireOpenCheckouts');
    stripe.cardPaymentsActive = false;
    expect((await accountUpdated(world, ACCOUNT, 'evt_twice')).text).toBe('applied');
    expect((await accountUpdated(world, ACCOUNT, 'evt_twice')).text).toBe('duplicate');
    await runDue(world);
    await restrict(world);

    expect(await rounds()).toBe(1);
    expect(await expires(world)).toEqual([expireOf(payment)]);

    await lift(world);
    expect(await rounds()).toBe(1);
    await restrict(world);
    expect(await rounds()).toBe(2);
  });

  test('changes nothing for an account the system does not know', async () => {
    const { world } = await openCheckout();
    stripe.cardPaymentsActive = false;

    expect((await accountUpdated(world, 'acct_unknown')).text).toBe('ignored_unknown_account');
    await runDue(world);

    expect(await expires(world)).toEqual([]);
  });

  test('closes a Checkout whose session is stored after the restriction', async () => {
    const world = await paymentWorld();
    let finish!: () => void;
    const held = new Promise<void>((resolve) => (finish = resolve));
    const create = vi.fn<Sessions['create']>(
      async ({ paymentId }): Promise<StripeCheckoutSession> => {
        await held;
        return { id: `cs_fake_${paymentId}`, url: CHECKOUT_ADDRESS };
      },
    );
    stripe.sessions = { create };
    const start = world.start();
    await vi.waitFor(() => {
      expect(create).toHaveBeenCalled();
    });
    await restrict(world);
    expect(await expires(world)).toEqual([]);

    finish();
    await start;
    await runDue(world);

    expect(await expires(world)).toEqual([expireOf(await world.onlyPayment())]);
  });

  test('asks nothing of Stripe for a Checkout opened while the account is active', async () => {
    const { world } = await openCheckout();
    await runDue(world);
    expect(await expires(world)).toEqual([]);
  });

  test('tries a failed close again with a new key, and logs the payment and the reason only', async () => {
    const { world, payment } = await openCheckout();
    const expire = vi.fn<Sessions['expire']>();
    expire.mockRejectedValueOnce(outage()).mockResolvedValue();
    stripe.sessions = { expire };

    await restrict(world);

    const line = `Checkout of payment ${payment._id} was not closed: StripeAPIError`;
    expect(loggedErrors()).toEqual([line]);
    expect(await world.onlyPayment()).toEqual(payment);
    await runAfter(world, MINUTE);
    await runAfter(world, 10 * MINUTE);

    const request = { stripeAccount: ACCOUNT };
    const key = expire.mock.calls[0][1].idempotencyKey;
    expect(key).toEqual(expireKeyOf(payment._id));
    expect(expire.mock.calls).toEqual([
      [payment.checkoutSessionId, { ...request, idempotencyKey: key }],
      [payment.checkoutSessionId, { ...request, idempotencyKey: `${key}:2` }],
    ]);
    expect(loggedErrors()).toEqual([line]);
  });

  test('takes a retry that does not say when its closing started, and gives every later try one start', async () => {
    const { world, payment } = await openCheckout();
    await world.setAccountStatus('restricted');
    const expire = vi.fn<Sessions['expire']>();
    expire.mockRejectedValueOnce(outage()).mockResolvedValue();
    stripe.sessions = { expire };

    await world.t.action(internal.payments.expireCheckout, { paymentId: payment._id, attempt: 2 });
    await runAfter(world, 2 * MINUTE);

    const keys = expire.mock.calls.map(([, { idempotencyKey }]) => idempotencyKey);
    const start = `checkout-expire:${payment._id}:${NOW}`;
    expect(keys).toEqual([`${start}:2`, `${start}:3`]);
  });

  test('closes at once in a second restriction, whose keys repeat no failure of the first', async () => {
    const { world, payment } = await openCheckout();
    let isOut = true;
    const answers = new Map<string, Error | undefined>();
    const expire = vi.fn<Sessions['expire']>((_session, { idempotencyKey }) => {
      if (!answers.has(idempotencyKey)) answers.set(idempotencyKey, isOut ? outage() : undefined);
      const stored = answers.get(idempotencyKey);
      return stored ? Promise.reject(stored) : Promise.resolve();
    });
    stripe.sessions = { expire };

    await restrict(world);
    await runAfter(world, MINUTE);
    await lift(world);
    await runAfter(world, 2 * MINUTE);
    expect(expire).toHaveBeenCalledTimes(2);

    isOut = false;
    await restrict(world);

    expect(expire).toHaveBeenCalledTimes(3);
    await expect(expire.mock.results[2].value).resolves.toBeUndefined();
    expect(expire.mock.lastCall![0]).toBe(payment.checkoutSessionId);
  });

  test('does not try again once the payment has its answer, or the account is active', async () => {
    const { world, payment } = await openCheckout();
    const expire = vi.fn<Sessions['expire']>().mockRejectedValue(outage());
    stripe.sessions = { expire };

    await restrict(world);
    await lift(world);
    await runAfter(world, MINUTE);
    expect(expire).toHaveBeenCalledTimes(1);

    await restrict(world);
    expect(expire).toHaveBeenCalledTimes(2);
    await deliver(world, checkoutEvent(payment, 'completed'));
    await runAfter(world, MINUTE);
    expect(expire).toHaveBeenCalledTimes(2);
    expect((await world.onlyPayment()).status).toBe('paid');
  });

  test('does not try again what Stripe refuses', async () => {
    const { world, payment } = await openCheckout();
    const refused = new Stripe.errors.StripeInvalidRequestError({
      type: 'invalid_request_error',
      message: `Not open: ${CHECKOUT_ADDRESS}`,
    });
    const expire = vi.fn<Sessions['expire']>().mockRejectedValue(refused);
    stripe.sessions = { expire };

    await restrict(world);
    await runAfter(world, 20 * MINUTE);

    expect(expire).toHaveBeenCalledTimes(1);
    expect(loggedErrors()).toEqual([
      `Checkout of payment ${payment._id} was not closed: StripeInvalidRequestError`,
    ]);
  });

  test('gives up when the Checkout expires by itself, and the Checkout check settles it', async () => {
    const { world, payment } = await openCheckout();
    const expire = vi.fn<Sessions['expire']>().mockRejectedValue(outage());
    stripe.sessions = { expire };

    await restrict(world);
    while (Date.now() < payment.checkoutExpiresAt) await runAfter(world, MINUTE);
    const tries = expire.mock.calls.length;
    expect(tries).toBe(6);
    expect((await world.onlyPayment()).status).toBe('pending');

    await world.t.mutation(internal.testing.setFakeCheckoutSession, {
      sessionId: payment.checkoutSessionId!,
      ...{ status: 'expired', paymentStatus: 'unpaid' },
    });
    await runAfter(world, 15 * MINUTE);

    expect(expire).toHaveBeenCalledTimes(tries);
    expect((await world.onlyPayment()).status).toBe('expired');
  });

  test('lets an organizer mark the price paid offline, and a free season take teams', async () => {
    const { world, payment } = await openCheckout();
    await restrict(world);
    await deliver(world, checkoutEvent(payment, 'expired'));

    const { feeCents } = await world
      .as(world.leagueOrganizer)
      .mutation(api.payments.markOffline, { teamId: world.teamId });
    expect(feeCents).toBeGreaterThan(0);

    const free = await paymentWorld({ teamPriceCents: null });
    await restrict(free);
    expect(await refusal(registerTeam(free, free.rival))).toBe('no refusal');
  });
});

test('without a Stripe key no restriction is learned, and nothing is closed', async () => {
  const { world, payment } = await checkoutWorld('season');
  const actual = await vi.importActual<typeof import('../stripe/gateway')>('../stripe/gateway');
  vi.mocked(stripeGateway).mockImplementation(actual.stripeGateway);
  vi.stubEnv('IS_TEST', undefined);
  const connectedAccountId = await world.t.run(
    async (ctx) =>
      (await ctx.db.query('connectedAccounts').collect()).find(
        ({ organizationId }) => organizationId === world.a,
      )!._id,
  );

  await world.t.action(internal.stripeConnect.syncAccount, { connectedAccountId });
  await runDue(world);

  expect(loggedErrors()).toEqual([
    `Stripe account check failed for ${connectedAccountId}: stripe_not_configured`,
  ]);
  vi.stubEnv('IS_TEST', 'true');
  expect(await expires(world)).toEqual([]);
  expect(await world.onlyPayment()).toEqual(payment);
});
