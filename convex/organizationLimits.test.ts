/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { deleteMembership, insertMembership } from './lib/memberships';
import { CONNECTED_ACCOUNTS_PER_USER, ORGANIZATIONS_PER_USER } from './lib/organizationLimits';
import type { Role } from './lib/roles';
import { insertOrganization } from './lib/tenantWrites';
import {
  addPlatformBill,
  DAY,
  MINUTE,
  NOW,
  refusal,
  sendBillEvent,
  SITE_URL,
  stubPaymentEnv,
} from './paymentWorld.setup';
import { tournamentWorld, type Person, type TournamentWorld } from './tournamentWorld.setup';

const WINDOW = 30 * DAY;
const NEW = { name: 'New Club', slug: 'new-club' };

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

let sequence = 0;

interface Created {
  by?: Person;
  createdAt?: number;
}

/** An organization with no bill and no connected account. */
const addOrganization = ({ t }: TournamentWorld, created: Created = {}, name = 'Other Club') =>
  t.run(async (ctx) => {
    sequence += 1;
    const organizationId = await insertOrganization(ctx, { name, slug: `club-${sequence}` });
    await ctx.db.patch('organizations', organizationId, {
      ...(created.by && { createdByUserId: created.by.userId }),
      ...(created.createdAt !== undefined && { createdAt: created.createdAt }),
    });
    return organizationId;
  });

const join = (
  { t }: TournamentWorld,
  who: Person,
  organizationId: Id<'organizations'>,
  role: Role = 'owner',
) => t.run((ctx) => insertMembership(ctx, who.userId, organizationId, role));

const leave = ({ t }: TournamentWorld, who: Person, organizationId: Id<'organizations'>) =>
  t.run(async (ctx) => {
    const membership = await ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) =>
        q.eq('userId', who.userId).eq('organizationId', organizationId),
      )
      .unique();
    await deleteMembership(ctx, membership!);
  });

/** The connected account of an organization that `by` does not run any more. */
const addAccount = async (world: TournamentWorld, { by, createdAt }: Created) => {
  const organizationId = await addOrganization(world);
  await world.t.run((ctx) =>
    ctx.db.insert('connectedAccounts', {
      organizationId,
      stripeAccountId: `acct_${organizationId}`,
      contactEmail: 'admin@example.test',
      ...{ status: 'active', requirementsDue: [], linkAttempts: 1, checkFailed: false },
      updatedAt: NOW,
      ...(by && { createdByUserId: by.userId }),
      ...(createdAt !== undefined && { createdAt }),
    }),
  );
};

/** A new organization of the person, to press Connect Stripe on. */
async function unconnected(world: TournamentWorld, who: Person) {
  const organizationId = await addOrganization(world);
  await join(world, who, organizationId);
  return organizationId;
}

const create = ({ as }: TournamentWorld, who: Person, organization = NEW) =>
  as(who).mutation(api.organizations.create, organization);

const connect = ({ as }: TournamentWorld, who: Person, organizationId: Id<'organizations'>) =>
  as(who).action(api.stripeConnect.startOnboarding, { organizationId });

const written = ({ t }: TournamentWorld) =>
  t.run(async (ctx) => ({
    organizations: await ctx.db.query('organizations').collect(),
    memberships: await ctx.db.query('memberships').collect(),
    connectedAccounts: await ctx.db.query('connectedAccounts').collect(),
    stripeCalls: await ctx.db.query('testStripeCalls').collect(),
  }));

/** The refusal of a press that wrote nothing and called nothing. */
async function refused(world: TournamentWorld, press: () => Promise<unknown>): Promise<unknown> {
  const before = await written(world);
  const data = await refusal(press());
  expect(await written(world)).toEqual(before);
  return data;
}

const callsTo = async ({ t }: TournamentWorld, operation: string) =>
  (await t.query(internal.testing.readStripeCalls)).filter((call) => call.operation === operation);

/** Each thing a user can open to leave a bill behind. */
const WAYS = [
  {
    way: 'create an organization',
    code: 'organization_limit',
    limit: ORGANIZATIONS_PER_USER,
    add: async (world: TournamentWorld, created: Created) => {
      await addOrganization(world, created);
    },
    prepare: (world: TournamentWorld, who: Person) => Promise.resolve(() => create(world, who)),
  },
  {
    way: 'connect Stripe',
    code: 'connected_account_limit',
    limit: CONNECTED_ACCOUNTS_PER_USER,
    add: addAccount,
    prepare: async (world: TournamentWorld, who: Person) => {
      const organizationId = await unconnected(world, who);
      return () => connect(world, who, organizationId);
    },
  },
];

describe.each(WAYS)('$way', ({ code, limit, add, prepare }) => {
  test('refused at the limit, with when the oldest one stops counting', async () => {
    const world = await tournamentWorld();
    const by = world.stranger;
    const oldest = NOW - 20 * DAY;
    for (let age = 0; age < limit - 1; age++) await add(world, { by, createdAt: NOW - age * DAY });
    const press = await prepare(world, by);
    await add(world, { by, createdAt: oldest });
    expect(await refused(world, press)).toEqual({
      ...{ code, limit, windowDays: 30 },
      retryAt: oldest + WINDOW,
    });
  });

  test('let through one below the limit', async () => {
    const world = await tournamentWorld();
    const by = world.stranger;
    for (let age = 0; age < limit - 1; age++) await add(world, { by, createdAt: NOW - age * DAY });
    await (
      await prepare(world, by)
    )();
  });

  test('let through from the moment the refusal named, and not before', async () => {
    const world = await tournamentWorld();
    const by = world.stranger;
    const oldest = NOW - WINDOW + MINUTE;
    for (let at = 0; at < limit; at++) await add(world, { by, createdAt: oldest + at });
    const press = await prepare(world, by);
    vi.setSystemTime(oldest + WINDOW - 1);
    expect(await refused(world, press)).toMatchObject({ code, retryAt: oldest + WINDOW });
    vi.setSystemTime(oldest + WINDOW);
    await press();
  });

  test('over the limit, names when enough of them stop counting', async () => {
    const world = await tournamentWorld();
    const by = world.stranger;
    for (let age = 0; age <= limit; age++) await add(world, { by, createdAt: NOW - age * DAY });
    expect(await refused(world, await prepare(world, by))).toMatchObject({
      retryAt: NOW - (limit - 1) * DAY + WINDOW,
    });
  });

  test('counts nobody else’s, and none from before the creator was stored', async () => {
    const world = await tournamentWorld();
    for (let at = 0; at < limit; at++) {
      await add(world, { by: world.rival, createdAt: NOW });
      await add(world, {});
    }
    await (
      await prepare(world, world.stranger)
    )();
  });

  test.each([
    { role: 'owner', status: 'past_due', mayPay: true },
    { role: 'owner', status: 'uncollectible', mayPay: true },
    { role: 'admin', status: 'past_due', mayPay: false },
    { role: 'admin', status: 'uncollectible', mayPay: false },
  ] as const)(
    'refused to an $role of an organization with a bill that is $status, which it names, with whether they may pay it',
    async ({ role, status, mayPay }) => {
      const world = await tournamentWorld();
      const press = await prepare(world, world[role]);
      await addPlatformBill(world, { status });
      expect(await refused(world, press)).toEqual({
        code: 'platform_bill_past_due',
        organization: { name: 'Org A', slug: 'org-a', mayPay },
      });
    },
  );

  test.each(['draft', 'open', 'paid', 'void'] as const)(
    'let through while the bill is %s',
    async (status) => {
      const world = await tournamentWorld();
      const press = await prepare(world, world.admin);
      await addPlatformBill(world, { status });
      await press();
    },
  );

  test('let through once the bill is paid', async () => {
    const world = await tournamentWorld();
    const press = await prepare(world, world.admin);
    const platformBillId = await addPlatformBill(world);
    await refused(world, press);
    expect(await sendBillEvent(world, platformBillId, 'paid')).toBe('applied');
    await press();
  });

  test('let through once the owner clears an uncollectible bill', async () => {
    const world = await tournamentWorld();
    const press = await prepare(world, world.admin);
    const platformBillId = await addPlatformBill(world, { status: 'uncollectible' });
    await refused(world, press);
    await world.t.mutation(internal.billing.clearRestriction, { platformBillId });
    await press();
  });

  test('at the limit with a past-due bill, says to pay', async () => {
    const world = await tournamentWorld();
    const by = world.admin;
    for (let at = 0; at < limit; at++) await add(world, { by, createdAt: NOW });
    const press = await prepare(world, by);
    await addPlatformBill(world);
    expect(await refused(world, press)).toMatchObject({ code: 'platform_bill_past_due' });
  });

  test('names the first by name of several, ignoring case', async () => {
    const world = await tournamentWorld();
    const press = await prepare(world, world.admin);
    await addPlatformBill(world);
    for (const name of ['Zebra Club', 'alpha Club', 'Beta Club']) {
      const organizationId = await addOrganization(world, {}, name);
      await join(world, world.admin, organizationId);
      await addPlatformBill(world, { organizationId });
    }
    expect(await refused(world, press)).toMatchObject({ organization: { name: 'alpha Club' } });
  });

  test('a past-due bill holds back only the owners, the admins, and the creator', async () => {
    const world = await tournamentWorld();
    await addPlatformBill(world);
    for (const who of [world.leagueOrganizer, world.foreignAdmin]) {
      const press = await prepare(world, who);
      await (code === 'organization_limit'
        ? create(world, who, { name: who.name, slug: who.name })
        : press());
    }
  });

  test.each([
    { now: 'has left', role: null },
    { now: 'is a manager there', role: 'assigned' as const },
  ])('refused to its creator, who $now, with no name', async ({ role }) => {
    const world = await tournamentWorld();
    const by = world.stranger;
    const press = await prepare(world, by);
    // From long before the window: a bill holds back its creator however old the organization is.
    const organizationId = await addOrganization(world, { by, createdAt: NOW - 400 * DAY });
    await join(world, by, organizationId);
    await addPlatformBill(world, { organizationId });
    expect(await refused(world, press)).toHaveProperty('organization');
    await leave(world, by, organizationId);
    if (role) await join(world, by, organizationId, role);
    expect(await refused(world, press)).toEqual({ code: 'platform_bill_past_due' });
  });

  test('names the one they can pay before one they only created', async () => {
    const world = await tournamentWorld();
    const press = await prepare(world, world.admin);
    const created = { by: world.admin, createdAt: NOW - 400 * DAY };
    const organizationId = await addOrganization(world, created, 'Aardvark Club');
    await addPlatformBill(world, { organizationId });
    await addPlatformBill(world);
    expect(await refused(world, press)).toMatchObject({ organization: { name: 'Org A' } });
  });
});

describe('what is stored', () => {
  test('organizations.create stores who created it and when, and the fourth in a row is refused', async () => {
    const world = await tournamentWorld();
    const { stranger } = world;
    for (let at = 0; at < ORGANIZATIONS_PER_USER; at++) {
      vi.setSystemTime(NOW + at * DAY);
      await create(world, stranger, { name: `Club ${at}`, slug: `mine-${at}` });
    }
    const { organizations } = await written(world);
    expect(organizations.at(-1)).toMatchObject({
      createdByUserId: stranger.userId,
      createdAt: NOW + (ORGANIZATIONS_PER_USER - 1) * DAY,
    });
    expect(await refused(world, () => create(world, stranger))).toMatchObject({
      code: 'organization_limit',
      retryAt: NOW + WINDOW,
    });
  });

  test('startOnboarding stores the owner whose press made the row, and Continue setup keeps them', async () => {
    const world = await tournamentWorld();
    const organizationId = await unconnected(world, world.stranger);
    await join(world, world.rival, organizationId);
    await connect(world, world.stranger, organizationId);
    vi.setSystemTime(NOW + DAY);
    await connect(world, world.rival, organizationId);
    const { connectedAccounts } = await written(world);
    expect(connectedAccounts[0].createdAt).toBeLessThan(NOW + MINUTE);
    expect(connectedAccounts).toMatchObject([
      { organizationId, createdByUserId: world.stranger.userId },
    ]);
  });
});

describe('an organization that has its connected account row', () => {
  test('Continue setup opens the link at the limit and with a past-due bill', async () => {
    const world = await tournamentWorld();
    const by = world.stranger;
    const organizationId = await unconnected(world, by);
    await connect(world, by, organizationId);
    for (let at = 0; at < CONNECTED_ACCOUNTS_PER_USER; at++) {
      await addAccount(world, { by, createdAt: NOW });
    }
    await addPlatformBill(world, { organizationId });
    expect((await connect(world, by, organizationId)).url).toContain(SITE_URL);
    expect(await callsTo(world, 'accountLinks.create')).toHaveLength(2);
  });

  test('a first press that Stripe did not answer can be pressed again at the limit', async () => {
    const world = await tournamentWorld();
    const by = world.stranger;
    const organizationId = await unconnected(world, by);
    await world.as(by).mutation(internal.stripeConnect.ensureRow, {
      organizationId,
      contactEmail: 'stranger@example.test',
    });
    for (let at = 0; at < CONNECTED_ACCOUNTS_PER_USER; at++) {
      await addAccount(world, { by, createdAt: NOW });
    }
    await connect(world, by, organizationId);
    expect(await callsTo(world, 'accounts.create')).toHaveLength(1);
  });
});

test('two presses at once on two organizations open one account below the limit', async () => {
  const world = await tournamentWorld();
  const by = world.stranger;
  for (let at = 1; at < CONNECTED_ACCOUNTS_PER_USER; at++) {
    await addAccount(world, { by, createdAt: NOW - DAY });
  }
  const pressed = [await unconnected(world, by), await unconnected(world, by)];
  const before = (await written(world)).connectedAccounts.length;

  const results = await Promise.all(
    pressed.map((organizationId) => refusal(connect(world, by, organizationId))),
  );

  expect(results).toEqual(
    expect.arrayContaining([
      'no refusal',
      expect.objectContaining({ code: 'connected_account_limit' }),
    ]),
  );
  expect((await written(world)).connectedAccounts).toHaveLength(before + 1);
  expect(await callsTo(world, 'accounts.create')).toHaveLength(1);
});

test('nobody but an owner learns why Connect Stripe would be refused', async () => {
  const world = await tournamentWorld();
  const organizationId = await addOrganization(world, { by: world.stranger, createdAt: NOW });
  await addPlatformBill(world, { organizationId });
  const press = () =>
    world.as(world.stranger).mutation(internal.stripeConnect.ensureRow, {
      organizationId,
      contactEmail: 'stranger@example.test',
    });
  expect(await refused(world, press)).toEqual({ code: 'FORBIDDEN' });
});

test('a user in more organizations than one check reads creates one, unless one they created has a past-due bill', async () => {
  const world = await tournamentWorld();
  const by = world.stranger;
  await world.t.run(async (ctx) => {
    for (let at = 0; at < 250; at++) {
      const organization = { name: `Club ${at}`, slug: `many-${at}` };
      const organizationId = await insertOrganization(ctx, organization);
      await insertMembership(ctx, by.userId, organizationId, 'owner');
    }
  });
  await create(world, by, { name: 'Last Club', slug: 'last-club' });
  const last = (await written(world)).organizations.at(-1)!;
  await addPlatformBill(world, { organizationId: last._id });
  expect(await refused(world, () => create(world, by))).toEqual({
    code: 'platform_bill_past_due',
    organization: { name: 'Last Club', slug: 'last-club', mayPay: true },
  });
});
