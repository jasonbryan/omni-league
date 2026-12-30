/// <reference types="vite/client" />
import { ConvexError } from 'convex/values';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import type { BilledFeeReason } from './lib/billedFees';
import { FORBIDDEN_CODE } from './lib/forbidden';
import { overdueBillsOf } from './lib/billingRestrictions';
import type { StripeInvoice } from './lib/platformBills';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import {
  ACCOUNT,
  DAY,
  deliver,
  OTHER_ACCOUNT,
  paymentWorld,
  stubPaymentEnv,
} from './paymentWorld.setup';
import type { StripeGateway } from './stripe/gateway';

type Moment = 'before' | 'after';

interface Stop {
  operation: string;
  /** Which call of the operation, from 1. */
  nth: number;
  moment: Moment;
}

/** What the gateway is asked, and the one call that fails: before Stripe sees it, or once its answer is lost. */
const stripe = vi.hoisted(() => ({
  sent: [] as { operation: string; args: unknown[] }[],
  stop: null as Stop | null,
  /** Changes what a retrieve answers, or does something before its answer is used. */
  onRetrieve: null as ((invoice: StripeInvoice) => StripeInvoice | Promise<StripeInvoice>) | null,
}));

vi.mock('./stripe/gateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./stripe/gateway')>();
  const watch =
    <Args extends unknown[], Answer>(
      operation: string,
      call: (...args: Args) => Promise<Answer>,
    ): ((...args: Args) => Promise<Answer>) =>
    async (...args) => {
      stripe.sent.push({ operation, args });
      const nth = stripe.sent.filter((each) => each.operation === operation).length;
      const stops = (moment: Moment) =>
        stripe.stop?.operation === operation &&
        stripe.stop.nth === nth &&
        stripe.stop.moment === moment;
      if (stops('before')) throw new Error('Stripe was not reached');
      const answer = await call(...args);
      if (stops('after')) throw new Error('The answer was lost');
      return answer;
    };
  return {
    ...actual,
    stripeGateway: (ctx: Parameters<typeof actual.stripeGateway>[0]): StripeGateway => {
      const gateway = actual.stripeGateway(ctx);
      const { invoices, invoiceItems } = gateway;
      return {
        accounts: gateway.accounts,
        accountLinks: gateway.accountLinks,
        checkout: gateway.checkout,
        invoices: {
          create: watch('invoices.create', (...args) => invoices.create(...args)),
          retrieve: watch('invoices.retrieve', async (...args) => {
            const invoice = await invoices.retrieve(...args);
            return stripe.onRetrieve === null ? invoice : stripe.onRetrieve(invoice);
          }),
          finalize: watch('invoices.finalize', (...args) => invoices.finalize(...args)),
        },
        invoiceItems: {
          create: watch('invoiceItems.create', (...args) => invoiceItems.create(...args)),
        },
      };
    },
  };
});

const RUN_AT = Date.parse('2030-06-01T06:07:00Z');
const PERIOD = '2030-05';

type NewGroup = Partial<
  Pick<Doc<'billedFeeGroups'>, 'organizationId' | 'tournamentId' | 'count'>
> & {
  reason?: BilledFeeReason;
  amountCents: number;
};

/** Organization A, with an active account and these fees waiting, at the time of the monthly run. */
async function billWorld(groups: readonly NewGroup[] = TWO_GROUPS) {
  const world = await paymentWorld();
  const { t } = world;
  vi.setSystemTime(RUN_AT);
  const addGroups = (added: readonly NewGroup[]) =>
    t.run(async (ctx) => {
      for (const { organizationId = world.a, reason = 'free_season', count = 1, ...group } of added)
        await ctx.db.insert('billedFeeGroups', {
          ...{ organizationId, reason, count, status: 'pending' },
          ...(group.tournamentId === undefined && { seasonId: world.season }),
          ...group,
          updatedAt: RUN_AT,
        });
    });
  await addGroups(groups);
  const settle = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  const bills = () => t.run((ctx) => ctx.db.query('platformBills').collect());
  return {
    ...world,
    addGroups,
    settle,
    bills,
    onlyBill: async () => {
      const rows = await bills();
      expect(rows).toHaveLength(1);
      return rows[0];
    },
    /** As the cron does. */
    runMonth: async () => {
      await t.mutation(internal.platformBills.closeBills, {});
      await settle();
    },
    runHour: async () => {
      await t.mutation(internal.platformBills.sendDraftBills, {});
      await settle();
    },
    close: (organizationId: Id<'organizations'> = world.a) =>
      t.mutation(internal.platformBills.closeBill, { organizationId, period: PERIOD }),
    send: (platformBillId: Id<'platformBills'>) =>
      t.action(internal.platformBills.sendBill, { platformBillId }),
    invoices: () => t.run((ctx) => ctx.db.query('testInvoices').collect()),
    groups: async () => (await world.billed()).groups,
    nextBill: () => world.as(world.admin).query(api.billing.nextBill, { organizationId: world.a }),
  };
}
type BillWorld = Awaited<ReturnType<typeof billWorld>>;

/** What an insert takes to make a second row like this one. */
function fieldsOf<Row extends { _id: string; _creationTime: number }>(
  row: Row,
): Omit<Row, '_id' | '_creationTime'> {
  const fields: Partial<Row> = { ...row };
  delete fields._id;
  delete fields._creationTime;
  return fields as Omit<Row, '_id' | '_creationTime'>;
}

const TWO_GROUPS: readonly NewGroup[] = [
  { reason: 'free_season', count: 2, amountCents: 400 },
  { reason: 'shortfall', amountCents: 200 },
];
const DESCRIPTIONS = [
  'Coed 4s · Summer 2030 · Free season: 2 players',
  "Coed 4s · Summer 2030 · Fee a payment couldn't fully carry: 1 payment",
];

/** Deployments that send no platform bill. */
const UNBILLED = [
  { state: 'no Stripe key', variables: { IS_TEST: undefined } },
  {
    state: 'simulated payments',
    variables: {
      IS_TEST: undefined,
      SITE_URL: STAGING_ORIGIN,
      PREVIEW_ORIGIN_PATTERN,
      AUTH_EMAIL_DISABLED: 'true',
    },
  },
];

const sentOf = (operation: string) =>
  stripe.sent.filter((each) => each.operation === operation).map(({ args }) => args);

/** One open bill for both groups, one invoice with one item each, and nothing sent twice under another key or with other parameters. */
async function expectBilledOnce(world: BillWorld) {
  const bill = await world.onlyBill();
  expect(bill).toMatchObject({ period: PERIOD, amountCents: 600, status: 'open' });
  const invoices = await world.invoices();
  expect(invoices).toHaveLength(1);
  expect(invoices[0]).toMatchObject({ invoiceId: bill.stripeInvoiceId, status: 'open' });
  expect(invoices[0].items.map(({ description }) => description)).toEqual(DESCRIPTIONS);
  const groups = await world.groups();
  expect(groups.map(({ stripeInvoiceItemId }) => stripeInvoiceItemId)).toEqual(
    invoices[0].items.map(({ itemId }) => itemId),
  );
  for (const { status, platformBillId } of groups) {
    expect([status, platformBillId]).toEqual(['invoiced', bill._id]);
  }
  for (const operation of ['invoices.create', 'invoiceItems.create', 'invoices.finalize']) {
    const distinct = new Set(sentOf(operation).map((args) => JSON.stringify(args)));
    expect(distinct.size, operation).toBe(operation === 'invoiceItems.create' ? 2 : 1);
  }
}

let errors: string[];

beforeEach(() => {
  vi.useFakeTimers({ now: RUN_AT });
  stubPaymentEnv();
  stripe.sent = [];
  stripe.stop = null;
  stripe.onRetrieve = null;
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((message: unknown) => {
    errors.push(String(message));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('the monthly run', () => {
  test('sends one invoice with one item per group, finalizes it, and opens the bill', async () => {
    const world = await billWorld();

    await world.runMonth();

    const bill = await world.onlyBill();
    const [first, second] = await world.groups();
    const account = ACCOUNT;
    expect(await world.calls()).toEqual([
      { operation: 'invoices.create', account, idempotencyKey: `invoice:${bill._id}` },
      {
        operation: 'invoiceItems.create',
        account,
        idempotencyKey: `invoice-item:${first._id}`,
        amount: 400,
      },
      {
        operation: 'invoiceItems.create',
        account,
        idempotencyKey: `invoice-item:${second._id}`,
        amount: 200,
      },
      { operation: 'invoices.retrieve', account, amount: 600 },
      {
        operation: 'invoices.finalize',
        account,
        idempotencyKey: `invoice-finalize:${bill._id}`,
        amount: 600,
      },
    ]);
    const stripeInvoiceId = `in_fake_${bill._id}`;
    expect(bill).toMatchObject({
      organizationId: world.a,
      period: PERIOD,
      stripeAccountId: ACCOUNT,
      amountCents: 600,
      status: 'open',
      openedAt: expect.closeTo(RUN_AT, -2) as number,
      stripeInvoiceId,
      hostedInvoiceUrl: `https://invoice.example.test/${stripeInvoiceId}`,
      dueAt: RUN_AT + 14 * DAY,
    });
    await expectBilledOnce(world);
    expect(errors).toEqual([]);
  });

  test('a January run closes December of the year before', async () => {
    const world = await billWorld();
    vi.setSystemTime(Date.parse('2031-01-01T06:07:00Z'));
    await world.runMonth();
    expect((await world.onlyBill()).period).toBe('2030-12');
  });

  test('bills each organization its own fees, on its own account, past the first page', async () => {
    const world = await billWorld();
    await world.t.run(async (ctx) => {
      const organization = (await ctx.db.get('organizations', world.b))!;
      const fields = fieldsOf(organization);
      const connected = await ctx.db.query('connectedAccounts').first();
      const account = fieldsOf(connected!);
      for (let index = 0; index < 100; index++) {
        const organizationId = await ctx.db.insert('organizations', {
          ...fields,
          slug: `org-${index}`,
        });
        const stripeAccountId = `acct_${index}`;
        await ctx.db.insert('connectedAccounts', { ...account, organizationId, stripeAccountId });
        if (index === 99) {
          await ctx.db.insert('billedFeeGroups', {
            organizationId,
            seasonId: world.season,
            reason: 'offline',
            count: 1,
            amountCents: 900,
            status: 'pending',
            updatedAt: RUN_AT,
          });
        }
      }
    });
    await world.addGroups([{ organizationId: world.b, amountCents: 1_000 }]);

    await world.runMonth();

    const bills = await world.bills();
    expect(
      bills.map(({ stripeAccountId, amountCents, status }) => [
        stripeAccountId,
        amountCents,
        status,
      ]),
    ).toEqual(
      expect.arrayContaining([
        [ACCOUNT, 600, 'open'],
        [OTHER_ACCOUNT, 1_000, 'open'],
        ['acct_99', 900, 'open'],
      ]),
    );
    expect(bills).toHaveLength(3);
    for (const { organizationId, platformBillId } of await world.groups()) {
      const bill = bills.find(({ _id }) => _id === platformBillId);
      expect(bill?.organizationId).toBe(organizationId);
    }
  });

  test('names a tournament by its own name, beside a season, on the item and on the next bill', async () => {
    const world = await billWorld([]);
    await world.addGroups([
      { tournamentId: world.second, reason: 'shortfall', amountCents: 300 },
      { tournamentId: world.gulf, reason: 'free_season', count: 2, amountCents: 400 },
      { reason: 'offline', amountCents: 300 },
    ]);
    expect(
      (await world.nextBill()).groups.map((group) => [
        group.leagueName,
        group.seasonName,
        group.tournamentName,
      ]),
    ).toEqual([
      ['Coed 4s', 'Summer 2030', undefined],
      ['Org A', 'Gulf Coast Beach Open', 'Gulf Coast Beach Open'],
      ['Org A', 'Second Open', 'Second Open'],
    ]);

    await world.close();

    expect((await world.groups()).map(({ itemDescription }) => itemDescription)).toEqual([
      "Second Open · Fee a payment couldn't fully carry: 1 payment",
      'Gulf Coast Beach Open · Free tournament: 2 players',
      'Coed 4s · Summer 2030 · Marked paid offline: 1 payment',
    ]);
  });

  test('leaves out the name of a tournament that is gone, and still bills its fee', async () => {
    const world = await billWorld([]);
    await world.addGroups([{ tournamentId: world.gulf, reason: 'shortfall', amountCents: 500 }]);
    await world.t.run((ctx) => ctx.db.delete('tournaments', world.gulf));
    await world.close();
    expect((await world.groups()).map(({ itemDescription }) => itemDescription)).toEqual([
      "Fee a payment couldn't fully carry: 1 payment",
    ]);
  });

  test('run again in the same month, it adds no bill, invoice, or item', async () => {
    const world = await billWorld();
    await world.runMonth();
    const calls = await world.calls();

    await world.addGroups([{ amountCents: 5_000 }]);
    await world.runMonth();
    await world.runHour();

    expect(await world.calls()).toEqual(calls);
    expect(await world.bills()).toHaveLength(1);
    expect(await world.invoices()).toHaveLength(1);
  });

  test('two closes at once make one bill, and two sends at once make one invoice', async () => {
    const world = await billWorld();
    await Promise.all([world.close(), world.close()]);
    const bill = await world.onlyBill();
    expect(bill.status).toBe('draft');

    await Promise.all([world.send(bill._id), world.send(bill._id)]);
    await world.settle();

    expect(sentOf('invoices.create').length).toBeGreaterThan(1);
    await expectBilledOnce(world);
  });

  test('a fee billed after the close waits in a new group for the next bill', async () => {
    const world = await billWorld();
    await world.close();
    await world.t.run((ctx) =>
      ctx.db.patch('seasons', world.season, { teamPriceCents: undefined }),
    );
    await world.join(world.player);
    await world.settle();

    const bill = await world.onlyBill();
    const added = (await world.groups()).filter(({ status }) => status === 'pending');
    expect(added).toMatchObject([{ reason: 'free_season' }]);
    expect(added[0].platformBillId).toBeUndefined();
    const { fees } = await world.billed();
    expect(fees.map(({ groupId }) => groupId)).toEqual(fees.map(() => added[0]._id));
    expect(await world.nextBill()).toMatchObject({
      groups: [{ reason: 'free_season', amountCents: added[0].amountCents }],
      totalCents: added[0].amountCents,
    });
    expect(bill.amountCents).toBe(600);
    expect((await world.invoices())[0].items).toHaveLength(2);

    vi.setSystemTime(Date.parse('2030-07-01T06:07:00Z'));
    await world.runMonth();
    expect((await world.bills()).map(({ period, amountCents }) => [period, amountCents])).toEqual([
      ['2030-05', 600],
      ['2030-06', added[0].amountCents],
    ]);
  });

  test('a total under 50 cents waits, and is billed once more fees bring it to 50', async () => {
    const world = await billWorld([{ amountCents: 40 }]);
    await world.runMonth();
    expect(await world.bills()).toEqual([]);
    expect(await world.groups()).toMatchObject([{ status: 'pending', amountCents: 40 }]);

    await world.addGroups([{ reason: 'offline', amountCents: 9 }]);
    await world.runMonth();
    expect(await world.bills()).toEqual([]);

    await world.addGroups([{ reason: 'shortfall', amountCents: 1 }]);
    vi.setSystemTime(Date.parse('2030-07-01T06:07:00Z'));
    await world.runMonth();
    expect(await world.onlyBill()).toMatchObject({ amountCents: 50, status: 'open' });
    expect(await world.calls()).not.toEqual([]);
  });

  test.each(['missing', 'creating', 'onboarding'] as const)(
    'an account that is %s keeps its fees waiting until Stripe has let it take payments',
    async (status) => {
      const world = await billWorld();
      const account = await world.t.run(async (ctx) => {
        const row = (await ctx.db
          .query('connectedAccounts')
          .withIndex('by_organizationId', (q) => q.eq('organizationId', world.a))
          .unique())!;
        if (status === 'missing') await ctx.db.delete('connectedAccounts', row._id);
        else {
          await ctx.db.patch('connectedAccounts', row._id, {
            status,
            ...(status === 'creating' && { stripeAccountId: undefined }),
          });
        }
        return row;
      });
      const before = await world.groups();

      await world.runMonth();
      await world.close();
      await world.settle();

      expect(await world.bills()).toEqual([]);
      expect(await world.groups()).toEqual(before);
      expect(await world.calls()).toEqual([]);

      await world.t.run(async (ctx) => {
        const fields = fieldsOf(account);
        if (status === 'missing') await ctx.db.insert('connectedAccounts', fields);
        else {
          const restricted = { ...fields, status: 'restricted' as const };
          await ctx.db.replace('connectedAccounts', account._id, restricted);
        }
      });
      await world.runMonth();
      await expectBilledOnce(world);
    },
  );

  test('puts the 250 oldest groups on the bill and leaves the next for the month after', async () => {
    const world = await billWorld(
      Array.from({ length: 251 }, (_, index) => ({ amountCents: 100 + index })),
    );

    await world.runMonth();

    const oldest = Array.from({ length: 250 }, (_, index) => 100 + index);
    const total = oldest.reduce((sum, cents) => sum + cents, 0);
    expect(await world.onlyBill()).toMatchObject({ amountCents: total, status: 'open' });
    const groups = await world.groups();
    expect(groups.filter(({ status }) => status === 'invoiced')).toHaveLength(250);
    expect(groups.filter(({ status }) => status === 'pending')).toMatchObject([
      { amountCents: 350 },
    ]);
    expect((await world.invoices())[0].items.map(({ amountCents }) => amountCents)).toEqual(oldest);
  });

  test.each(UNBILLED)(
    'with $state, closes no group and asks Stripe for nothing',
    async ({ variables }) => {
      const world = await billWorld();
      await world.close();
      const before = { bills: await world.bills(), groups: await world.groups() };
      await world.addGroups([{ organizationId: world.b, amountCents: 700 }]);
      const waiting = await world.groups();
      for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);

      await world.runMonth();
      await world.close(world.b);
      await world.runHour();
      await world.send(before.bills[0]._id);

      expect(await world.bills()).toEqual(before.bills);
      expect(await world.groups()).toEqual(waiting);
      expect(stripe.sent).toEqual([]);
      expect(errors).toEqual([]);
    },
  );
});

describe('the hourly check of unpaid bills', () => {
  /** A bill of $12.00, opened 15 days ago and due yesterday. */
  async function dueWorld(fields: Partial<Doc<'platformBills'>> = {}) {
    const world = await billWorld([{ amountCents: 1_200 }]);
    await world.runMonth();
    vi.setSystemTime(RUN_AT + 15 * DAY);
    stripe.sent = [];
    const { _id: platformBillId } = await world.onlyBill();
    const patchBill = (patch: Partial<Doc<'platformBills'>>) =>
      world.t.run((ctx) => ctx.db.patch('platformBills', platformBillId, patch));
    await patchBill(fields);
    return {
      ...world,
      patchBill,
      patchInvoice: async (patch: Partial<Doc<'testInvoices'>>) => {
        const [{ _id }] = await world.invoices();
        await world.t.run((ctx) => ctx.db.patch('testInvoices', _id, patch));
      },
      /** As the cron does. */
      check: async () => {
        await world.t.mutation(internal.platformBills.checkUnpaidBills, {});
        await world.settle();
      },
      checkOne: () => world.t.action(internal.platformBills.checkUnpaidBill, { platformBillId }),
      sendEvent: async (type: 'paid' | 'finalized') => {
        const { stripeInvoiceId, stripeAccountId, amountCents } = await world.onlyBill();
        const object = {
          ...{ id: stripeInvoiceId, object: 'invoice', customer_account: stripeAccountId },
          ...{ currency: 'usd', total: amountCents, hosted_invoice_url: null, due_date: null },
        };
        const { text } = await deliver(
          world,
          {
            ...{ id: `evt_${type}`, object: 'event', livemode: false, type: `invoice.${type}` },
            ...{ created: RUN_AT / 1000, data: { object } },
          },
          { route: 'platform' },
        );
        return text;
      },
    };
  }

  test('marks a bill past due when Stripe says it is open, and then renews only its link and due date', async () => {
    const world = await dueWorld();
    const before = await world.onlyBill();

    await world.check();

    const marked = await world.onlyBill();
    expect(marked).toEqual({ ...before, status: 'past_due' });

    const hostedInvoiceUrl = 'https://invoice.example.test/renewed';
    const dueAt = before.dueAt! + DAY;
    stripe.onRetrieve = (invoice) => ({ ...invoice, hostedInvoiceUrl, dueAt });
    await world.check();

    expect(await world.onlyBill()).toEqual({ ...marked, hostedInvoiceUrl, dueAt });
    expect(sentOf('invoices.retrieve')).toEqual([
      [before.stripeInvoiceId],
      [before.stripeInvoiceId],
    ]);
    expect(errors).toEqual([]);
  });

  test.each(
    (['open', 'past_due'] as const).flatMap((before) =>
      (['paid', 'void', 'uncollectible'] as const).map((status) => ({ before, status })),
    ),
  )(
    'makes a bill that is $before $status when Stripe says so and the event was lost',
    async ({ before, status }) => {
      const world = await dueWorld({ status: before });
      await world.patchInvoice({ status });
      const applied = vi.fn<(status: string) => void>();
      stripe.onRetrieve = async (invoice) => {
        applied((await world.onlyBill()).status);
        return invoice;
      };

      await world.check();

      expect(applied.mock.calls).toEqual([[before]]);
      expect((await world.onlyBill()).status).toBe(status);
      expect(errors).toEqual([]);
    },
  );

  test('makes an uncollectible bill paid when the event was lost', async () => {
    const world = await dueWorld({ status: 'uncollectible' });
    await world.patchInvoice({ status: 'paid' });
    await world.check();
    expect((await world.onlyBill()).status).toBe('paid');
  });

  test('changes nothing when Stripe fails, logs it once, and tries again the next hour', async () => {
    const world = await dueWorld();
    const before = await world.onlyBill();
    stripe.stop = { operation: 'invoices.retrieve', nth: 1, moment: 'before' };

    await world.check();
    expect(await world.onlyBill()).toEqual(before);
    expect(errors).toEqual([`Platform bill ${before._id} was not checked: Error`]);

    await world.check();
    expect((await world.onlyBill()).status).toBe('past_due');
    expect(errors).toHaveLength(1);
  });

  test.each([
    { what: 'account', answer: { stripeAccountId: OTHER_ACCOUNT } },
    { what: 'currency', answer: { currency: 'cad' } },
    { what: 'total', answer: { total: 1_201 } },
    { what: 'id', answer: { id: 'in_other' } },
    { what: 'status the system does not know', answer: { status: null } },
  ])(
    'changes nothing when Stripe answers with another $what, and logs it once',
    async ({ answer }) => {
      const world = await dueWorld();
      const before = await world.onlyBill();
      for (const status of ['open', 'paid'] as const) {
        stripe.onRetrieve = (invoice) => ({ ...invoice, status, ...answer });
        errors = [];
        await world.check();
        expect(await world.onlyBill()).toEqual(before);
        expect(errors).toEqual([
          `Platform bill ${before._id} was not checked: Stripe's answer does not match it`,
        ]);
      }
    },
  );

  test('leaves a bill paid when invoice.paid arrives after Stripe answered that it is open', async () => {
    const world = await dueWorld();
    stripe.onRetrieve = async (invoice) => {
      expect(await world.sendEvent('paid')).toBe('applied');
      return invoice;
    };
    await world.check();
    expect(sentOf('invoices.retrieve')).toHaveLength(1);
    expect((await world.onlyBill()).status).toBe('paid');
  });

  const NOW_DUE = RUN_AT + 15 * DAY;
  test.each([
    { why: 'a bank payment is processing', invoice: { paymentProcessing: true } },
    { why: 'Stripe’s answer holds no payments', invoice: { paymentProcessing: null } },
    { why: 'Stripe has its invoice as a draft', invoice: { status: 'draft' as const } },
    { why: 'its due date is later today', bill: { dueAt: NOW_DUE + 60 * 60_000 } },
    { why: 'it was opened 13 days ago', bill: { openedAt: NOW_DUE - 13 * DAY } },
  ])('keeps a bill open while $why', async ({ invoice, bill = {} }) => {
    const world = await dueWorld(bill);
    if (invoice) await world.patchInvoice(invoice);
    if ('dueAt' in bill) stripe.onRetrieve = (answer) => ({ ...answer, dueAt: bill.dueAt! });

    await world.check();
    await world.checkOne();

    expect(sentOf('invoices.retrieve')).not.toEqual([]);
    expect((await world.onlyBill()).status).toBe('open');
    expect(errors).toEqual([]);
  });

  test('marks a bill once its bank payment has failed, and one with no opening time', async () => {
    const world = await dueWorld({ openedAt: undefined });
    await world.patchInvoice({ paymentProcessing: true });
    await world.check();
    expect((await world.onlyBill()).status).toBe('open');
    await world.patchInvoice({ paymentProcessing: false });
    await world.check();
    expect((await world.onlyBill()).status).toBe('past_due');
  });

  test('keeps a past-due bill past due while a later bank payment is processing', async () => {
    const world = await dueWorld({ status: 'past_due' });
    await world.patchInvoice({ paymentProcessing: true });
    await world.check();
    expect((await world.onlyBill()).status).toBe('past_due');
  });

  test('asks Stripe once an hour about each unpaid bill, past the first page, and about no other', async () => {
    const world = await dueWorld();
    const { hostedInvoiceUrl, ...bill } = fieldsOf(await world.onlyBill());
    const asked: string[] = [];
    await world.t.run(async (ctx) => {
      const insert = async (
        count: number,
        status: Doc<'platformBills'>['status'],
        fields: Partial<Doc<'platformBills'>> = {},
      ) => {
        for (let index = 0; index < count; index++) {
          const stripeInvoiceId = `in_${status}_${JSON.stringify(fields)}_${index}`;
          await ctx.db.insert('platformBills', { ...bill, status, stripeInvoiceId, ...fields });
          if (fields.dueAt === undefined && !['draft', 'paid', 'void'].includes(status)) {
            asked.push(stripeInvoiceId);
          }
        }
      };
      await insert(101, 'past_due');
      await insert(101, 'uncollectible');
      await insert(100, 'open');
      await insert(3, 'open', { dueAt: NOW_DUE + DAY });
      await insert(3, 'draft');
      await insert(3, 'paid');
      await insert(3, 'void');
    });
    expect(hostedInvoiceUrl).toBeDefined();

    await world.check();

    const sent = sentOf('invoices.retrieve').map(([stripeInvoiceId]) => stripeInvoiceId as string);
    expect(sent.sort()).toEqual([...asked, bill.stripeInvoiceId!].sort());
  });

  test('asks Stripe about an uncollectible bill until the owner clears it, and never after', async () => {
    const world = await dueWorld({ status: 'uncollectible' });
    await world.check();
    expect(sentOf('invoices.retrieve')).toHaveLength(1);

    const { _id: platformBillId } = await world.onlyBill();
    await world.t.mutation(internal.billing.clearRestriction, { platformBillId });
    await world.check();
    await world.checkOne();

    expect(sentOf('invoices.retrieve')).toHaveLength(1);
    expect((await world.onlyBill()).status).toBe('uncollectible');
  });

  test.each(UNBILLED)('with $state, asks Stripe for nothing', async ({ variables }) => {
    const world = await dueWorld();
    const before = await world.onlyBill();
    const scheduled = () =>
      world.t.run((ctx) => ctx.db.system.query('_scheduled_functions').collect());
    const earlier = await scheduled();
    for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);

    await world.check();
    expect(await scheduled()).toHaveLength(earlier.length);
    await world.checkOne();

    expect(stripe.sent).toEqual([]);
    expect(await world.onlyBill()).toEqual(before);
    expect(errors).toEqual([]);
  });

  test('the next monthly bill has none of a voided bill’s fees', async () => {
    const world = await dueWorld();
    await world.patchInvoice({ status: 'void' });
    await world.check();
    await world.addGroups([{ reason: 'offline', amountCents: 700 }]);
    vi.setSystemTime(Date.parse('2030-07-01T06:07:00Z'));

    await world.runMonth();

    expect((await world.bills()).map(({ status, amountCents }) => [status, amountCents])).toEqual([
      ['void', 1_200],
      ['open', 700],
    ]);
    const [, next] = await world.invoices();
    expect(next.items.map(({ amountCents }) => amountCents)).toEqual([700]);
  });

  test('gives an owner the past-due bill, as an open one that is past due, with its new link, and an admin the same without a link', async () => {
    const world = await dueWorld();
    const read = async (who = world.owner) => {
      const [bill] = await world
        .as(who)
        .query(api.billing.platformBills, { organizationId: world.a });
      const context = await world
        .as(who)
        .query(api.organizations.getAdminContext, { slug: 'org-a' });
      return { bill, overdue: context?.overdueBills };
    };
    const { _id: platformBillId, dueAt } = await world.onlyBill();
    expect((await read()).bill).not.toHaveProperty('pastDue');
    expect((await read()).overdue).toBeUndefined();

    for (const link of ['first', 'renewed']) {
      const hostedInvoiceUrl = `https://invoice.example.test/${link}`;
      stripe.onRetrieve = (invoice) => ({ ...invoice, hostedInvoiceUrl });
      await world.check();
      expect(await read()).toEqual({
        bill: {
          ...{ period: PERIOD, amountCents: 1_200, status: 'open', pastDue: true },
          ...{ platformBillId, dueAt, hostedInvoiceUrl },
        },
        overdue: { count: 1, amountCents: 1_200, hostedInvoiceUrl },
      });
      expect(await read(world.admin)).toEqual({
        bill: {
          ...{ period: PERIOD, amountCents: 1_200, status: 'open', pastDue: true },
          ...{ platformBillId, dueAt, hostedInvoiceUrl: null },
        },
        overdue: { count: 1, amountCents: 1_200 },
      });
    }
  });

  test('counts every past-due and uncollectible bill of the organization, oldest first', async () => {
    const world = await dueWorld({ status: 'uncollectible', hostedInvoiceUrl: undefined });
    const bill = fieldsOf(await world.onlyBill());
    await world.t.run(async (ctx) => {
      for (const [period, status] of [
        ['2030-04', 'past_due'],
        ['2030-01', 'paid'],
        ['2030-02', 'void'],
        ['2030-03', 'uncollectible'],
        ['2030-06', 'open'],
        ['2030-07', 'draft'],
      ] as const) {
        const hostedInvoiceUrl = `https://invoice.example.test/${period}`;
        await ctx.db.insert('platformBills', { ...bill, period, status, hostedInvoiceUrl });
      }
      const foreign = { ...bill, organizationId: world.b, status: 'past_due' as const };
      await ctx.db.insert('platformBills', { ...foreign, period: '2029-12' });
    });

    const overdue = await world.t.run((ctx) => overdueBillsOf(ctx, world.a));
    expect(overdue.map(({ period, status }) => [period, status])).toEqual([
      ['2030-03', 'uncollectible'],
      ['2030-04', 'past_due'],
      [PERIOD, 'uncollectible'],
    ]);
    const context = (who: Parameters<BillWorld['as']>[0], slug: string) =>
      world.as(who).query(api.organizations.getAdminContext, { slug });
    expect((await context(world.owner, 'org-a'))?.overdueBills).toEqual({
      count: 3,
      amountCents: 3_600,
      hostedInvoiceUrl: 'https://invoice.example.test/2030-03',
    });
    expect((await context(world.admin, 'org-a'))?.overdueBills).toEqual({
      count: 3,
      amountCents: 3_600,
    });
    expect((await context(world.foreignAdmin, 'org-b'))?.overdueBills).toEqual({
      count: 1,
      amountCents: 1_200,
    });
  });

  test('tells nobody but the organization’s own admins of a past-due bill', async () => {
    const world = await dueWorld();
    await world.check();
    const callers = [
      ...[world.leagueOrganizer, world.assignedOrganizer, world.foreignAdmin],
      ...[world.captain, world.stranger],
    ].map((who) => world.as(who));
    for (const caller of [...callers, world.t]) {
      for (const attempt of [
        caller.query(api.organizations.getAdminContext, { slug: 'org-a' }),
        caller.query(api.billing.platformBills, { organizationId: world.a }),
      ]) {
        const error = await attempt.then(
          () => null,
          (refusal: unknown) => refusal,
        );
        expect(error).toBeInstanceOf(ConvexError);
        expect((error as ConvexError<{ code: string }>).data).toEqual({ code: FORBIDDEN_CODE });
      }
    }
  });
});

const STOPS: Stop[] = [
  { operation: 'invoices.create', nth: 1 },
  { operation: 'invoiceItems.create', nth: 1 },
  { operation: 'invoiceItems.create', nth: 2 },
  { operation: 'invoices.retrieve', nth: 1 },
  { operation: 'invoices.finalize', nth: 1 },
].flatMap((call) => (['before', 'after'] as const).map((moment) => ({ ...call, moment })));

describe('a send that stops', () => {
  test.each(STOPS)(
    '$moment call $nth of $operation, starts again with the same keys and parameters, also after a rename',
    async (stop) => {
      const world = await billWorld();
      stripe.stop = stop;
      await world.runMonth();
      const stopped = await world.onlyBill();
      expect(stopped.status).toBe('draft');
      expect(errors).toEqual([`Platform bill ${stopped._id} was not sent: Error`]);

      await world.t.run(async (ctx) => {
        const season = (await ctx.db.get('seasons', world.season))!;
        await ctx.db.patch('seasons', season._id, { name: 'Renamed season' });
        await ctx.db.patch('leagues', season.leagueId, { name: 'Renamed league' });
      });
      vi.advanceTimersByTime(41 * 60_000);
      await world.runHour();

      await expectBilledOnce(world);
      expect(errors).toHaveLength(1);
    },
  );

  test.each([
    {
      after: 'its invoice id was stored',
      stop: { operation: 'invoiceItems.create', nth: 1, moment: 'before' },
      sentOnce: 'invoices.create',
    },
    {
      after: 'Stripe finalized the invoice',
      stop: { operation: 'invoices.finalize', nth: 1, moment: 'after' },
      sentOnce: 'invoices.finalize',
    },
  ] as const)(
    'after $after does not ask for that again, even once Stripe has forgotten the key',
    async ({ stop, sentOnce }) => {
      const world = await billWorld();
      stripe.stop = stop;
      await world.runMonth();
      vi.advanceTimersByTime(25 * 60 * 60_000);
      await world.runHour();

      await expectBilledOnce(world);
      expect(sentOf(sentOnce)).toHaveLength(1);
    },
  );

  test('and leaves two runs with an invoice each keeps the first one for both', async () => {
    const world = await billWorld();
    await world.close();
    const { _id: platformBillId } = await world.onlyBill();
    const store = (stripeInvoiceId: string) =>
      world.t.mutation(internal.platformBills.storeInvoice, { platformBillId, stripeInvoiceId });

    expect(await store('in_first')).toBe('in_first');
    expect(await store('in_second')).toBe('in_first');
    expect((await world.onlyBill()).stripeInvoiceId).toBe('in_first');
  });

  test('and whose key Stripe has forgotten makes a new draft, and finalizes only that one', async () => {
    const world = await billWorld();
    stripe.stop = { operation: 'invoices.create', nth: 1, moment: 'after' };
    await world.runMonth();
    vi.advanceTimersByTime(25 * 60 * 60_000);
    await world.runHour();

    const bill = await world.onlyBill();
    expect(bill).toMatchObject({ status: 'open', stripeInvoiceId: `in_fake_${bill._id}_2` });
    expect((await world.invoices()).map(({ status, items }) => [status, items.length])).toEqual([
      ['draft', 0],
      ['open', 2],
    ]);
  });

  test('and leaves one item too many is not finalized until the extra item is deleted', async () => {
    const world = await billWorld();
    stripe.stop = { operation: 'invoiceItems.create', nth: 2, moment: 'after' };
    await world.runMonth();
    vi.advanceTimersByTime(25 * 60 * 60_000);
    await world.runHour();
    await world.runHour();

    const bill = await world.onlyBill();
    const mismatch = `Platform bill ${bill._id} does not match Stripe invoice ${bill.stripeInvoiceId}, which was not finalized or applied`;
    expect(bill.status).toBe('draft');
    expect(errors.slice(1)).toEqual([mismatch, mismatch]);
    expect(sentOf('invoices.finalize')).toEqual([]);
    const [invoice] = await world.invoices();
    expect(invoice.items).toHaveLength(3);

    await world.t.run((ctx) =>
      ctx.db.patch('testInvoices', invoice._id, { items: invoice.items.slice(0, 2) }),
    );
    await world.runHour();

    expect(await world.onlyBill()).toMatchObject({ status: 'open', amountCents: 600 });
    expect(sentOf('invoices.finalize')).toHaveLength(1);
  });

  test('is not applied when the finalized invoice has another total', async () => {
    const world = await billWorld();
    stripe.stop = { operation: 'invoices.finalize', nth: 1, moment: 'after' };
    await world.runMonth();
    const [invoice] = await world.invoices();
    await world.t.run((ctx) =>
      ctx.db.patch('testInvoices', invoice._id, { items: invoice.items.slice(0, 1) }),
    );
    await world.runHour();

    expect((await world.onlyBill()).status).toBe('draft');
    expect(sentOf('invoices.finalize')).toHaveLength(1);
    expect(errors.at(-1)).toContain('does not match Stripe invoice');
  });
});

describe('billing.platformBills', () => {
  const query = (world: BillWorld, who: Parameters<BillWorld['as']>[0], organizationId = world.a) =>
    world.as(who).query(api.billing.platformBills, { organizationId });

  const refusal = (attempt: Promise<unknown>) =>
    attempt.then(
      () => 'answered',
      (error: unknown) =>
        error instanceof ConvexError ? (error.data as { code: string }).code : String(error),
    );

  test('gives the bills, newest first, with the due date of an open one only, and its link to an owner only', async () => {
    const world = await billWorld();
    await world.runMonth();
    const { dueAt, hostedInvoiceUrl, ...open } = await world.onlyBill();
    const others = ['draft', 'paid', 'void', 'uncollectible'] as const;
    const [draft, paid, voided, uncollectible] = await world.t.run((ctx) => {
      const fields = fieldsOf(open);
      return Promise.all(
        others.map((status, index) =>
          ctx.db.insert('platformBills', {
            ...fields,
            ...{ status, dueAt, hostedInvoiceUrl, period: `2030-0${index + 6}` },
          }),
        ),
      );
    });

    const closed = { amountCents: 600, dueAt: null, hostedInvoiceUrl: null };
    const shownTo = (link: string | null) => [
      { ...closed, platformBillId: uncollectible, period: '2030-09', status: 'uncollectible' },
      { ...closed, platformBillId: voided, period: '2030-08', status: 'void' },
      { ...closed, platformBillId: paid, period: '2030-07', status: 'paid' },
      { ...closed, platformBillId: draft, period: '2030-06', status: 'draft' },
      {
        ...{ platformBillId: open._id, period: PERIOD, amountCents: 600, status: 'open' },
        ...{ dueAt, hostedInvoiceUrl: link },
      },
    ];
    expect(hostedInvoiceUrl).toBeDefined();
    expect(await query(world, world.owner)).toEqual(shownTo(hostedInvoiceUrl!));
    expect(await query(world, world.admin)).toEqual(shownTo(null));
    expect(await query(world, world.foreignAdmin, world.b)).toEqual([]);
  });

  test('stops at the newest 24', async () => {
    const world = await billWorld();
    await world.t.run(async (ctx) => {
      for (let month = 0; month < 26; month++) {
        const period = new Date(Date.UTC(2028, month, 1)).toISOString().slice(0, 7);
        await ctx.db.insert('platformBills', {
          ...{ organizationId: world.a, period, stripeAccountId: ACCOUNT },
          ...{ amountCents: 600, status: 'paid' },
        });
      }
    });
    const periods = (await query(world, world.admin)).map(({ period }) => period);
    expect(periods).toHaveLength(24);
    expect([periods[0], periods[23]]).toEqual(['2030-02', '2028-03']);
  });

  test('refuses everyone but the organization’s own admins', async () => {
    const world = await billWorld();
    for (const who of [
      world.leagueOrganizer,
      world.assignedOrganizer,
      world.foreignAdmin,
      world.captain,
      world.stranger,
    ]) {
      expect(await refusal(query(world, who)), who.name).toBe(FORBIDDEN_CODE);
    }
    expect(
      await refusal(world.t.query(api.billing.platformBills, { organizationId: world.a })),
      'a signed-out caller',
    ).toBe(FORBIDDEN_CODE);
  });
});
