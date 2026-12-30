/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import {
  ACCOUNT,
  addMinor,
  addPlatformBill,
  checkoutEvent,
  connectAgain,
  deliver,
  disconnect,
  freeAgentOf,
  inviteTo,
  NOW,
  OTHER_ACCOUNT,
  PARENTS,
  paymentWorld,
  place,
  promoteTeam,
  refusal,
  registerTeam,
  runDue,
  sendBillEvent,
  stubPaymentEnv,
  waitingWithRoom,
  written,
  type PaymentRecords,
  type PaymentWorld,
} from './paymentWorld.setup';
import { REGISTRATIONS, registrationWorld } from './registrationWorld.setup';
import { StripeGatewayError, stripeGateway, type StripeAccountStatus } from './stripe/gateway';
import type { Person, TournamentWorld } from './tournamentWorld.setup';
import { waysToJoin, waysToTakeAPlace } from './waysToBill.setup';

vi.mock('./stripe/gateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./stripe/gateway')>();
  return { ...actual, stripeGateway: vi.fn(actual.stripeGateway) };
});

/** `toEqual` on it also proves that the refusal holds nothing else. */
const DISCONNECTED = { code: 'stripe_disconnected' };
const PAST_DUE = { code: 'platform_bill_past_due' };
const FREE = { teamPriceCents: null, minimumRosterSize: 2 } as const;
const MONTH = '2030-05';

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const actual = await vi.importActual<typeof import('./stripe/gateway')>('./stripe/gateway');
  vi.mocked(stripeGateway).mockReset().mockImplementation(actual.stripeGateway);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type AnyWorld = PaymentRecords & Pick<TournamentWorld, 'season'>;

const addFees = ({ t, a, season }: AnyWorld, ...cents: number[]) =>
  t.run(async (ctx) => {
    for (const amountCents of cents) {
      await ctx.db.insert('billedFeeGroups', {
        ...{ organizationId: a, seasonId: season, reason: 'shortfall', count: 1, amountCents },
        ...{ status: 'pending', updatedAt: NOW },
      });
    }
  });

const accounts = ({ t, a }: Pick<TournamentWorld, 't' | 'a'>) =>
  t.run(async (ctx) =>
    (await ctx.db.query('connectedAccounts').collect()).filter(
      ({ organizationId }) => organizationId === a,
    ),
  );
const bills = ({ t }: Pick<TournamentWorld, 't'>) =>
  t.run((ctx) => ctx.db.query('platformBills').collect());
const groups = async (world: PaymentRecords) => (await world.billed()).groups;
const errors = (): unknown[] => vi.mocked(console.error).mock.calls.flat();
const runMonth = async (world: PaymentRecords, now: string) => {
  vi.setSystemTime(Date.parse(now));
  await world.t.mutation(internal.platformBills.closeBills, {});
  await runDue(world);
};
const status = ({ as, a, admin }: Pick<TournamentWorld, 'as' | 'a' | 'admin'>) =>
  as(admin).query(api.stripeConnect.status, { organizationId: a });

/** Organization A owes $12.00 in fees, and its account can take payments. */
async function owingWorld() {
  const world = await paymentWorld();
  await addFees(world, 900, 300);
  return world;
}

describe('an organization that disconnects its Stripe account', () => {
  test.each(['active', 'restricted'] as const)(
    'gets one bill for what it owes, on the %s account it leaves, however often Stripe says it',
    async (before) => {
      const world = await owingWorld();
      await world.setAccountStatus(before);

      expect(await disconnect(world, { id: 'evt_1' })).toEqual({ status: 200, text: 'applied' });
      await runDue(world);

      const [bill, ...others] = await bills(world);
      expect(others).toEqual([]);
      expect(bill).toMatchObject({
        ...{ organizationId: world.a, period: MONTH, stripeAccountId: ACCOUNT, amountCents: 1_200 },
        ...{ status: 'open', closedOnDisconnect: true },
      });
      expect(await groups(world)).toMatchObject([
        { status: 'invoiced', platformBillId: bill._id },
        { status: 'invoiced', platformBillId: bill._id },
      ]);
      expect(await accounts(world)).toMatchObject([
        { status: 'disconnected', stripeAccountId: ACCOUNT },
      ]);
      expect(errors()).toEqual([]);

      await addFees(world, 700);
      const after = { accounts: await accounts(world), groups: await groups(world), bill };
      expect((await disconnect(world, { id: 'evt_1' })).text).toBe('duplicate');
      expect((await disconnect(world, { id: 'evt_2' })).text).toBe('applied');
      await runDue(world);
      expect(await bills(world)).toEqual([bill]);
      expect({ ...after, accounts: await accounts(world), groups: await groups(world) }).toEqual(
        after,
      );
    },
  );

  test.each([
    { state: 'owes $0.49', account: 'active', cents: [49] },
    { state: 'owes nothing', account: 'active', cents: [] },
    { state: 'had not finished setup', account: 'onboarding', cents: [1_200] },
  ] as const)('gets no bill when it $state', async ({ account, cents }) => {
    const world = await paymentWorld();
    await addFees(world, ...cents);
    await world.setAccountStatus(account);

    expect((await disconnect(world)).text).toBe('applied');
    await runDue(world);

    expect(await bills(world)).toEqual([]);
    expect((await groups(world)).map((group) => group.status)).toEqual(cents.map(() => 'pending'));
    expect(await accounts(world)).toMatchObject([{ status: 'disconnected' }]);
  });

  test('gets the 250 oldest fee groups on the bill, and the rest wait for a bill after it connects again', async () => {
    const world = await paymentWorld();
    await addFees(world, ...Array.from({ length: 251 }, () => 100));

    await disconnect(world);
    await runDue(world);
    expect(await bills(world)).toMatchObject([{ amountCents: 25_000 }]);
    await runMonth(world, '2030-06-01T06:07:00Z');
    expect(await bills(world)).toHaveLength(1);

    const account = await connectAgain(world);
    await runMonth(world, '2030-07-01T06:07:00Z');
    const [, second] = await bills(world);
    expect(second).toMatchObject({ amountCents: 100, stripeAccountId: account });
    expect(second).not.toHaveProperty('closedOnDisconnect');
  });

  test('keeps the bill as a draft when Stripe refuses the invoice, and the hourly run tries again', async () => {
    const world = await owingWorld();
    const actual = await vi.importActual<typeof import('./stripe/gateway')>('./stripe/gateway');
    vi.mocked(stripeGateway).mockImplementation((ctx) => {
      const gateway = actual.stripeGateway(ctx);
      const create = () => Promise.reject(new StripeGatewayError('resource_missing'));
      return { ...gateway, invoices: { ...gateway.invoices, create } };
    });

    await disconnect(world);
    await runDue(world);

    const [bill] = await bills(world);
    expect(bill.status).toBe('draft');
    expect(errors()).toEqual([`Platform bill ${bill._id} was not sent: resource_missing`]);

    vi.mocked(stripeGateway).mockImplementation(actual.stripeGateway);
    await world.t.mutation(internal.platformBills.sendDraftBills, {});
    await runDue(world);
    expect(await bills(world)).toMatchObject([{ status: 'open' }]);
  });

  test('is billed beside the last month’s bill, and the month it left and came back in still closes', async () => {
    const world = await owingWorld();
    await addPlatformBill(world, {
      period: '2030-04',
      status: 'open',
      stripeInvoiceId: 'in_april',
    });
    await disconnect(world);
    await runDue(world);

    const second = await connectAgain(world);
    await addFees(world, 500);
    await disconnect(world, { account: second });
    await runDue(world);

    const third = await connectAgain(world);
    await addFees(world, 800);
    await runMonth(world, '2030-06-01T06:07:00Z');
    await runMonth(world, '2030-06-01T06:07:00Z');

    const [, ...ofMay] = await bills(world);
    expect(
      ofMay.map(({ period, stripeAccountId, amountCents, closedOnDisconnect = false }) => [
        ...[period, stripeAccountId, amountCents, closedOnDisconnect],
      ]),
    ).toEqual([
      [MONTH, ACCOUNT, 1_200, true],
      [MONTH, second, 500, true],
      [MONTH, third, 800, false],
    ]);
    expect((await groups(world)).map(({ platformBillId }) => platformBillId)).toEqual(
      [0, 0, 1, 2].map((index) => ofMay[index]._id),
    );
    expect(errors()).toEqual([]);
  });

  test.each([
    { state: 'no Stripe key', variables: { IS_TEST: undefined } },
    {
      state: 'simulated payments',
      variables: {
        ...{ IS_TEST: undefined, SITE_URL: STAGING_ORIGIN, PREVIEW_ORIGIN_PATTERN },
        AUTH_EMAIL_DISABLED: 'true',
      },
    },
  ])('is not billed on a deployment with $state', async ({ variables }) => {
    const world = await owingWorld();
    for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);
    expect((await disconnect(world)).text).toBe('applied');
    await runDue(world);
    expect(await bills(world)).toEqual([]);
    expect((await groups(world)).map((group) => group.status)).toEqual(['pending', 'pending']);
    expect(await accounts(world)).toMatchObject([{ status: 'disconnected' }]);
  });

  test('keeps every paid place and confirmed team, and its open Checkouts close', async () => {
    const world = await paymentWorld({ minimumRosterSize: 1 });
    await world.start();
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
    const teamId = await world.addTeam(world.rival, 'Net Results');
    await world.as(world.rival).action(api.payments.start, { kind: 'team', teamId });
    const before = await written(world);
    expect(before.teams.find(({ _id }) => _id === world.teamId)!.confirmedAt).toBeDefined();
    const open = before.payments.at(-1)!;

    await disconnect(world);
    await runDue(world);

    expect(await written(world)).toEqual(before);
    expect(
      (await world.calls()).filter(({ operation }) => operation === 'checkout.sessions.expire'),
    ).toEqual([
      {
        ...{ operation: 'checkout.sessions.expire', account: ACCOUNT },
        idempotencyKey: expect.stringMatching(
          new RegExp(`^checkout-expire:${open._id}:\\d+$`),
        ) as unknown,
      },
    ]);
  });

  test('is told apart from every other: an unknown account changes nothing', async () => {
    const world = await owingWorld();
    const before = await world.t.run((ctx) => ctx.db.query('connectedAccounts').collect());
    expect((await disconnect(world, { account: 'acct_unknown' })).text).toBe(
      'ignored_unknown_account',
    );
    expect((await disconnect(world, { account: OTHER_ACCOUNT })).text).toBe('applied');
    await runDue(world);
    expect(await bills(world)).toEqual([]);
    const [a, b] = await world.t.run((ctx) => ctx.db.query('connectedAccounts').collect());
    expect(a).toEqual(before[0]);
    expect(b.status).toBe('disconnected');
  });
});

describe('a check of an account that is disconnected', () => {
  test('that started before the disconnect and ends after it changes nothing', async () => {
    const world = await owingWorld();
    const [{ _id: connectedAccountId }] = await accounts(world);
    const actual = await vi.importActual<typeof import('./stripe/gateway')>('./stripe/gateway');
    const answers: { ok: (found: StripeAccountStatus) => void; fail: (error: Error) => void }[] =
      [];
    vi.mocked(stripeGateway).mockImplementation((ctx) => {
      const gateway = actual.stripeGateway(ctx);
      const retrieve = () =>
        new Promise<StripeAccountStatus>((ok, fail) => answers.push({ ok, fail }));
      return { ...gateway, accounts: { ...gateway.accounts, retrieve } };
    });
    const checks = [1, 2].map(() =>
      world.t.action(internal.stripeConnect.syncAccount, { connectedAccountId }),
    );
    await vi.waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    await disconnect(world);
    const before = await accounts(world);

    answers[0].ok({ id: ACCOUNT, cardPaymentsActive: true, requirementsDue: [] });
    answers[1].fail(new Error('timeout'));
    await Promise.all(checks);

    expect(await accounts(world)).toEqual(before);
  });

  test('is never sent to Stripe, whether an event or a page left open asks for it', async () => {
    const world = await owingWorld();
    await disconnect(world);
    const before = await accounts(world);
    const updated = {
      ...{ id: 'evt_updated', object: 'event', livemode: false, type: 'account.updated' },
      ...{ account: ACCOUNT, data: { object: { id: ACCOUNT, object: 'account' } } },
    };
    expect((await deliver(world, updated)).text).toBe('applied');
    await world.as(world.admin).mutation(api.stripeConnect.checkStatus, {
      organizationId: world.a,
    });
    await runDue(world);
    expect(await accounts(world)).toEqual(before);
    expect(
      (await world.calls()).filter(({ operation }) => operation === 'accounts.retrieve'),
    ).toEqual([]);
  });
});

async function expectRefused(
  world: PaymentWorld,
  press: () => Promise<unknown>,
  why: unknown = DISCONNECTED,
): Promise<void> {
  const before = await written(world);
  expect(await refusal(press())).toEqual(why);
  expect(await written(world)).toEqual(before);
}

describe.each(PARENTS)('while disconnected, in a free %s', (parent) => {
  test.each([...waysToJoin(parent), ...waysToTakeAPlace(parent)])(
    '$way: refused with nothing written until another account can be billed',
    async ({ prepare }) => {
      const world = await paymentWorld({ ...FREE, parent });
      const press = await prepare(world);
      await disconnect(world);
      await expectRefused(world, press);

      const platformBillId = await addPlatformBill(world);
      await expectRefused(world, press, PAST_DUE);
      await sendBillEvent(world, platformBillId, 'paid');

      await world.as(world.owner).action(api.stripeConnect.startOnboarding, {
        organizationId: world.a,
      });
      await expectRefused(world, press);

      await connectAgain(world);
      const billed = (await world.billed()).fees.length;
      await press();
      expect((await world.billed()).fees.length).toBeGreaterThan(billed);
    },
  );

  test('publishing is refused, and says nothing to someone who may not publish', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    const draft = await draftOf(world);
    await disconnect(world);
    await expectRefused(world, () => draft.publish(world.admin));
    const stranger = await refusal(draft.publish(world.stranger));
    expect(stranger).toBeInstanceOf(Error);
    expect(stranger).not.toBeInstanceOf(ConvexError);

    const platformBillId = await addPlatformBill(world);
    await expectRefused(world, () => draft.publish(world.admin), PAST_DUE);
    await sendBillEvent(world, platformBillId, 'paid');
    await connectAgain(world);
    await draft.publish(world.admin);
    expect(await draft.status()).toBe('published');
  });

  test('a manager and an admin get the same code, which holds nothing else', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    const waitlistEntryId = await waitingWithRoom(world, { maximum: 3 });
    await disconnect(world);
    for (const who of [world.organizer, world.admin]) {
      await expectRefused(world, () => promoteTeam(world, waitlistEntryId, who));
    }
  });

  test('a new team still joins the waitlist when there is no place', async () => {
    const world = await paymentWorld({ ...FREE, parent });
    await waitingWithRoom(world, { maximum: 1 });
    await disconnect(world);
    expect(await registerTeam(world, world.stranger, 'Block Party')).toEqual({
      ...{ status: 'waitlisted', position: 2 },
    });
  });
});

/** The draft of what Sand Sharks plays in, and who may publish it. */
async function draftOf({ t, as, parent, season, draft }: PaymentWorld) {
  if (parent === 'tournament') {
    const programOf = async () =>
      t.run(async (ctx) => {
        const { programId } = (await ctx.db.get('tournaments', draft))!;
        return (await ctx.db.get('programs', programId))!.status;
      });
    return {
      publish: (who: Person) => as(who).mutation(api.tournaments.publish, { tournamentId: draft }),
      status: programOf,
    };
  }
  await t.run((ctx) => ctx.db.patch('seasons', season, { status: 'draft' }));
  return {
    publish: (who: Person) => as(who).mutation(api.seasons.publish, { seasonId: season }),
    status: () => t.run(async (ctx) => (await ctx.db.get('seasons', season))!.status),
  };
}

describe.each(REGISTRATIONS)('while disconnected, a %s', (kind) => {
  test('with no price is refused with the code only, and one with a price for the payments', async () => {
    const free = await registrationWorld({ kind, priced: false });
    await disconnect(free);
    expect(await refusal(free.register())).toEqual(DISCONNECTED);
    expect(await free.registrations()).toEqual([]);

    const priced = await registrationWorld({ kind });
    await disconnect(priced);
    expect(await refusal(priced.register())).toEqual({
      ...{ code: 'payments_unavailable', organizationName: 'Org A' },
    });
  });
});

describe('while disconnected', () => {
  test('no Checkout starts and no price is marked paid offline', async () => {
    const world = await paymentWorld();
    await disconnect(world);
    expect(await refusal(world.start())).toEqual({ code: 'payments_unavailable' });
    expect(await world.payments()).toEqual([]);
    for (const who of [world.leagueOrganizer, world.admin]) {
      const mark = world.as(who).mutation(api.payments.markOffline, { teamId: world.teamId });
      expect(await refusal(mark)).toEqual({ code: 'billing_unavailable' });
    }
    expect((await world.billed()).fees).toEqual([]);
  });

  test('a paid place is still taken, because it adds no fee', async () => {
    const world = await paymentWorld({ minimumRosterSize: 2 });
    await world.start();
    await deliver(world, checkoutEvent(await world.onlyPayment(), 'completed'));
    await disconnect(world);
    await addMinor(world, world.captain);
    await expectRefused(world, () => addMinor(world, world.captain, 'Ana Ray'));
  });

  test('no other organization is refused', async () => {
    const world = await paymentWorld(FREE);
    await disconnect(world, { account: OTHER_ACCOUNT });
    await addMinor(world, world.captain);
  });
});

test.each(['missing', 'creating', 'onboarding', 'restricted'] as const)(
  'an organization whose first account is %s is not refused as disconnected',
  async (state) => {
    const world = await paymentWorld(FREE);
    if (state === 'missing') {
      await world.t.run(async (ctx) => {
        for (const { _id } of await ctx.db.query('connectedAccounts').collect()) {
          await ctx.db.delete('connectedAccounts', _id);
        }
      });
    } else await world.setAccountStatus(state);
    await addMinor(world, world.captain);
  },
);

test('the billed fee cap counts what is owed on both accounts', async () => {
  const world = await paymentWorld(FREE);
  await addFees(world, 6_000);
  await disconnect(world);
  await runDue(world);
  await connectAgain(world);
  await addFees(world, 3_600);
  await addMinor(world, world.captain);
  await expectRefused(world, () => addMinor(world, world.captain, 'Ana Ray'), {
    code: 'billed_fee_cap',
  });
  const [bill] = await bills(world);
  expect(await sendBillEvent(world, bill._id, 'paid')).toBe('applied');
  await addMinor(world, world.captain, 'Ana Ray');
});

describe('connecting again', () => {
  const creates = async (world: PaymentRecords) =>
    (await world.calls())
      .filter(({ operation }) => operation === 'accounts.create')
      .map(({ idempotencyKey }) => idempotencyKey);
  const press = ({ as, a, owner }: TournamentWorld, who: Person = owner) =>
    as(who).action(api.stripeConnect.startOnboarding, { organizationId: a });

  test('makes one new account however many press, and old payments and bills keep theirs', async () => {
    const world = await owingWorld();
    await world.start();
    await disconnect(world);
    await runDue(world);
    const [old] = await accounts(world);

    await Promise.all([press(world), press(world)]);
    await press(world);

    expect(new Set(await creates(world))).toEqual(new Set([`account-create:${world.a}:2`]));
    const [kept, added, ...more] = await accounts(world);
    expect(more).toEqual([]);
    expect(kept).toEqual(old);
    expect(added).toMatchObject({ status: 'onboarding', accountNumber: 2, linkAttempts: 3 });
    expect(added.stripeAccountId).not.toBe(ACCOUNT);
    expect((await world.onlyPayment()).stripeAccountId).toBe(ACCOUNT);
    expect((await bills(world)).map(({ stripeAccountId }) => stripeAccountId)).toEqual([ACCOUNT]);

    await disconnect(world, { account: added.stripeAccountId });
    await press(world);
    expect((await creates(world)).at(-1)).toBe(`account-create:${world.a}:3`);
  });

  test('counts for the owner who presses, and takes nothing off the count of the first one', async () => {
    const world = await owingWorld();
    const { t, a, owner, stranger } = world;
    await t.run(async (ctx) => {
      const [first] = await ctx.db.query('connectedAccounts').collect();
      await ctx.db.patch('connectedAccounts', first._id, {
        ...{ createdByUserId: stranger.userId, createdAt: NOW },
      });
    });
    await disconnect(world);
    await press(world);
    const countOf = async ({ userId }: Person) =>
      (await accounts({ t, a })).filter(({ createdByUserId }) => createdByUserId === userId).length;
    expect([await countOf(stranger), await countOf(owner)]).toEqual([1, 1]);
  });

  test('is refused over a past-due bill, with nothing written', async () => {
    const world = await owingWorld();
    await disconnect(world);
    await addPlatformBill(world);
    const before = await accounts(world);
    expect(await refusal(press(world))).toEqual({
      ...PAST_DUE,
      organization: { name: 'Org A', slug: 'org-a', mayPay: true },
    });
    expect(await accounts(world)).toEqual(before);
    expect(await creates(world)).toEqual([]);
  });

  test('is for the organization’s own owners, and its status for its admins too', async () => {
    const world = await owingWorld();
    await disconnect(world);
    const args = { organizationId: world.a };
    const callers = [world.leagueOrganizer, world.foreignAdmin].map((who) => world.as(who));
    for (const caller of [...callers, world.t]) {
      const refused = { code: 'FORBIDDEN' };
      expect(await refusal(caller.action(api.stripeConnect.startOnboarding, args))).toMatchObject(
        refused,
      );
      expect(await refusal(caller.query(api.stripeConnect.status, args))).toMatchObject(refused);
    }
    expect(await refusal(press(world, world.admin))).toEqual({ code: 'FORBIDDEN' });
    expect(await status(world)).toMatchObject({ disconnected: true });
    expect(await accounts(world)).toHaveLength(1);
  });

  test('the Payments page reads as disconnected until Stripe has another account', async () => {
    const world = await owingWorld();
    await world.as(world.admin).mutation(api.stripeConnect.checkStatus, {
      organizationId: world.a,
    });
    await disconnect(world);
    const notConnected = {
      ...{ connected: false, status: null, requirementsAreDue: false },
      ...{ checking: false, checkFailed: false },
    };
    expect(await status(world)).toEqual({ ...notConnected, disconnected: true });

    const actual = await vi.importActual<typeof import('./stripe/gateway')>('./stripe/gateway');
    vi.mocked(stripeGateway).mockImplementationOnce((ctx) => {
      const gateway = actual.stripeGateway(ctx);
      const create = () => Promise.reject(new Error('timeout'));
      return { ...gateway, accounts: { ...gateway.accounts, create } };
    });
    await expect(press(world)).rejects.toThrow('timeout');
    expect(await status(world)).toEqual({ ...notConnected, disconnected: true });

    await press(world);
    expect(await status(world)).toEqual({
      ...{ ...notConnected, connected: true, status: 'onboarding' },
    });
  });
});

describe('billing.platformBills', () => {
  test('tells two bills of one month apart', async () => {
    const world = await owingWorld();
    await disconnect(world);
    await connectAgain(world);
    await addFees(world, 800);
    await runMonth(world, '2030-06-01T06:07:00Z');
    const [first, second] = await bills(world);

    const shown = await world.as(world.admin).query(api.billing.platformBills, {
      organizationId: world.a,
    });
    expect(shown).toMatchObject([
      { platformBillId: second._id, period: MONTH, amountCents: 800 },
      {
        ...{ platformBillId: first._id, period: MONTH, amountCents: 1_200 },
        closedOnDisconnect: true,
      },
    ]);
    expect(shown[0]).not.toHaveProperty('closedOnDisconnect');
  });

  test('two overdue bills of one month: the oldest one is the one to pay first', async () => {
    const world = await owingWorld();
    const add = (hostedInvoiceUrl: string): Promise<Id<'platformBills'>> =>
      addPlatformBill(world, { period: MONTH, hostedInvoiceUrl });
    await add('https://invoice.example.test/first');
    await add('https://invoice.example.test/second');
    const context = await world
      .as(world.owner)
      .query(api.organizations.getAdminContext, { slug: 'org-a' });
    expect(context!.overdueBills).toMatchObject({
      ...{ count: 2, hostedInvoiceUrl: 'https://invoice.example.test/first' },
    });
  });
});

test('a free agent waits, and is refused a place on a free team while disconnected', async () => {
  const world = await paymentWorld(FREE);
  const freeAgentId = await freeAgentOf(world, world.traveller);
  const token = await inviteTo(world, world.player);
  await disconnect(world);
  await expectRefused(world, () => place(world, freeAgentId, world.leagueOrganizer));
  const invite = await world.as(world.player).query(api.teamInvites.getByToken, { token });
  expect(JSON.stringify(invite)).not.toMatch(/disconnect/i);
});
