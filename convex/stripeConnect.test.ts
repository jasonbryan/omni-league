/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import type { FunctionArgs, FunctionReturnType } from 'convex/server';
import Stripe from 'stripe';
import { afterEach, beforeEach, describe, expect, expectTypeOf, test, vi } from 'vitest';
import { api, components, internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { insertMembership } from './lib/memberships';
import { PREVIEW_ORIGIN_PATTERN, STAGING_ORIGIN } from './lib/previewOrigin';
import type { Role } from './lib/roles';
import schema from './schema';
import {
  StripeGatewayError,
  stripeGateway,
  type StripeAccountStatus,
  type StripeGateway,
} from './stripe/gateway';
import { modules, organizationRequiredFields } from './test.setup';

vi.mock('./stripe/gateway', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./stripe/gateway')>();
  return { ...actual, stripeGateway: vi.fn(actual.stripeGateway) };
});

const NOW = Date.parse('2030-05-20T12:00:00Z');
const SITE_URL = 'https://omni.example.test';
const CONNECT_SECRET = 'connect-signing-secret';
const PLATFORM_SECRET = 'platform-signing-secret';
const ACCOUNT = 'acct_stored';
const CHECK_WINDOW_MS = 120_000;

type AccountRow = Doc<'connectedAccounts'>;

function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  return t;
}
type Test = ReturnType<typeof setup>;

async function addOrganization(t: Test, name: string): Promise<Id<'organizations'>> {
  return t.run((ctx) =>
    ctx.db.insert('organizations', {
      ...organizationRequiredFields(name),
      name,
      slug: name.toLowerCase().replaceAll(' ', '-'),
    }),
  );
}

async function addMember(
  t: Test,
  name: string,
  organizationId: Id<'organizations'> | null,
  role: Role = 'orgAdmin',
) {
  const authUserId = await t.run(async (ctx) => {
    const account = (await ctx.runMutation(components.betterAuth.adapter.create, {
      input: {
        model: 'user',
        data: {
          name,
          email: `${name}@example.test`,
          emailVerified: true,
          createdAt: NOW,
          updatedAt: NOW,
        },
      },
    } as never)) as { _id: string };
    const userId = await ctx.db.insert('users', {
      authUserId: account._id,
      name,
      adultConfirmedAt: 1,
    });
    if (organizationId) await insertMembership(ctx, userId, organizationId, role);
    return account._id;
  });
  return t.withIdentity({ subject: authUserId, issuer: 'http://127.0.0.1:3211' });
}

async function organizationWithAdmin() {
  const t = setup();
  const organizationId = await addOrganization(t, 'Gulf Coast');
  const admin = await addMember(t, 'maya', organizationId);
  return { t, organizationId, admin };
}

async function insertAccount(
  t: Test,
  organizationId: Id<'organizations'>,
  fields: Partial<AccountRow> = {},
): Promise<Id<'connectedAccounts'>> {
  return t.run((ctx) =>
    ctx.db.insert('connectedAccounts', {
      organizationId,
      stripeAccountId: ACCOUNT,
      contactEmail: 'maya@example.test',
      status: 'onboarding',
      requirementsDue: [],
      linkAttempts: 1,
      checkFailed: false,
      updatedAt: NOW,
      ...fields,
    }),
  );
}

const creatingRow = { stripeAccountId: undefined, status: 'creating', linkAttempts: 0 } as const;

const rows = (t: Test) => t.run((ctx) => ctx.db.query('connectedAccounts').collect());
const calls = (t: Test) => t.query(internal.testing.readStripeCalls);
const retrieves = async (t: Test) =>
  (await calls(t)).filter(({ operation }) => operation === 'accounts.retrieve');
const runScheduled = (t: Test) => t.finishAllScheduledFunctions(vi.runAllTimers);
const scheduledCount = (t: Test) =>
  t.run(async (ctx) => (await ctx.db.system.query('_scheduled_functions').collect()).length);
const scheduledChecks = (t: Test) =>
  t.run(
    async (ctx) =>
      (await ctx.db.system.query('_scheduled_functions').collect()).filter(({ name }) =>
        name.includes('syncAccount'),
      ).length,
  );

function mockGateway() {
  const gateway = {
    createAccount: vi.fn<StripeGateway['accounts']['create']>(),
    retrieve: vi.fn<StripeGateway['accounts']['retrieve']>(),
    createLink: vi.fn<StripeGateway['accountLinks']['create']>(),
  };
  gateway.createAccount.mockResolvedValue({ id: ACCOUNT });
  gateway.createLink.mockResolvedValue({ url: 'https://connect.example.test/link', expiresAt: 0 });
  vi.mocked(stripeGateway).mockReturnValue({
    accounts: { create: gateway.createAccount, retrieve: gateway.retrieve },
    accountLinks: { create: gateway.createLink },
    checkout: { sessions: { create: vi.fn(), retrieve: vi.fn(), expire: vi.fn() } },
    invoices: { create: vi.fn(), retrieve: vi.fn(), finalize: vi.fn() },
    invoiceItems: { create: vi.fn() },
  });
  return gateway;
}

const answer = (cardPaymentsActive: boolean, requirementsDue: string[] = []) => ({
  id: ACCOUNT,
  cardPaymentsActive,
  requirementsDue,
});

async function deliver(
  t: Test,
  route: 'platform' | 'connect',
  { id = 'evt_1', account }: { id?: string; account?: string },
) {
  const [path, secret] =
    route === 'connect'
      ? ['/stripe/webhook/connect', CONNECT_SECRET]
      : ['/stripe/webhook', PLATFORM_SECRET];
  const body = JSON.stringify({
    id,
    object: 'event',
    livemode: false,
    type: 'account.updated',
    ...(account !== undefined && { account }),
    data: { object: { id: account ?? 'acct_platform', object: 'account' } },
  });
  const signature = await Stripe.webhooks.generateTestHeaderStringAsync({
    payload: body,
    secret,
    cryptoProvider: Stripe.createSubtleCryptoProvider(),
  });
  const response = await t.fetch(path, {
    method: 'POST',
    headers: { 'Stripe-Signature': signature },
    body,
  });
  return { status: response.status, text: await response.text() };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv('IS_TEST', 'true');
  vi.stubEnv('SITE_URL', SITE_URL);
  vi.stubEnv('STRIPE_SECRET_KEY', undefined);
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', PLATFORM_SECRET);
  vi.stubEnv('STRIPE_CONNECT_WEBHOOK_SECRET', CONNECT_SECRET);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const actual = await vi.importActual<typeof import('./stripe/gateway')>('./stripe/gateway');
  vi.mocked(stripeGateway).mockReset().mockImplementation(actual.stripeGateway);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('stripeConnect.startOnboarding', () => {
  test('creates the account, stores it, and returns a link back to the Payments page', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();

    const link = await admin.action(api.stripeConnect.startOnboarding, { organizationId });

    const [row] = await rows(t);
    const account = `acct_fake_${organizationId}`;
    expect(link).toEqual({
      url: `${SITE_URL}/app/organizations/gulf-coast/payments?stripe=return`,
    });
    expect(row).toMatchObject({
      organizationId,
      stripeAccountId: account,
      contactEmail: 'maya@example.test',
      status: 'onboarding',
      linkAttempts: 1,
    });
    expect(
      (await calls(t)).map(({ operation, idempotencyKey }) => [operation, idempotencyKey]),
    ).toEqual([
      ['accounts.create', `account-create:${organizationId}`],
      ['accountLinks.create', `account-link:${row._id}:1`],
    ]);
  });

  test('sends the organization, the return page, and the refresh page to Stripe', async () => {
    const gateway = mockGateway();
    const { organizationId, admin } = await organizationWithAdmin();

    await admin.action(api.stripeConnect.startOnboarding, { organizationId });

    const page = `${SITE_URL}/app/organizations/gulf-coast/payments`;
    expect(gateway.createAccount.mock.calls[0]?.[0]).toEqual({
      displayName: 'Gulf Coast',
      contactEmail: 'maya@example.test',
    });
    expect(gateway.createLink.mock.calls[0]?.[0]).toEqual({
      account: ACCOUNT,
      returnUrl: `${page}?stripe=return`,
      refreshUrl: `${page}?stripe=refresh`,
    });
  });

  test('makes a new link per press and no second account once one is stored', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();
    const rowId = await insertAccount(t, organizationId, { linkAttempts: 0 });

    await admin.action(api.stripeConnect.startOnboarding, { organizationId });
    await admin.action(api.stripeConnect.startOnboarding, { organizationId });

    expect(
      (await calls(t)).map(({ operation, idempotencyKey }) => [operation, idempotencyKey]),
    ).toEqual([
      ['accountLinks.create', `account-link:${rowId}:1`],
      ['accountLinks.create', `account-link:${rowId}:2`],
    ]);
  });

  test('keeps one row when two admins press at once', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();
    const other = await addMember(t, 'noah', organizationId);

    await Promise.all([
      admin.action(api.stripeConnect.startOnboarding, { organizationId }),
      other.action(api.stripeConnect.startOnboarding, { organizationId }),
    ]);

    expect(await rows(t)).toMatchObject([
      { stripeAccountId: `acct_fake_${organizationId}`, linkAttempts: 2 },
    ]);
  });

  test('finishes a row another admin left without an account, with the first email and the same key', async () => {
    const gateway = mockGateway();
    const { t, organizationId, admin } = await organizationWithAdmin();
    const other = await addMember(t, 'noah', organizationId);
    gateway.createAccount.mockRejectedValueOnce(new Error('timeout'));

    await expect(
      admin.action(api.stripeConnect.startOnboarding, { organizationId }),
    ).rejects.toThrow('timeout');
    expect(await rows(t)).toMatchObject([{ status: 'creating' }]);
    await other.action(api.stripeConnect.startOnboarding, { organizationId });

    expect(gateway.createAccount).toHaveBeenCalledTimes(2);
    expect(gateway.createAccount.mock.calls[1]).toEqual(gateway.createAccount.mock.calls[0]);
    expect(gateway.createAccount.mock.calls[1]?.[0].contactEmail).toBe('maya@example.test');
    expect(await rows(t)).toMatchObject([{ stripeAccountId: ACCOUNT, status: 'onboarding' }]);
  });

  test('refuses `site_url_unset` before any write or Stripe call', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();
    for (const value of [undefined, '']) {
      vi.stubEnv('SITE_URL', value);
      await expect(
        admin.action(api.stripeConnect.startOnboarding, { organizationId }),
      ).rejects.toMatchObject({ data: { code: 'site_url_unset' } });
    }
    expect(await rows(t)).toEqual([]);
    expect(await calls(t)).toEqual([]);
  });
});

describe('stripeConnect.storeAccountId', () => {
  test('refuses a different id and leaves the row unchanged; the same id changes nothing', async () => {
    const { t, organizationId } = await organizationWithAdmin();
    const connectedAccountId = await insertAccount(t, organizationId, { status: 'active' });
    const before = await rows(t);
    const store = (stripeAccountId: string) =>
      t.mutation(internal.stripeConnect.storeAccountId, { connectedAccountId, stripeAccountId });

    await expect(store('acct_other')).rejects.toThrow('already has another Stripe account');
    await store(ACCOUNT);

    expect(await rows(t)).toEqual(before);
  });

  test('refuses an id another organization holds', async () => {
    const { t, organizationId } = await organizationWithAdmin();
    await insertAccount(t, organizationId);
    const otherOrganization = await addOrganization(t, 'Rockport');
    const connectedAccountId = await insertAccount(t, otherOrganization, creatingRow);

    await expect(
      t.mutation(internal.stripeConnect.storeAccountId, {
        connectedAccountId,
        stripeAccountId: ACCOUNT,
      }),
    ).rejects.toThrow('Another organization already has this Stripe account');
  });
});

describe('stripeConnect.status', () => {
  const NOT_CONNECTED = {
    connected: false,
    status: null,
    requirementsAreDue: false,
    checking: false,
    checkFailed: false,
  };

  test('reads as not connected with no row and while the row is `creating`', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();
    expect(await admin.query(api.stripeConnect.status, { organizationId })).toEqual(NOT_CONNECTED);
    await insertAccount(t, organizationId, creatingRow);
    expect(await admin.query(api.stripeConnect.status, { organizationId })).toEqual(NOT_CONNECTED);
  });

  test('returns only the status and four booleans, and no function takes more than an organization', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();
    await insertAccount(t, organizationId, {
      status: 'restricted',
      requirementsDue: ['defaults.profile.business_url'],
    });
    expect(await admin.query(api.stripeConnect.status, { organizationId })).toEqual({
      connected: true,
      status: 'restricted',
      requirementsAreDue: true,
      checking: false,
      checkFailed: false,
    });

    interface OrganizationOnly {
      organizationId: Id<'organizations'>;
    }
    expectTypeOf<FunctionArgs<typeof api.stripeConnect.status>>().toEqualTypeOf<OrganizationOnly>();
    expectTypeOf<
      FunctionArgs<typeof api.stripeConnect.checkStatus>
    >().toEqualTypeOf<OrganizationOnly>();
    expectTypeOf<
      FunctionArgs<typeof api.stripeConnect.startOnboarding>
    >().toEqualTypeOf<OrganizationOnly>();
    expectTypeOf<FunctionReturnType<typeof api.stripeConnect.status>>().toEqualTypeOf<{
      connected: boolean;
      status: 'onboarding' | 'active' | 'restricted' | null;
      requirementsAreDue: boolean;
      checking: boolean;
      checkFailed: boolean;
      disconnected?: true;
    }>();
  });
});

describe('a check of the account with Stripe', () => {
  const sync = (t: Test, connectedAccountId: Id<'connectedAccounts'>) =>
    t.action(internal.stripeConnect.syncAccount, { connectedAccountId });

  test.each([
    { from: 'onboarding', active: true, to: 'active' },
    { from: 'onboarding', active: false, to: 'onboarding' },
    { from: 'active', active: false, to: 'restricted' },
    { from: 'restricted', active: false, to: 'restricted' },
    { from: 'restricted', active: true, to: 'active' },
  ] as const)(
    'moves $from to $to when card payments active is $active',
    async ({ from, active, to }) => {
      const gateway = mockGateway();
      const { t, organizationId, admin } = await organizationWithAdmin();
      const rowId = await insertAccount(t, organizationId, { status: from });

      for (const requirementsDue of [['defaults.profile.business_url'], []]) {
        gateway.retrieve.mockResolvedValueOnce(answer(active, requirementsDue));
        vi.setSystemTime(Date.now() + 1000);
        await sync(t, rowId);
        expect(await rows(t)).toMatchObject([
          { status: to, requirementsDue, checkedAt: Date.now(), checkFailed: false },
        ]);
        expect(await admin.query(api.stripeConnect.status, { organizationId })).toMatchObject({
          status: to,
          requirementsAreDue: requirementsDue.length > 0,
        });
      }
    },
  );

  test('keeps the result of the check that started last, whichever finishes last', async () => {
    const gateway = mockGateway();
    const { t, organizationId } = await organizationWithAdmin();
    const rowId = await insertAccount(t, organizationId);
    const answers: ((status: StripeAccountStatus) => void)[] = [];
    gateway.retrieve.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const earlier = sync(t, rowId);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    vi.setSystemTime(NOW + 60_000);
    const later = sync(t, rowId);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1](answer(true));
    await later;
    answers[0](answer(false, ['defaults.profile.business_url']));
    await earlier;

    expect(await rows(t)).toMatchObject([{ status: 'active', requirementsDue: [] }]);
  });

  test('drops a failure that is older than the stored result', async () => {
    const { t, organizationId } = await organizationWithAdmin();
    const connectedAccountId = await insertAccount(t, organizationId, { checkedAt: NOW });
    await t.mutation(internal.stripeConnect.storeFailedCheck, {
      connectedAccountId,
      startedAt: NOW - 1,
    });
    expect(await rows(t)).toMatchObject([{ checkFailed: false }]);
  });

  test('a failed check keeps the status and ends `checking`; the next good one clears it', async () => {
    const gateway = mockGateway();
    const { t, organizationId, admin } = await organizationWithAdmin();
    await insertAccount(t, organizationId, { status: 'active' });
    const view = () => admin.query(api.stripeConnect.status, { organizationId });
    gateway.retrieve.mockRejectedValueOnce(new StripeGatewayError('resource_missing'));

    await admin.mutation(api.stripeConnect.checkStatus, { organizationId });
    expect(await view()).toMatchObject({ checking: true, checkFailed: false });
    await runScheduled(t);
    expect(await view()).toMatchObject({ status: 'active', checking: false, checkFailed: true });

    gateway.retrieve.mockResolvedValueOnce(answer(true));
    await admin.mutation(api.stripeConnect.checkStatus, { organizationId });
    expect(await view()).toMatchObject({ checking: true, checkFailed: false });
    await runScheduled(t);
    expect(await view()).toMatchObject({ status: 'active', checking: false, checkFailed: false });
  });

  test('a check that never records a result ends as failed, and Check again starts another', async () => {
    const gateway = mockGateway();
    const { t, organizationId, admin } = await organizationWithAdmin();
    await insertAccount(t, organizationId, { status: 'active' });
    const view = () => admin.query(api.stripeConnect.status, { organizationId });
    gateway.retrieve.mockReturnValueOnce(new Promise(() => undefined));

    await admin.mutation(api.stripeConnect.checkStatus, { organizationId });
    await vi.advanceTimersByTimeAsync(CHECK_WINDOW_MS - 1);
    expect(await view()).toMatchObject({ checking: true, checkFailed: false });
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(async () =>
      expect(await view()).toMatchObject({ status: 'active', checking: false, checkFailed: true }),
    );

    await admin.mutation(api.stripeConnect.checkStatus, { organizationId });
    expect(await view()).toMatchObject({ checking: true, checkFailed: false });
    expect(await scheduledChecks(t)).toBe(2);
  });

  test('an earlier check that succeeds after the requested one failed does not bring `checking` back', async () => {
    const gateway = mockGateway();
    const { t, organizationId, admin } = await organizationWithAdmin();
    const rowId = await insertAccount(t, organizationId);
    let answerEarlier: (status: StripeAccountStatus) => void = () => undefined;
    gateway.retrieve.mockReturnValueOnce(new Promise((resolve) => (answerEarlier = resolve)));
    const earlier = sync(t, rowId);
    await vi.waitFor(() => expect(gateway.retrieve).toHaveBeenCalledTimes(1));

    vi.setSystemTime(NOW + 1000);
    gateway.retrieve.mockRejectedValueOnce(new Error('timeout'));
    await admin.mutation(api.stripeConnect.checkStatus, { organizationId });
    await runScheduled(t);
    answerEarlier(answer(true));
    await earlier;

    expect(await admin.query(api.stripeConnect.status, { organizationId })).toMatchObject({
      status: 'active',
      checking: false,
      checkFailed: true,
    });
  });

  test('the end of an old request leaves a newer check and a stored result alone', async () => {
    const { t, organizationId } = await organizationWithAdmin();
    const connectedAccountId = await insertAccount(t, organizationId, {
      checkRequestedAt: NOW + 1000,
    });
    const expire = (requestedAt: number) =>
      t.mutation(internal.stripeConnect.expireCheck, { connectedAccountId, requestedAt });

    await expire(NOW);
    expect(await rows(t)).toMatchObject([{ checkFailed: false }]);

    await t.run((ctx) =>
      ctx.db.patch('connectedAccounts', connectedAccountId, { checkedAt: NOW + 1000 }),
    );
    await expire(NOW + 1000);
    expect(await rows(t)).toMatchObject([{ checkFailed: false }]);
  });

  test('a failed check never logs what Stripe said', async () => {
    const gateway = mockGateway();
    const { t, organizationId } = await organizationWithAdmin();
    gateway.retrieve.mockRejectedValueOnce(new Error('Invalid API Key provided: marker'));
    await sync(t, await insertAccount(t, organizationId));
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toMatch(/check failed.*Error$/);
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).not.toContain('marker');
  });
});

describe('stripeConnect.checkStatus', () => {
  test('schedules one check in 10 seconds, unless the last one failed', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();
    const rowId = await insertAccount(t, organizationId);
    const check = () => admin.mutation(api.stripeConnect.checkStatus, { organizationId });

    await check();
    vi.setSystemTime(NOW + 9_000);
    await check();
    expect(await scheduledChecks(t)).toBe(1);

    await t.run((ctx) => ctx.db.patch('connectedAccounts', rowId, { checkFailed: true }));
    await check();
    expect(await scheduledChecks(t)).toBe(2);

    vi.setSystemTime(NOW + 20_000);
    await check();
    expect(await scheduledChecks(t)).toBe(3);
  });

  test('schedules nothing with no row or a row with no account', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();
    await admin.mutation(api.stripeConnect.checkStatus, { organizationId });
    await insertAccount(t, organizationId, creatingRow);
    const before = await rows(t);
    await admin.mutation(api.stripeConnect.checkStatus, { organizationId });
    expect(await scheduledCount(t)).toBe(0);
    expect(await rows(t)).toEqual(before);
  });
});

describe('on staging, with no key', () => {
  const fetchSpy = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv('IS_TEST', undefined);
    vi.stubEnv('SITE_URL', STAGING_ORIGIN);
    vi.stubEnv('PREVIEW_ORIGIN_PATTERN', PREVIEW_ORIGIN_PATTERN);
    vi.stubEnv('AUTH_EMAIL_DISABLED', 'true');
    fetchSpy.mockReset().mockRejectedValue(new Error('the network was called'));
    vi.stubGlobal('fetch', fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('an org admin connects, comes back to the page, and the account can take payments', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();

    expect(await admin.action(api.stripeConnect.startOnboarding, { organizationId })).toEqual({
      url: `${STAGING_ORIGIN}/app/organizations/gulf-coast/payments?stripe=return`,
    });
    await admin.mutation(api.stripeConnect.checkStatus, { organizationId });
    await runScheduled(t);

    expect(await admin.query(api.stripeConnect.status, { organizationId })).toEqual({
      connected: true,
      status: 'active',
      requirementsAreDue: false,
      checking: false,
      checkFailed: false,
    });
    expect(await admin.query(api.payments.configured, {})).toEqual({
      configured: true,
      simulated: true,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  test('a check of each seeded demo account keeps what the seed gave it', async () => {
    const t = setup();
    await t.mutation(internal.seed.insertDemoData, {});
    const seeded = await rows(t);
    expect(seeded.map(({ status, requirementsDue }) => [status, requirementsDue.length])).toEqual([
      ['active', 0],
      ['active', 0],
      ['restricted', 2],
    ]);
    vi.setSystemTime(NOW + 60_000);

    for (const { _id } of seeded) {
      await t.action(internal.stripeConnect.syncAccount, { connectedAccountId: _id });
    }

    const checked = await rows(t);
    expect(checked.every(({ checkedAt = 0 }) => checkedAt >= NOW + 60_000)).toBe(true);
    const answers = ({ stripeAccountId, status, requirementsDue, checkFailed }: AccountRow) => ({
      stripeAccountId,
      status,
      requirementsDue,
      checkFailed,
    });
    expect(checked.map(answers)).toEqual(seeded.map(answers));
    expect(checked.map(({ checkFailed }) => checkFailed)).toEqual([false, false, false]);
  });

  test('a stored account that nothing created fails its check, whatever its row says', async () => {
    const { t, organizationId } = await organizationWithAdmin();
    const connectedAccountId = await insertAccount(t, organizationId, {
      stripeAccountId: 'acct_demo_unknown',
      status: 'active',
    });
    await t.action(internal.stripeConnect.syncAccount, { connectedAccountId });
    expect(await rows(t)).toMatchObject([{ status: 'active', checkFailed: true }]);
    expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain('resource_missing');
  });
});

describe('account.updated', () => {
  test('on the Connect route checks the account of its organization once per event', async () => {
    const { t, organizationId, admin } = await organizationWithAdmin();
    await admin.action(api.stripeConnect.startOnboarding, { organizationId });
    const account = `acct_fake_${organizationId}`;
    vi.setSystemTime(NOW + 1000);

    expect(await deliver(t, 'connect', { account })).toEqual({ status: 200, text: 'applied' });
    await runScheduled(t);
    expect(await deliver(t, 'connect', { account })).toEqual({ status: 200, text: 'duplicate' });
    await runScheduled(t);

    expect(await retrieves(t)).toMatchObject([{ account }]);
    expect(await rows(t)).toMatchObject([{ status: 'active', checkFailed: false }]);
    expect((await rows(t))[0].checkedAt).toBeGreaterThanOrEqual(NOW + 1000);
  });

  test.each([
    { route: 'connect', account: 'acct_unknown', outcome: 'ignored_unknown_account' },
    { route: 'connect', account: undefined, outcome: 'ignored_unknown_account' },
    { route: 'platform', account: undefined, outcome: 'ignored_type' },
    { route: 'platform', account: ACCOUNT, outcome: 'ignored_unknown_account' },
    { route: 'platform', account: 'acct_unknown', outcome: 'ignored_unknown_account' },
  ] as const)(
    'on the $route route for the account $account is $outcome and changes nothing',
    async ({ route, account, outcome }) => {
      const { t, organizationId } = await organizationWithAdmin();
      await insertAccount(t, organizationId);
      const before = await rows(t);

      expect(await deliver(t, route, { account })).toEqual({ status: 200, text: outcome });

      expect(await scheduledCount(t)).toBe(0);
      expect(await retrieves(t)).toEqual([]);
      expect(await rows(t)).toEqual(before);
    },
  );
});

describe('who may use them', () => {
  test('a league organizer, another organization’s admin, and a signed-out caller are refused', async () => {
    const { t, organizationId } = await organizationWithAdmin();
    await insertAccount(t, organizationId);
    const before = await rows(t);
    const callers = [
      await addMember(t, 'organizer', organizationId, 'leagueOrganizer'),
      await addMember(t, 'stranger', await addOrganization(t, 'Rockport')),
      t,
    ];

    for (const caller of callers) {
      const refused = { data: { code: 'FORBIDDEN' } };
      const args = { organizationId };
      await expect(caller.action(api.stripeConnect.startOnboarding, args)).rejects.toMatchObject(
        refused,
      );
      await expect(caller.query(api.stripeConnect.status, args)).rejects.toMatchObject(refused);
      await expect(caller.mutation(api.stripeConnect.checkStatus, args)).rejects.toMatchObject(
        refused,
      );
    }

    expect(await calls(t)).toEqual([]);
    expect(await scheduledCount(t)).toBe(0);
    expect(await rows(t)).toEqual(before);
  });
});
