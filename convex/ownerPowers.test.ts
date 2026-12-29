/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { insertPendingInvite } from './lib/inviteWrites';
import { insertMembership } from './lib/memberships';
import type { Role } from './lib/roles';
import { deleteUserRecord } from './lib/users';
import { addPlatformBill, NOW, stubPaymentEnv } from './paymentWorld.setup';
import { tournamentWorld, type Person, type TournamentWorld } from './tournamentWorld.setup';

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  stubPaymentEnv();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Caller = ReturnType<TournamentWorld['as']>;

const NEWCOMER = 'newcomer@example.test';

async function staffWorld() {
  const world = await tournamentWorld();
  const { t, a, b } = world;
  const more = await t.run(async (ctx) => {
    const member = async (name: string, organizationId: Id<'organizations'>, role: Role) => {
      const userId = await ctx.db.insert('users', {
        authUserId: name,
        name,
        adultConfirmedAt: 1,
      });
      const membershipId = await insertMembership(ctx, userId, organizationId, role);
      return { name, authUserId: name, userId, membershipId };
    };
    const leagueId = (await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) => q.eq('organizationId', a))
      .first())!._id;
    return {
      leagueId,
      foreignOwner: await member('foreign-owner', b, 'owner'),
      secondOwner: await member('second-owner', a, 'owner'),
      secondAdmin: await member('second-admin', a, 'admin'),
    };
  });
  return { ...world, ...more };
}

type World = Awaited<ReturnType<typeof staffWorld>>;

const membershipIn = (
  { t }: Pick<World, 't'>,
  organizationId: Id<'organizations'>,
  { userId }: Pick<Person, 'userId'>,
) =>
  t.run((ctx) =>
    ctx.db
      .query('memberships')
      .withIndex('by_userId_and_organizationId', (q) =>
        q.eq('userId', userId).eq('organizationId', organizationId),
      )
      .unique(),
  );

const roleOf = async (world: World, who: Pick<Person, 'userId'>) =>
  (await membershipIn(world, world.a, who))?.role;

/** Everything these functions write. */
const written = ({ t }: World) =>
  t.run(async (ctx) => ({
    memberships: await ctx.db.query('memberships').collect(),
    invites: await ctx.db.query('invites').collect(),
    organizations: await ctx.db.query('organizations').collect(),
    connectedAccounts: await ctx.db.query('connectedAccounts').collect(),
  }));

async function pendingInvite(
  { t, a }: World,
  role: Role,
  { leagueIds = [], revoked = false }: { leagueIds?: Id<'leagues'>[]; revoked?: boolean } = {},
): Promise<Id<'invites'>> {
  return t.run(async (ctx) => {
    const inviteId = await insertPendingInvite(ctx, {
      ...{ organizationId: a, email: NEWCOMER, role, leagueIds },
      ...{ tokenHash: `hash-${role}`, expiresAt: NOW + 7 * 24 * 60 * 60 * 1000 },
    });
    if (revoked) await ctx.db.patch('invites', inviteId, { status: 'revoked', revokedAt: NOW });
    return inviteId;
  });
}

const assignedTo = (world: World, role: Role) => (role === 'assigned' ? [world.leagueId] : []);

async function changeRole(
  world: World,
  caller: Caller,
  who: Pick<Person, 'userId'>,
  role: Role,
  { fromRole }: { fromRole?: Role } = {},
) {
  const membership = (await membershipIn(world, world.a, who))!;
  return caller.mutation(api.memberships.setRole, {
    membershipId: membership._id,
    fromRole: fromRole ?? membership.role,
    role,
    leagueIds: assignedTo(world, role),
    programIds: [],
  });
}

interface Row {
  what: string;
  /** Resolves to the press, so what it needs is written before the caller presses. */
  prepare: (world: World) => Promise<(caller: Caller) => Promise<unknown>>;
}

const inviteRows = (role: Role): Row[] => [
  {
    what: `invites.create, ${role}`,
    prepare: (world) =>
      Promise.resolve((caller) =>
        caller.action(api.invites.create, {
          ...{ organizationId: world.a, email: NEWCOMER, role },
          leagueIds: assignedTo(world, role),
        }),
      ),
  },
  {
    what: `invites.revoke, ${role}`,
    prepare: async (world) => {
      const leagueIds = assignedTo(world, role);
      const inviteId = await pendingInvite(world, role, { leagueIds });
      return (caller) => caller.mutation(api.invites.revoke, { inviteId });
    },
  },
  {
    what: `invites.restore, ${role}`,
    prepare: async (world) => {
      const leagueIds = assignedTo(world, role);
      const inviteId = await pendingInvite(world, role, { leagueIds, revoked: true });
      return (caller) => caller.mutation(api.invites.restore, { inviteId });
    },
  },
];

const setRoleRow = (
  from: 'secondOwner' | 'secondAdmin' | 'leagueOrganizer',
  to: Role,
  fromRole?: Role,
): Row => ({
  what: `memberships.setRole, ${from} to ${to}${fromRole ? `, sent as ${fromRole}` : ''}`,
  prepare: (world) =>
    Promise.resolve((caller) => changeRole(world, caller, world[from], to, { fromRole })),
});

const inOrganization = (
  what: string,
  press: (caller: Caller, args: { organizationId: Id<'organizations'> }) => Promise<unknown>,
): Row => ({
  what,
  prepare: ({ a }) => Promise.resolve((caller) => press(caller, { organizationId: a })),
});

const OWNER_ONLY: Row[] = [
  inOrganization('stripeConnect.startOnboarding', (caller, args) =>
    caller.action(api.stripeConnect.startOnboarding, args),
  ),
  inOrganization('stripeConnect.onboardingAdmin', (caller, args) =>
    caller.query(internal.stripeConnect.onboardingAdmin, args),
  ),
  inOrganization('stripeConnect.ensureRow', (caller, args) =>
    caller.mutation(internal.stripeConnect.ensureRow, { ...args, contactEmail: NEWCOMER }),
  ),
  ...inviteRows('owner'),
  ...inviteRows('admin'),
  setRoleRow('secondOwner', 'admin'),
  setRoleRow('secondOwner', 'assigned'),
  setRoleRow('secondAdmin', 'owner'),
  setRoleRow('secondAdmin', 'assigned'),
  setRoleRow('leagueOrganizer', 'owner'),
  setRoleRow('leagueOrganizer', 'admin'),
];

const OWNER_AND_ADMIN: Row[] = [
  ...inviteRows('assigned'),
  setRoleRow('leagueOrganizer', 'assigned'),
  inOrganization('stripeConnect.status', (caller, args) =>
    caller.query(api.stripeConnect.status, args),
  ),
  inOrganization('stripeConnect.checkStatus', (caller, args) =>
    caller.mutation(api.stripeConnect.checkStatus, args),
  ),
  inOrganization('billing.nextBill', (caller, args) => caller.query(api.billing.nextBill, args)),
  inOrganization('billing.platformBills', (caller, args) =>
    caller.query(api.billing.platformBills, args),
  ),
  inOrganization('payments.openDisputes', (caller, args) =>
    caller.query(api.payments.openDisputes, args),
  ),
];

const REFUSED = /Not allowed|Sign in required|FORBIDDEN/;

async function expectRefused(world: World, press: () => Promise<unknown>, who: string) {
  const before = await written(world);
  await expect(press(), who).rejects.toThrow(REFUSED);
  expect(await written(world), who).toEqual(before);
}

/** The callers that no row lets in. */
const outsidersOf = (world: World): [string, Caller][] => [
  ['a manager', world.as(world.otherOrganizer)],
  ['another organization’s owner', world.as(world.foreignOwner)],
  ['a signed-out caller', world.t],
];

describe('what only an owner may do', () => {
  test.each(OWNER_ONLY)('$what: an owner, and nobody else', async ({ prepare }) => {
    const world = await staffWorld();
    const press = await prepare(world);
    const admin: [string, Caller] = ['an admin', world.as(world.admin)];
    for (const [who, caller] of [admin, ...outsidersOf(world)]) {
      await expectRefused(world, () => press(caller), who);
    }
    await press(world.as(world.owner));
  });

  test.each([
    { target: 'secondOwner', fromRole: 'owner' },
    { target: 'secondOwner', fromRole: 'assigned' },
    { target: 'secondAdmin', fromRole: 'admin' },
    { target: 'secondAdmin', fromRole: 'assigned' },
  ] as const)(
    'an admin who sends $fromRole as the role of the $target is refused before anything is compared',
    async ({ target, fromRole }) => {
      const world = await staffWorld();
      await expectRefused(
        world,
        () => changeRole(world, world.as(world.admin), world[target], 'assigned', { fromRole }),
        target,
      );
    },
  );

  test.each(['owner', 'admin', 'assigned'] as const)(
    'an admin can’t make themselves %s',
    async (role) => {
      const world = await staffWorld();
      await expectRefused(
        world,
        () => changeRole(world, world.as(world.admin), world.admin, role),
        role,
      );
    },
  );

  test.each(['admin', 'assigned'] as const)(
    'an owner can’t make themselves %s, also with another owner',
    async (role) => {
      const world = await staffWorld();
      const before = await written(world);
      const press = changeRole(world, world.as(world.owner), world.owner, role);
      await expect(press).rejects.toMatchObject({ data: { code: 'ownRole' } });
      expect(await written(world)).toEqual(before);
    },
  );

  test('an owner made an admin can’t change the owner who did it, from a page read before', async () => {
    const world = await staffWorld();
    await changeRole(world, world.as(world.owner), world.secondOwner, 'admin');
    await expectRefused(
      world,
      () => changeRole(world, world.as(world.secondOwner), world.owner, 'admin'),
      'the former owner',
    );
    expect(await roleOf(world, world.owner)).toBe('owner');
  });
});

describe('what an owner and an admin may do', () => {
  test.each(
    OWNER_AND_ADMIN.flatMap((row) =>
      (['owner', 'admin'] as const).map((role) => ({ ...row, role })),
    ),
  )('$what: an $role, and no outsider', async ({ prepare, role }) => {
    const world = await staffWorld();
    const press = await prepare(world);
    for (const [who, caller] of outsidersOf(world)) {
      await expectRefused(world, () => press(caller), who);
    }
    await press(world.as(world[role]));
  });

  test('the invoice link of a bill goes to an owner only', async () => {
    const world = await staffWorld();
    const hostedInvoiceUrl = 'https://invoice.example.test/in_1';
    await addPlatformBill(world, { hostedInvoiceUrl });
    const answers = async (who: Pick<Person, 'authUserId' | 'name'>) =>
      JSON.stringify([
        await world.as(who).query(api.billing.platformBills, { organizationId: world.a }),
        await world.as(who).query(api.organizations.getAdminContext, { slug: 'org-a' }),
      ]);
    expect((await answers(world.owner)).split(hostedInvoiceUrl)).toHaveLength(3);
    expect(await answers(world.admin)).not.toContain('invoice.example.test');
  });
});

describe('an organization keeps an owner when an account is deleted', () => {
  const deleteAccount = ({ t }: World, { authUserId }: Pick<Person, 'authUserId'>) =>
    t.run((ctx) => deleteUserRecord(ctx, authUserId));

  const staffCountOf = ({ t, a }: World) =>
    t.run(async (ctx) => (await ctx.db.get('organizations', a))!.staffCount);

  /** `tournamentWorld` inserts its rows without the counter. */
  const countStaff = ({ t, a }: World) =>
    t.run(async (ctx) => {
      const rows = await ctx.db
        .query('memberships')
        .withIndex('by_organizationId', (q) => q.eq('organizationId', a))
        .collect();
      await ctx.db.patch('organizations', a, { staffCount: rows.length });
      return rows.length;
    });

  const remove = async (world: World, ...people: Pick<Person, 'userId'>[]) => {
    for (const who of people) {
      const { _id } = (await membershipIn(world, world.a, who))!;
      await world.t.run((ctx) => ctx.db.delete('memberships', _id));
    }
  };

  const ownersOf = async ({ t, a }: World) =>
    (await t.run((ctx) => ctx.db.query('memberships').collect()))
      .filter(({ organizationId, role }) => organizationId === a && role === 'owner')
      .map(({ userId }) => userId);

  test('the last owner’s: the admin on the staff longest becomes owner', async () => {
    const world = await staffWorld();
    await remove(world, world.secondOwner);
    const before = await countStaff(world);
    await deleteAccount(world, world.owner);
    expect(await ownersOf(world)).toEqual([world.admin.userId]);
    expect(await roleOf(world, world.secondAdmin)).toBe('admin');
    expect(await staffCountOf(world)).toBe(before - 1);
    expect(await world.t.run((ctx) => ctx.db.get('users', world.owner.userId))).toBeNull();
    expect(console.error).not.toHaveBeenCalled();
  });

  test('one of two owners’: nobody is promoted', async () => {
    const world = await staffWorld();
    await deleteAccount(world, world.owner);
    expect(await ownersOf(world)).toEqual([world.secondOwner.userId]);
    expect(await roleOf(world, world.admin)).toBe('admin');
  });

  test('an admin’s or a manager’s: nobody is promoted, also with no owner', async () => {
    const world = await staffWorld();
    await remove(world, world.owner, world.secondOwner);
    for (const who of [world.admin, world.leagueOrganizer]) await deleteAccount(world, who);
    expect(await ownersOf(world)).toEqual([]);
  });

  test('the last owner’s, with only managers left: nobody is promoted, and appointOwner names a member', async () => {
    const world = await staffWorld();
    await remove(world, world.secondOwner, world.admin, world.secondAdmin);
    await deleteAccount(world, world.owner);
    expect(await ownersOf(world)).toEqual([]);
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [`organization_without_owner organization=${world.a}`],
    ]);

    const appoint = ({ userId }: Pick<Person, 'userId'>) =>
      world.t.mutation(internal.memberships.appointOwner, { organizationId: world.a, userId });
    for (const outsider of [world.stranger, world.foreignOwner]) {
      await expect(appoint(outsider)).rejects.toThrow(/Only a member/);
    }
    expect(await ownersOf(world)).toEqual([]);
    await appoint(world.leagueOrganizer);
    expect(await membershipIn(world, world.a, world.leagueOrganizer)).toMatchObject({
      role: 'owner',
      leagueIds: [],
    });
  });

  test('of several organizations: each last owner is replaced in their own', async () => {
    const world = await staffWorld();
    await world.t.run((ctx) => insertMembership(ctx, world.owner.userId, world.b, 'owner'));
    await remove(world, world.secondOwner);
    await deleteAccount(world, world.owner);
    expect(await ownersOf(world)).toEqual([world.admin.userId]);
    expect((await membershipIn(world, world.b, world.foreignAdmin))?.role).toBe('admin');
    expect((await membershipIn(world, world.b, world.foreignOwner))?.role).toBe('owner');
  });
});
