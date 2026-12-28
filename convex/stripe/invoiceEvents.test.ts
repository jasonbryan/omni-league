/// <reference types="vite/client" />
import type Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Doc } from '../_generated/dataModel';
import {
  ACCOUNT,
  CONNECT_SECRET,
  DAY,
  deliver,
  NOW,
  OTHER_ACCOUNT,
  paymentWorld,
  stubPaymentEnv,
} from '../paymentWorld.setup';

const INVOICE = 'in_1';
const LINK = 'https://invoice.example.test/in_1';
const DUE_AT = NOW + 14 * DAY;

type InvoiceFields = Partial<
  Pick<
    Stripe.Invoice,
    'id' | 'customer_account' | 'currency' | 'total' | 'hosted_invoice_url' | 'due_date' | 'status'
  >
>;

let sequence = 0;

function invoiceEvent(
  type: string,
  invoice: InvoiceFields = {},
  event: { id?: string; livemode?: boolean; account?: string } = {},
) {
  sequence += 1;
  const object = {
    id: INVOICE,
    object: 'invoice',
    customer: 'cus_1',
    customer_account: ACCOUNT,
    currency: 'usd',
    total: 600,
    status: 'open',
    hosted_invoice_url: LINK,
    due_date: DUE_AT / 1000,
    metadata: {},
    ...invoice,
  } satisfies Partial<Stripe.Invoice>;
  return {
    id: `evt_invoice_${sequence}`,
    object: 'event',
    livemode: false,
    type: `invoice.${type}`,
    created: NOW / 1000,
    ...event,
    data: { object },
  };
}

/** Organization A's bill for $6.00, whose invoice Stripe has as `in_1`. */
async function billWorld(fields: Partial<Doc<'platformBills'>> = {}) {
  const world = await paymentWorld();
  const platformBillId = await world.t.run((ctx) =>
    ctx.db.insert('platformBills', {
      organizationId: world.a,
      period: '2030-04',
      stripeAccountId: ACCOUNT,
      amountCents: 600,
      status: 'draft',
      stripeInvoiceId: INVOICE,
      ...fields,
    }),
  );
  const send = async (
    type: string,
    invoice?: InvoiceFields,
    options?: Parameters<typeof invoiceEvent>[2],
  ) => (await deliver(world, invoiceEvent(type, invoice, options), { route: 'platform' })).text;
  return {
    ...world,
    send,
    bill: () => world.t.run(async (ctx) => (await ctx.db.get('platformBills', platformBillId))!),
  };
}

const OPEN = { status: 'open', hostedInvoiceUrl: LINK, dueAt: DUE_AT } as const;
const PAST_DUE = { ...OPEN, status: 'past_due' } as const;

let warnings: string[];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  warnings = [];
  vi.spyOn(console, 'warn').mockImplementation((message: unknown) => {
    if (String(message).startsWith('Stripe event')) warnings.push(String(message));
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('an invoice event', () => {
  test('invoice.finalized opens the bill with its link and due date', async () => {
    const world = await billWorld();
    expect(await world.send('finalized')).toBe('applied');
    expect(await world.bill()).toMatchObject({
      ...OPEN,
      openedAt: expect.closeTo(NOW, -2) as number,
    });
    expect(warnings).toEqual([]);
  });

  test('invoice.finalized again keeps the time the bill opened', async () => {
    const world = await billWorld();
    await world.send('finalized');
    const { openedAt } = await world.bill();
    vi.setSystemTime(NOW + DAY);
    await world.send('finalized');
    expect((await world.bill()).openedAt).toBe(openedAt);
  });

  test('invoice.finalized on a past-due bill keeps it past due, with the invoice’s link and due date', async () => {
    const world = await billWorld({ ...PAST_DUE, openedAt: NOW - 15 * DAY });
    const before = await world.bill();
    const renewed = { hosted_invoice_url: `${LINK}?renewed`, due_date: DUE_AT / 1000 + 60 };
    expect(await world.send('finalized', renewed)).toBe('applied');
    expect(await world.bill()).toEqual({
      ...before,
      hostedInvoiceUrl: `${LINK}?renewed`,
      dueAt: DUE_AT + 60_000,
    });
  });

  test.each([
    { type: 'paid', status: 'paid' },
    { type: 'voided', status: 'void' },
    { type: 'marked_uncollectible', status: 'uncollectible' },
  ])('invoice.$type makes an open, past-due, or draft bill $status', async ({ type, status }) => {
    for (const before of [OPEN, PAST_DUE, {}]) {
      const world = await billWorld(before);
      expect(await world.send(type, { status })).toBe('applied');
      expect((await world.bill()).status).toBe(status);
    }
  });

  test('invoice.payment_failed changes nothing, so the bill stays open or past due with its link', async () => {
    for (const fields of [OPEN, PAST_DUE]) {
      const world = await billWorld(fields);
      const before = await world.bill();
      expect(await world.send('payment_failed')).toBe('applied');
      expect(await world.bill()).toEqual(before);
    }

    const draft = await billWorld();
    expect(await draft.send('payment_failed')).toBe('applied');
    expect((await draft.bill()).status).toBe('draft');
  });

  test.each([
    { events: ['paid', 'finalized'], status: 'paid' },
    { events: ['paid', 'voided', 'marked_uncollectible', 'finalized'], status: 'paid' },
    { events: ['voided', 'paid', 'finalized'], status: 'void' },
    { events: ['marked_uncollectible', 'finalized'], status: 'uncollectible' },
    { events: ['marked_uncollectible', 'paid'], status: 'paid' },
    { events: ['marked_uncollectible', 'voided'], status: 'void' },
  ])('$events in this order leaves the bill $status', async ({ events, status }) => {
    for (const before of [{}, PAST_DUE]) {
      const world = await billWorld(before);
      for (const type of events) expect(await world.send(type)).toBe('applied');
      expect((await world.bill()).status).toBe(status);
    }
  });

  test('delivered twice is applied once', async () => {
    const world = await billWorld();
    const event = { id: 'evt_twice' };
    expect(await world.send('finalized', {}, event)).toBe('applied');
    const after = await world.bill();
    expect(await world.send('finalized', { total: 1 }, event)).toBe('duplicate');
    expect(await world.bill()).toEqual(after);
  });

  test.each([
    { what: 'another account', invoice: { customer_account: OTHER_ACCOUNT } },
    { what: 'no account', invoice: { customer_account: null } },
    { what: 'another currency', invoice: { currency: 'cad' } },
    { what: 'another total', invoice: { total: 601 } },
  ])('about an invoice with $what is rejected and logged', async ({ invoice }) => {
    for (const type of ['finalized', 'paid', 'payment_failed']) {
      const world = await billWorld();
      const before = await world.bill();
      expect(await world.send(type, invoice)).toBe('rejected_mismatch');
      expect(await world.bill()).toEqual(before);
      expect(warnings.at(-1)).toMatch(new RegExp(`\\(invoice.${type}\\): rejected_mismatch$`));
    }
  });

  test('about an invoice no bill has is ignored and logged', async () => {
    const world = await billWorld();
    const before = await world.bill();
    expect(await world.send('paid', { id: 'in_other' })).toBe('ignored_unknown_bill');
    expect(await world.bill()).toEqual(before);
    expect(warnings).toEqual([expect.stringMatching(/\(invoice.paid\): ignored_unknown_bill$/)]);
  });

  test('changes no bill in live mode, on the Connect route, or with a bad signature', async () => {
    const world = await billWorld();
    const before = await world.bill();
    expect(await world.send('paid', {}, { livemode: true })).toBe('ignored_livemode');
    expect(await world.send('paid', {}, { account: ACCOUNT })).toBe('ignored_unknown_account');
    expect(await deliver(world, invoiceEvent('paid', {}, { account: ACCOUNT }))).toEqual({
      status: 200,
      text: 'ignored_type',
    });
    expect(
      await deliver(world, invoiceEvent('paid'), { route: 'platform', secret: CONNECT_SECRET }),
    ).toEqual({ status: 400, text: '' });
    expect(await world.bill()).toEqual(before);
  });
});
