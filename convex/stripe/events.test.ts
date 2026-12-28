/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { internal } from '../_generated/api';
import crons from '../crons';
import schema from '../schema';
import { modules, organizationRequiredFields } from '../test.setup';

const { TEST_TYPE, testHandler, connectHandler } = vi.hoisted(() => ({
  TEST_TYPE: 'test.object.updated',
  testHandler: vi.fn<(ctx: unknown, event: unknown) => Promise<string>>(),
  connectHandler: vi.fn<(ctx: unknown, event: unknown, owner: unknown) => Promise<string>>(),
}));

vi.mock('./handlers', () => ({
  PLATFORM_EVENT_HANDLERS: new Map([[TEST_TYPE, testHandler]]),
  CONNECT_EVENT_HANDLERS: new Map([[TEST_TYPE, connectHandler]]),
}));

const SUBSCRIBED_EVENT_TYPES = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.updated',
  'charge.dispute.closed',
  'account.updated',
  'account.application.deauthorized',
  'application_fee.created',
  'application_fee.refunded',
  'invoice.finalized',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.voided',
  'invoice.marked_uncollectible',
];

const PLATFORM = {
  endpoint: 'platform',
  path: '/stripe/webhook',
  secretName: 'STRIPE_WEBHOOK_SECRET',
} as const;
const CONNECT = {
  endpoint: 'connect',
  path: '/stripe/webhook/connect',
  secretName: 'STRIPE_CONNECT_WEBHOOK_SECRET',
} as const;
const ROUTES = [PLATFORM, CONNECT] as const;
type Route = (typeof ROUTES)[number];

function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `whsec_${[...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

const SECRETS: Record<Route['secretName'], string> = {
  STRIPE_WEBHOOK_SECRET: newSecret(),
  STRIPE_CONNECT_WEBHOOK_SECRET: newSecret(),
};
const otherRoute = (route: Route): Route => (route === PLATFORM ? CONNECT : PLATFORM);

const MARKER = 'object-marker-5c1e9b';
const DAY = 24 * 60 * 60 * 1000;

let sequence = 0;

interface EventOptions {
  id?: string;
  type?: string;
  livemode?: boolean;
  account?: string;
  object?: Record<string, unknown>;
}

function accountOf(route: Route, { account }: EventOptions): { account?: string } {
  if (account !== undefined) return { account };
  return route === CONNECT ? { account: 'acct_owned_by_nobody' } : {};
}

function stripeEvent(route: Route, options: EventOptions = {}) {
  sequence += 1;
  return {
    id: options.id ?? `evt_test_${sequence}_${Math.random().toString(36).slice(2)}`,
    object: 'event',
    api_version: '2026-09-30.endive',
    created: Math.floor(Date.now() / 1000),
    livemode: options.livemode ?? false,
    type: options.type ?? TEST_TYPE,
    ...accountOf(route, options),
    data: { object: options.object ?? { id: 'obj_1', object: 'test_object', note: MARKER } },
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
  };
}

// Stripe sends the body pretty-printed with two spaces.
const stripeBody = (event: object): string => JSON.stringify(event, null, 2);

function signatureHeader(body: string, secret: string, timestamp?: number): Promise<string> {
  return Stripe.webhooks.generateTestHeaderStringAsync({
    payload: body,
    secret,
    ...(timestamp === undefined ? {} : { timestamp }),
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
}

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  return t;
}
type Test = ReturnType<typeof setup>;

interface DeliveryOptions {
  secret?: string;
  body?: string;
  signedBody?: string;
  header?: string | null;
  timestamp?: number;
}

async function deliver(t: Test, route: Route, event: object, options: DeliveryOptions = {}) {
  const body = options.body ?? stripeBody(event);
  const header =
    options.header === undefined
      ? await signatureHeader(
          options.signedBody ?? body,
          options.secret ?? SECRETS[route.secretName],
          options.timestamp,
        )
      : options.header;
  const response = await t.fetch(route.path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...(header === null ? {} : { 'Stripe-Signature': header }),
    },
    body,
  });
  return { status: response.status, text: await response.text(), header: header ?? '', body };
}

const KNOWN_ACCOUNT = 'acct_known';

async function insertKnownAccount(t: Test) {
  return t.run(async (ctx) => {
    const organizationId = await ctx.db.insert('organizations', {
      ...organizationRequiredFields('Gulf Coast'),
      name: 'Gulf Coast',
      slug: 'gulf-coast',
    });
    return ctx.db.insert('connectedAccounts', {
      organizationId,
      stripeAccountId: KNOWN_ACCOUNT,
      contactEmail: 'admin@example.test',
      status: 'onboarding',
      requirementsDue: [],
      linkAttempts: 1,
      checkFailed: false,
      updatedAt: 0,
    });
  });
}

const storedEvents = (t: Test) => t.run((ctx) => ctx.db.query('stripeEvents').collect());

function captureConsole(): string[] {
  const logged: string[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args.map((arg) => (typeof arg === 'string' ? arg : String(arg))).join(' '));
    });
  }
  return logged;
}

beforeEach(() => {
  vi.stubEnv('IS_TEST', undefined);
  vi.stubEnv('STRIPE_SECRET_KEY', undefined);
  for (const [name, value] of Object.entries(SECRETS)) vi.stubEnv(name, value);
  testHandler.mockReset();
  testHandler.mockResolvedValue('applied');
  connectHandler.mockReset();
  connectHandler.mockResolvedValue('applied');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe.each(ROUTES)('POST $path', (route) => {
  test('answers 404 and records nothing while the route secret is unset', async () => {
    for (const unset of [undefined, '']) {
      vi.stubEnv(route.secretName, unset);
      const t = setup();
      const response = await deliver(t, route, stripeEvent(route), {
        secret: SECRETS[route.secretName],
      });
      expect(response.status).toBe(404);
      expect(await storedEvents(t)).toEqual([]);
      expect(testHandler).not.toHaveBeenCalled();
    }
  });

  test('answers 400 and records nothing for a missing header, a wrong secret, a tampered body, or an old timestamp', async () => {
    const t = setup();
    const event = stripeEvent(route);
    const tampered = stripeBody({ ...event, data: { object: { id: 'obj_2', note: MARKER } } });
    const tenMinutesAgo = Math.floor(Date.now() / 1000) - 10 * 60;

    const statuses = [
      (await deliver(t, route, event, { header: null })).status,
      (await deliver(t, route, event, { header: '' })).status,
      (await deliver(t, route, event, { secret: newSecret() })).status,
      (await deliver(t, route, event, { body: tampered, signedBody: stripeBody(event) })).status,
      (await deliver(t, route, event, { timestamp: tenMinutesAgo })).status,
    ];

    expect(statuses).toEqual([400, 400, 400, 400, 400]);
    expect(await storedEvents(t)).toEqual([]);
    expect(testHandler).not.toHaveBeenCalled();
  });

  test("answers 400 and records nothing for an event signed with the other route's secret", async () => {
    const t = setup();
    const response = await deliver(t, route, stripeEvent(route), {
      secret: SECRETS[otherRoute(route).secretName],
    });
    expect(response.status).toBe(400);
    expect(await storedEvents(t)).toEqual([]);
  });

  test('answers 200 and records one row for a pretty-printed event, verified on its raw body', async () => {
    const t = setup();
    const event = stripeEvent(route);
    const body = stripeBody(event);
    expect(body).toContain('\n  "id": ');

    const response = await deliver(t, route, event, { body });

    const outcome = route === PLATFORM ? 'applied' : 'ignored_unknown_account';
    expect(response).toMatchObject({ status: 200, text: outcome });
    expect(await storedEvents(t)).toEqual([
      expect.objectContaining({
        eventId: event.id,
        endpoint: route.endpoint,
        type: TEST_TYPE,
        livemode: false,
        outcome,
        ...(route === CONNECT ? { account: 'acct_owned_by_nobody' } : {}),
      }),
    ]);
  });

  test('answers 200 `ignored_livemode` without calling the handler for a live event, with no key set', async () => {
    const t = setup();
    const response = await deliver(t, route, stripeEvent(route, { livemode: true }));
    expect(response).toMatchObject({ status: 200, text: 'ignored_livemode' });
    expect((await storedEvents(t)).map((row) => row.outcome)).toEqual(['ignored_livemode']);
    expect(testHandler).not.toHaveBeenCalled();
  });

  test('answers 200 `ignored_livemode` without calling the handler or Stripe for a test event on a live deployment', async () => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_live_placeholder');
    const fetchSpy = vi.fn<typeof fetch>(() => Promise.reject(new Error('Stripe was called')));
    vi.stubGlobal('fetch', fetchSpy);
    const t = setup();

    const response = await deliver(t, route, stripeEvent(route, { livemode: false }));

    expect(response).toMatchObject({ status: 200, text: 'ignored_livemode' });
    expect((await storedEvents(t)).map((row) => row.outcome)).toEqual(['ignored_livemode']);
    expect(testHandler).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test('answers 200 `duplicate` to a second delivery of the same event, keeping one row', async () => {
    const t = setup();
    const event = stripeEvent(route);

    const first = await deliver(t, route, event);
    const second = await deliver(t, route, event);

    expect(first.status).toBe(200);
    expect(second).toMatchObject({ status: 200, text: 'duplicate' });
    expect(await storedEvents(t)).toHaveLength(1);
    expect(testHandler).toHaveBeenCalledTimes(route === PLATFORM ? 1 : 0);
  });

  test('answers `duplicate` to a second delivery of an `ignored_livemode` event, keeping one row', async () => {
    const t = setup();
    const event = stripeEvent(route, { livemode: true });

    expect((await deliver(t, route, event)).text).toBe('ignored_livemode');
    expect((await deliver(t, route, event)).text).toBe('duplicate');
    expect(await storedEvents(t)).toHaveLength(1);
  });

  test('keeps a metadata key that starts with "$" or holds a non-ASCII character', async () => {
    const t = setup();
    const metadata = { $ref: 'dollar-key-value', año: 'non-ascii-key-value' };
    const event = stripeEvent(route, { object: { id: 'ch_1', object: 'charge', metadata } });

    const response = await deliver(t, route, event);

    expect(response.status).toBe(200);
    expect(await storedEvents(t)).toHaveLength(1);
    if (route === PLATFORM) {
      expect(testHandler).toHaveBeenCalledTimes(1);
      expect(testHandler.mock.calls[0]?.[1]).toMatchObject({ data: { object: { metadata } } });
    }
  });
});

describe('the event store, across both routes', () => {
  test('answers `duplicate` to an event already delivered to the other route, keeping one row', async () => {
    const t = setup();
    const event = stripeEvent(PLATFORM);

    expect((await deliver(t, PLATFORM, event)).text).toBe('applied');
    expect(await deliver(t, CONNECT, event)).toMatchObject({ status: 200, text: 'duplicate' });
    expect(await storedEvents(t)).toHaveLength(1);
  });

  test('answers 200 `ignored_type` for a platform event of a type with no handler', async () => {
    const t = setup();
    const response = await deliver(t, PLATFORM, stripeEvent(PLATFORM, { type: 'test.unhandled' }));
    expect(response).toMatchObject({ status: 200, text: 'ignored_type' });
    expect((await storedEvents(t)).map((row) => row.outcome)).toEqual(['ignored_type']);
    expect(testHandler).not.toHaveBeenCalled();
  });

  test('answers 200 `ignored_unknown_account` for a Connect event of an account no organization owns', async () => {
    const t = setup();
    for (const type of [TEST_TYPE, 'test.unhandled']) {
      const response = await deliver(t, CONNECT, stripeEvent(CONNECT, { type }));
      expect(response).toMatchObject({ status: 200, text: 'ignored_unknown_account' });
    }
    expect((await storedEvents(t)).map((row) => row.outcome)).toEqual([
      'ignored_unknown_account',
      'ignored_unknown_account',
    ]);
    expect(testHandler).not.toHaveBeenCalled();
  });

  test('applies two events for one object delivered newest first, in delivery order', async () => {
    const t = setup();
    const object = { id: 'obj_shared', object: 'test_object' };
    const older = { ...stripeEvent(PLATFORM, { object }), created: 1_900_000_000 };
    const newer = { ...stripeEvent(PLATFORM, { object }), created: 1_900_000_060 };

    const answers = [
      (await deliver(t, PLATFORM, newer)).text,
      (await deliver(t, PLATFORM, older)).text,
    ];

    expect(answers).toEqual(['applied', 'applied']);
    expect(testHandler.mock.calls.map(([, event]) => (event as { id: string }).id)).toEqual([
      newer.id,
      older.id,
    ]);
    expect((await storedEvents(t)).map((row) => row.eventId).sort()).toEqual(
      [newer.id, older.id].sort(),
    );
  });

  test('answers 500 with no row when the handler throws, then applies the redelivery once', async () => {
    const t = setup();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    testHandler.mockRejectedValueOnce(new Error('handler failed'));
    const event = stripeEvent(PLATFORM);

    const first = await deliver(t, PLATFORM, event);
    const rowsAfterFailure = await storedEvents(t);
    const retry = await deliver(t, PLATFORM, event);

    expect(first.status).toBe(500);
    expect(rowsAfterFailure).toEqual([]);
    expect(retry).toMatchObject({ status: 200, text: 'applied' });
    expect((await storedEvents(t)).map((row) => row.outcome)).toEqual(['applied']);
  });

  test('runs the Connect handler with the row of the organization that owns the account', async () => {
    const t = setup();
    const connectedAccountId = await insertKnownAccount(t);
    const event = stripeEvent(CONNECT, { account: KNOWN_ACCOUNT });

    expect((await deliver(t, CONNECT, event)).text).toBe('applied');
    expect((await deliver(t, CONNECT, event)).text).toBe('duplicate');

    expect(connectHandler).toHaveBeenCalledTimes(1);
    expect(connectHandler.mock.calls[0]?.[2]).toMatchObject({ _id: connectedAccountId });
    expect(testHandler).not.toHaveBeenCalled();
  });

  test('answers `ignored_type` for a type with no handler on a known account', async () => {
    const t = setup();
    await insertKnownAccount(t);
    const event = stripeEvent(CONNECT, { account: KNOWN_ACCOUNT, type: 'test.unhandled' });
    expect((await deliver(t, CONNECT, event)).text).toBe('ignored_type');
    expect(connectHandler).not.toHaveBeenCalled();
  });

  test('runs no handler for a platform event that carries an account, stored or not', async () => {
    const t = setup();
    await insertKnownAccount(t);
    for (const account of [KNOWN_ACCOUNT, 'acct_owned_by_nobody']) {
      const response = await deliver(t, PLATFORM, stripeEvent(PLATFORM, { account }));
      expect(response).toMatchObject({ status: 200, text: 'ignored_unknown_account' });
    }
    expect(testHandler).not.toHaveBeenCalled();
    expect(connectHandler).not.toHaveBeenCalled();
  });

  test('the production handlers cover only subscribed event types, each on its own route', async () => {
    const { PLATFORM_EVENT_HANDLERS, CONNECT_EVENT_HANDLERS } =
      await vi.importActual<typeof import('./handlers')>('./handlers');
    const platform = [...PLATFORM_EVENT_HANDLERS.keys()];
    const connect = [...CONNECT_EVENT_HANDLERS.keys()];
    expect(
      [...platform, ...connect].filter((type) => !SUBSCRIBED_EVENT_TYPES.includes(type)),
    ).toEqual([]);
    expect({ platform, connect }).toEqual({
      platform: [
        'application_fee.refunded',
        'invoice.finalized',
        'invoice.paid',
        'invoice.payment_failed',
        'invoice.voided',
        'invoice.marked_uncollectible',
      ],
      connect: [
        'account.updated',
        'account.application.deauthorized',
        'checkout.session.completed',
        'checkout.session.async_payment_succeeded',
        'checkout.session.async_payment_failed',
        'checkout.session.expired',
        'charge.refunded',
        'charge.dispute.created',
        'charge.dispute.updated',
        'charge.dispute.closed',
      ],
    });
  });
});

describe('logging', () => {
  function expectNoSecretIn(logged: string[], deliveries: { header: string; body: string }[]) {
    const output = logged.join('\n');
    const leaks = [
      ...Object.values(SECRETS).map((secret) => output.includes(secret)),
      ...deliveries.map(({ header }) => header !== '' && output.includes(header)),
      ...deliveries.map(({ body }) => output.includes(body)),
      output.includes(MARKER),
    ];
    // A boolean per value, so a failure never prints a secret.
    expect(leaks.every((leak) => !leak)).toBe(true);
  }

  test('logs nothing for a 404 or a 400 on either route', async () => {
    const logged = captureConsole();
    for (const route of ROUTES) {
      const t = setup();
      const event = stripeEvent(route);
      const statuses = [
        (await deliver(t, route, event, { header: null })).status,
        (await deliver(t, route, event, { secret: newSecret() })).status,
        (await deliver(t, route, event, { secret: SECRETS[otherRoute(route).secretName] })).status,
        (
          await deliver(t, route, event, {
            body: stripeBody({ ...event, livemode: true }),
            signedBody: stripeBody(event),
          })
        ).status,
        (await deliver(t, route, event, { timestamp: Math.floor(Date.now() / 1000) - 600 })).status,
      ];
      vi.stubEnv(route.secretName, undefined);
      statuses.push((await deliver(t, route, event, { secret: SECRETS[route.secretName] })).status);
      vi.stubEnv(route.secretName, SECRETS[route.secretName]);
      expect(statuses).toEqual([400, 400, 400, 400, 400, 404]);
    }
    expect(logged).toEqual([]);
  });

  test('never logs a secret, the signature, the body, or the event object on any other outcome', async () => {
    const logged = captureConsole();
    const deliveries: { header: string; body: string }[] = [];
    const answers: string[] = [];
    const send = async (t: Test, route: Route, event: object) => {
      const response = await deliver(t, route, event);
      deliveries.push(response);
      answers.push(`${route.endpoint} ${response.status} ${response.text}`);
    };

    const t = setup();
    const applied = stripeEvent(PLATFORM);
    await send(t, PLATFORM, applied);
    await send(t, PLATFORM, applied);
    await send(t, PLATFORM, stripeEvent(PLATFORM, { type: 'test.unhandled' }));
    await send(t, PLATFORM, stripeEvent(PLATFORM, { livemode: true }));
    testHandler.mockRejectedValueOnce(new Error(`handler failed on ${MARKER}`));
    await send(t, PLATFORM, stripeEvent(PLATFORM));
    const connectEvent = stripeEvent(CONNECT);
    await send(t, CONNECT, connectEvent);
    await send(t, CONNECT, connectEvent);
    await send(t, CONNECT, stripeEvent(CONNECT, { livemode: true }));
    for (const route of ROUTES) {
      await send(t, route, { ...stripeEvent(route), id: undefined });
    }

    expect(answers).toEqual([
      'platform 200 applied',
      'platform 200 duplicate',
      'platform 200 ignored_type',
      'platform 200 ignored_livemode',
      'platform 500 ',
      'connect 200 ignored_unknown_account',
      'connect 200 duplicate',
      'connect 200 ignored_livemode',
      'platform 500 ',
      'connect 500 ',
    ]);
    expectNoSecretIn(logged, deliveries);
    expect(logged.some((line) => line.includes(TEST_TYPE))).toBe(true);
  });
});

describe('stripe.events.prune', () => {
  const NOW = Date.parse('2030-05-20T12:00:00Z');

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  async function insertEvents(t: Test, ages: number[]) {
    await t.run(async (ctx) => {
      for (const [index, age] of ages.entries()) {
        await ctx.db.insert('stripeEvents', {
          eventId: `evt_age_${index}`,
          endpoint: 'platform',
          type: TEST_TYPE,
          livemode: false,
          outcome: 'applied',
          receivedAt: NOW - age,
        });
      }
    });
  }

  test('deletes every row older than 90 days across several pages, and keeps an 89-day row', async () => {
    const t = setup();
    const expired = Array.from({ length: 250 }, (_, i) => 90 * DAY + 1 + i);
    await insertEvents(t, [...expired, 89 * DAY]);

    await t.mutation(internal.stripe.events.prune, {});
    const afterFirstPage = (await storedEvents(t)).length;
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(afterFirstPage).toBe(151);
    expect((await storedEvents(t)).map((row) => row.receivedAt)).toEqual([NOW - 89 * DAY]);
  });

  test('is scheduled daily', () => {
    expect(Object.values(crons.crons).filter((job) => job.name === 'stripe/events:prune')).toEqual([
      {
        name: 'stripe/events:prune',
        args: [{}],
        schedule: { type: 'daily', hourUTC: 9, minuteUTC: 47 },
      },
    ]);
  });
});
