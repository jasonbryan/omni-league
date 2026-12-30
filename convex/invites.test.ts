/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, components } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { INVITE_LIFETIME_MS, INVITE_MESSAGES, INVITE_RESTORE_WINDOW_MS } from './lib/inviteInput';
import { hashInviteToken } from './lib/inviteToken';
import { insertMembership } from './lib/memberships';
import { insertSeason, insertTenant, defaultDivision } from './lib/tenantWrites';
import schema from './schema';
import { insertTournamentProgram, modules } from './test.setup';

const NOW = Date.UTC(2026, 9, 11, 12, 0, 0);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

type Role = 'owner' | 'admin' | 'assigned';

async function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  const ids = await t.run(async (ctx) => {
    const organizationA = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [{ name: 'Alpha Field', address: '1 Alpha St' }],
      leagues: [
        {
          name: 'Coed 7v7',
          sport: 'soccer',
          locations: ['Alpha Field'],
          division: defaultDivision('soccer'),
        },
        {
          name: 'Sand 2s',
          sport: 'beachVolleyball',
          locations: ['Alpha Field'],
          division: defaultDivision('beachVolleyball'),
        },
      ],
    });
    const organizationB = await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [{ name: 'B Field', address: '9 B St' }],
      leagues: [
        {
          name: 'Other Sand',
          sport: 'beachVolleyball',
          locations: ['B Field'],
          division: defaultDivision('beachVolleyball'),
        },
      ],
    });
    const leagueIn = async (organizationId: Id<'organizations'>, name: string) =>
      (await ctx.db
        .query('leagues')
        .withIndex('by_organizationId_and_name', (q) =>
          q.eq('organizationId', organizationId).eq('name', name),
        )
        .unique())!._id;
    const person = async (
      authUserId: string,
      membership: {
        organizationId: Id<'organizations'>;
        role: Role;
        leagueIds?: Id<'leagues'>[];
      } | null,
    ) => {
      const now = Date.now();
      const account = (await ctx.runMutation(components.betterAuth.adapter.create, {
        input: {
          model: 'user',
          data: {
            name: authUserId,
            email: `${authUserId}@example.test`,
            emailVerified: false,
            createdAt: now,
            updatedAt: now,
          },
        },
      } as never)) as { _id: string };
      const userId = await ctx.db.insert('users', {
        authUserId: account._id,
        name: authUserId,
        adultConfirmedAt: 1,
      });
      if (membership) {
        await ctx.db.insert('memberships', {
          userId,
          organizationId: membership.organizationId,
          role: membership.role,
          leagueIds: membership.leagueIds ?? [],
        });
      }
      return { authUserId: account._id, userId };
    };
    const coed = await leagueIn(organizationA, 'Coed 7v7');
    const sand = await leagueIn(organizationA, 'Sand 2s');
    const other = await leagueIn(organizationB, 'Other Sand');
    const seasonOf = async (leagueId: Id<'leagues'>, name: string, slug: string) =>
      insertSeason(
        ctx,
        (await ctx.db.get('leagues', leagueId))!,
        {
          name,
          slug,
          startDate: '2030-06-01',
          endDate: '2030-08-30',
          registrationDeadline: '2030-05-20',
          playersPerSide: 4,
          minimumRosterSize: 4,
        },
        'published',
      );
    return {
      organizationA,
      organizationB,
      coed,
      sand,
      other,
      coedFall: await seasonOf(coed, 'Fall 2030', 'fall-2030'),
      otherFall: await seasonOf(other, 'Fall 2030', 'fall-2030'),
      gulf: await insertTournamentProgram(
        ctx,
        organizationA,
        'Gulf Coast Beach Open',
        'gulf-coast-beach-open',
      ),
      winter: await insertTournamentProgram(ctx, organizationA, 'Winter Classic', 'winter-classic'),
      tournamentB: await insertTournamentProgram(ctx, organizationB, 'B Open', 'b-open'),
      coedProgram: (await ctx.db.get('leagues', coed))!.programId,
      ownerA: await person('owner-a', { organizationId: organizationA, role: 'owner' }),
      organizerA: await person('organizer-a', {
        organizationId: organizationA,
        role: 'assigned',
        leagueIds: [coed],
      }),
      ownerB: await person('owner-b', { organizationId: organizationB, role: 'owner' }),
      stranger: await person('stranger', null),
    };
  });
  const as = (who: { authUserId: string }) => t.withIdentity(identity(who.authUserId));
  return {
    t,
    ...ids,
    asOwnerA: as(ids.ownerA),
    asOrganizerA: as(ids.organizerA),
    asOwnerB: as(ids.ownerB),
    asStranger: as(ids.stranger),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

type StaffCtx = Parameters<Parameters<Setup['t']['run']>[0]>[0];

async function addStaff(
  ctx: StaffCtx,
  organizationId: Id<'organizations'>,
  name: string,
  role: Role,
) {
  const now = Date.now();
  const account = (await ctx.runMutation(components.betterAuth.adapter.create, {
    input: {
      model: 'user',
      data: {
        name,
        email: `${name}@example.test`,
        emailVerified: false,
        createdAt: now,
        updatedAt: now,
      },
    },
  } as never)) as { _id: string };
  const userId = await ctx.db.insert('users', {
    authUserId: account._id,
    name,
    adultConfirmedAt: 1,
  });
  await insertMembership(ctx, userId, organizationId, role);
  return { authUserId: account._id, userId };
}

async function staffOf(s: Setup, slug: string, names: string[]) {
  const { organizationId, accounts } = await s.t.run(async (ctx) => {
    const organizationId = await insertTenant(ctx, {
      organization: { name: slug, slug },
      locations: [],
      leagues: [],
    });
    const accounts: Record<string, { authUserId: string; userId: Id<'users'> }> = {};
    for (const [index, name] of names.entries()) {
      accounts[name] = await addStaff(
        ctx,
        organizationId,
        name,
        index === 0 ? 'admin' : 'assigned',
      );
    }
    return { organizationId, accounts };
  });
  return {
    organizationId,
    accounts,
    asAdmin: s.t.withIdentity(identity(accounts[names[0]].authUserId)),
  };
}

const invite = (
  s: Setup,
  email: string,
  role: Role = 'admin',
  leagueIds: Id<'leagues'>[] = [],
  programIds?: Id<'programs'>[],
) =>
  s.asOwnerA.action(api.invites.create, {
    organizationId: s.organizationA,
    email,
    role,
    leagueIds,
    ...(programIds && { programIds }),
  });

const allInvites = (s: Setup) => s.t.run((ctx) => ctx.db.query('invites').collect());

const sha256Hex = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

function base64urlBytes(text: string): Uint8Array {
  const padded = text.replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '=')), (c) =>
    c.charCodeAt(0),
  );
}

describe('invites.create', () => {
  test('stores a pending manager invite and returns a 256-bit token once', async () => {
    const s = await setup();
    const result = await invite(s, '  Dana@Example.COM ', 'assigned', [s.coed]);
    expect(result.expiresAt).toBe(NOW + INVITE_LIFETIME_MS);
    expect(INVITE_LIFETIME_MS).toBe(14 * 24 * 60 * 60 * 1000);
    expect(base64urlBytes(result.token)).toHaveLength(32);
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const rows = await allInvites(s);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      _id: result.inviteId,
      organizationId: s.organizationA,
      email: 'dana@example.com',
      role: 'assigned',
      leagueIds: [s.coed],
      status: 'pending',
      expiresAt: NOW + INVITE_LIFETIME_MS,
    });
    expect(rows[0].tokenHash).toBe(await sha256Hex(result.token));
    expect(JSON.stringify(rows[0])).not.toContain(result.token);
    const memberships = await s.t.run((ctx) => ctx.db.query('memberships').collect());
    expect(memberships).toHaveLength(3);
  });

  test('makes a different token for each invite', async () => {
    const s = await setup();
    const first = await invite(s, 'one@example.com');
    const second = await invite(s, 'two@example.com');
    expect(first.token).not.toBe(second.token);
    const [a, b] = await allInvites(s);
    expect(a.tokenHash).not.toBe(b.tokenHash);
  });

  test('accepts an admin invite with no leagues', async () => {
    const s = await setup();
    await invite(s, 'boss@example.com', 'admin');
    expect((await allInvites(s))[0]).toMatchObject({ role: 'admin', leagueIds: [] });
  });

  test('refuses an admin invite that carries leagues', async () => {
    const s = await setup();
    await expect(invite(s, 'boss@example.com', 'admin', [s.coed])).rejects.toThrow();
    expect(await allInvites(s)).toEqual([]);
  });

  test('refuses a manager invite with no league', async () => {
    const s = await setup();
    await expect(invite(s, 'x@example.com', 'assigned', [])).rejects.toMatchObject({
      data: { field: 'leagues', code: 'leaguesEmpty', message: INVITE_MESSAGES.leaguesEmpty },
    });
    expect(await allInvites(s)).toEqual([]);
  });

  test('refuses a league of another organization and one that does not exist', async () => {
    const s = await setup();
    await expect(invite(s, 'x@example.com', 'assigned', [s.other])).rejects.toThrow(/Not allowed/);
    await expect(invite(s, 'x@example.com', 'assigned', [s.coed, s.other])).rejects.toThrow(
      /Not allowed/,
    );
    expect(await allInvites(s)).toEqual([]);
  });

  describe('with programs', () => {
    test('stores a tournament-only manager invite, and a league invite keeps no programIds', async () => {
      const s = await setup();
      await invite(s, 'dana@example.com', 'assigned', [], [s.gulf]);
      await invite(s, 'eli@example.com', 'assigned', [s.coed]);
      const [tournamentOnly, leagueOnly] = await allInvites(s);
      expect(tournamentOnly).toMatchObject({ leagueIds: [], programIds: [s.gulf] });
      expect(leagueOnly.leagueIds).toEqual([s.coed]);
      expect('programIds' in leagueOnly).toBe(false);
    });

    test('stores leagues and tournaments together, each once', async () => {
      const s = await setup();
      await invite(s, 'dana@example.com', 'assigned', [s.coed], [s.gulf, s.winter, s.gulf]);
      expect((await allInvites(s))[0]).toMatchObject({
        leagueIds: [s.coed],
        programIds: [s.gulf, s.winter],
      });
    });

    test('refuses a program of another organization, one that does not exist, and a mix that holds one', async () => {
      const s = await setup();
      const gone = await s.t.run(async (ctx) => {
        const id = await insertTournamentProgram(ctx, s.organizationA, 'Gone', 'gone');
        await ctx.db.delete('programs', id);
        return id;
      });
      for (const programIds of [[s.tournamentB], [gone], [s.gulf, s.tournamentB]]) {
        await expect(invite(s, 'x@example.com', 'assigned', [], programIds)).rejects.toThrow(
          /Not allowed/,
        );
      }
      expect(await allInvites(s)).toEqual([]);
    });

    test('refuses a program of type league, even one of the organization’s own leagues', async () => {
      const s = await setup();
      await expect(invite(s, 'x@example.com', 'assigned', [], [s.coedProgram])).rejects.toThrow(
        /Not allowed/,
      );
      await expect(
        invite(s, 'x@example.com', 'assigned', [s.coed], [s.gulf, s.coedProgram]),
      ).rejects.toThrow(/Not allowed/);
      expect(await allInvites(s)).toEqual([]);
    });

    test('refuses an admin invite that carries programs', async () => {
      const s = await setup();
      await expect(invite(s, 'x@example.com', 'admin', [], [s.gulf])).rejects.toThrow();
      expect(await allInvites(s)).toEqual([]);
    });

    test('refuses a manager invite with neither a league nor a tournament', async () => {
      const s = await setup();
      await expect(invite(s, 'x@example.com', 'assigned', [], [])).rejects.toMatchObject({
        data: {
          field: 'leagues',
          code: 'leaguesEmpty',
          message: 'Choose at least one league, season, or tournament.',
        },
      });
    });

    test('only an admin may assign: the unauthenticated, an organizer assigned to the tournament, a non-member, and another organization’s admin are refused', async () => {
      const s = await setup();
      await s.t.run(async (ctx) => {
        const membership = (await ctx.db
          .query('memberships')
          .withIndex('by_userId_and_organizationId', (q) => q.eq('userId', s.organizerA.userId))
          .unique())!;
        await ctx.db.patch('memberships', membership._id, { programIds: [s.gulf] });
      });
      const args = {
        organizationId: s.organizationA,
        email: 'dana@example.com',
        role: 'assigned' as const,
        leagueIds: [],
        programIds: [s.gulf],
      };
      await expect(s.t.action(api.invites.create, args)).rejects.toThrow(/Sign in required/);
      await expect(s.asOrganizerA.action(api.invites.create, args)).rejects.toThrow(/Not allowed/);
      await expect(s.asStranger.action(api.invites.create, args)).rejects.toThrow(/Not allowed/);
      await expect(s.asOwnerB.action(api.invites.create, args)).rejects.toThrow(/Not allowed/);
      expect(await allInvites(s)).toEqual([]);
    });
  });

  test('refuses an empty or malformed email', async () => {
    const s = await setup();
    await expect(invite(s, '   ')).rejects.toMatchObject({
      data: { field: 'email', code: 'emailEmpty' },
    });
    for (const bad of ['dana', 'dana@', '@example.com', 'a b@example.com', 'dana@example']) {
      await expect(invite(s, bad)).rejects.toMatchObject({
        data: { field: 'email', code: 'emailInvalid', message: INVITE_MESSAGES.emailInvalid },
      });
    }
    expect(await allInvites(s)).toEqual([]);
  });

  test('refuses an address that belongs to a current member, whatever its case', async () => {
    const s = await setup();
    await expect(invite(s, 'Organizer-A@Example.test', 'admin')).rejects.toMatchObject({
      data: {
        field: 'email',
        code: 'alreadyMember',
        message: INVITE_MESSAGES.alreadyMember('organizer-a@example.test'),
      },
    });
    expect(await allInvites(s)).toEqual([]);
  });

  test('invites a member of another organization, and an account with no membership', async () => {
    const s = await setup();
    await invite(s, 'owner-b@example.test');
    await invite(s, 'stranger@example.test');
    expect(await allInvites(s)).toHaveLength(2);
  });

  test('refuses an address that already has a pending invite, until it is revoked', async () => {
    const s = await setup();
    const first = await invite(s, 'dana@example.com');
    await expect(invite(s, 'DANA@example.com')).rejects.toMatchObject({
      data: {
        field: 'email',
        code: 'alreadyInvited',
        message: INVITE_MESSAGES.alreadyInvited('dana@example.com'),
      },
    });
    expect(await allInvites(s)).toHaveLength(1);

    await s.asOwnerA.mutation(api.invites.revoke, { inviteId: first.inviteId });
    const second = await invite(s, 'dana@example.com');
    expect(second.inviteId).not.toBe(first.inviteId);
    expect(await allInvites(s)).toHaveLength(2);
  });

  test('another organization may invite the same address', async () => {
    const s = await setup();
    await invite(s, 'dana@example.com');
    await s.asOwnerB.action(api.invites.create, {
      organizationId: s.organizationB,
      email: 'dana@example.com',
      role: 'admin',
      leagueIds: [],
    });
    expect(await allInvites(s)).toHaveLength(2);
  });

  test('an invite whose expiry has passed still blocks the address until it is revoked', async () => {
    const s = await setup();
    const first = await invite(s, 'dana@example.com');
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS + 1);
    await expect(invite(s, 'dana@example.com')).rejects.toMatchObject({
      data: { code: 'alreadyInvited' },
    });
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId: first.inviteId });
    await expect(invite(s, 'dana@example.com')).resolves.toMatchObject({
      expiresAt: NOW + INVITE_LIFETIME_MS + 1 + INVITE_LIFETIME_MS,
    });
  });

  test('refuses the unauthenticated, a manager, a non-member, and another organization’s admin', async () => {
    const s = await setup();
    const args = {
      organizationId: s.organizationA,
      email: 'dana@example.com',
      role: 'admin' as const,
      leagueIds: [],
    };
    await expect(s.t.action(api.invites.create, args)).rejects.toThrow(/Sign in required/);
    await expect(s.asOrganizerA.action(api.invites.create, args)).rejects.toThrow(/Not allowed/);
    await expect(s.asStranger.action(api.invites.create, args)).rejects.toThrow(/Not allowed/);
    await expect(s.asOwnerB.action(api.invites.create, args)).rejects.toThrow(/Not allowed/);
    expect(await allInvites(s)).toEqual([]);
  });

  test('the write is internal: no client can call it with a hash it chose', () => {
    expect('insertPending' in api.invites).toBe(false);
  });
});

describe('invites.revoke', () => {
  test('revokes a pending invite, which then leaves the pending list', async () => {
    const s = await setup();
    const { inviteId } = await invite(s, 'dana@example.com');
    expect(
      await s.asOwnerA.query(api.invites.listPending, { organizationId: s.organizationA }),
    ).toHaveLength(1);
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    expect(
      await s.asOwnerA.query(api.invites.listPending, { organizationId: s.organizationA }),
    ).toEqual([]);
    expect((await allInvites(s))[0].status).toBe('revoked');
  });

  test('refuses an invite that is revoked or accepted already', async () => {
    const s = await setup();
    const { inviteId } = await invite(s, 'dana@example.com');
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    await expect(s.asOwnerA.mutation(api.invites.revoke, { inviteId })).rejects.toMatchObject({
      data: { code: 'notPending', message: INVITE_MESSAGES.revokeNotPending },
    });
    const accepted = await invite(s, 'erin@example.com');
    await s.t.run((ctx) => ctx.db.patch('invites', accepted.inviteId, { status: 'accepted' }));
    await expect(
      s.asOwnerA.mutation(api.invites.revoke, { inviteId: accepted.inviteId }),
    ).rejects.toMatchObject({ data: { code: 'notPending' } });
  });

  test('revokes an expired invite', async () => {
    const s = await setup();
    const { inviteId } = await invite(s, 'dana@example.com');
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS + 1);
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    expect((await allInvites(s))[0].status).toBe('revoked');
  });

  test('takes the organization from the stored invite, not from the caller', async () => {
    const s = await setup();
    const { inviteId } = await invite(s, 'dana@example.com');
    await expect(s.asOwnerB.mutation(api.invites.revoke, { inviteId })).rejects.toThrow(
      /Not allowed/,
    );
    expect((await allInvites(s))[0].status).toBe('pending');
  });

  test('refuses the unauthenticated, a manager, and a non-member', async () => {
    const s = await setup();
    const { inviteId } = await invite(s, 'dana@example.com');
    await expect(s.t.mutation(api.invites.revoke, { inviteId })).rejects.toThrow(
      /Sign in required/,
    );
    await expect(s.asOrganizerA.mutation(api.invites.revoke, { inviteId })).rejects.toThrow(
      /Not allowed/,
    );
    await expect(s.asStranger.mutation(api.invites.revoke, { inviteId })).rejects.toThrow(
      /Not allowed/,
    );
    expect((await allInvites(s))[0].status).toBe('pending');
  });
});

async function revokedInvite(
  s: Setup,
  email: string,
  role: Role = 'admin',
  leagueIds: Id<'leagues'>[] = [],
  programIds?: Id<'programs'>[],
) {
  const created = await invite(s, email, role, leagueIds, programIds);
  await s.asOwnerA.mutation(api.invites.revoke, { inviteId: created.inviteId });
  return created;
}

const restore = (s: Setup, inviteId: Id<'invites'>) =>
  s.asOwnerA.mutation(api.invites.restore, { inviteId });

const storedInvite = async (s: Setup, inviteId: Id<'invites'>) =>
  (await allInvites(s)).find((row) => row._id === inviteId);

const statusOf = async (s: Setup, inviteId: Id<'invites'>) =>
  (await storedInvite(s, inviteId))?.status;

async function storedRevokedAt(s: Setup, inviteId: Id<'invites'>): Promise<number> {
  const revokedAt = (await storedInvite(s, inviteId))?.revokedAt;
  if (revokedAt === undefined) throw new Error('the invite has no revokedAt');
  return revokedAt;
}

describe('invites.restore', () => {
  test('sets the invite back to pending with the same hash and expiry; the original link works again', async () => {
    const s = await setup();
    const { inviteId, token, expiresAt } = await revokedInvite(s, 'dana@example.com', 'assigned', [
      s.coed,
    ]);
    const before = (await allInvites(s))[0];
    expect(await s.t.query(api.invites.getByToken, { token })).toEqual({ status: 'invalid' });

    vi.setSystemTime(NOW + 5 * 60 * 1000);
    expect(await restore(s, inviteId)).toBeNull();

    const [after] = await allInvites(s);
    expect(after).toMatchObject({
      _id: inviteId,
      status: 'pending',
      tokenHash: before.tokenHash,
      expiresAt,
      email: 'dana@example.com',
      role: 'assigned',
      leagueIds: [s.coed],
    });
    expect(after.tokenHash).toBe(await hashInviteToken(token));
    expect(after.revokedAt).toBeUndefined();
    expect(await s.t.query(api.invites.getByToken, { token })).toMatchObject({ status: 'valid' });
    const rows = await s.asOwnerA.query(api.invites.listPending, {
      organizationId: s.organizationA,
    });
    expect(rows.map((row) => row.inviteId)).toEqual([inviteId]);
  });

  test('works at exactly the end of the window and refuses one millisecond later', async () => {
    const s = await setup();
    const atEnd = await revokedInvite(s, 'dana@example.com');
    const pastEnd = await revokedInvite(s, 'erin@example.com');
    const atEndRevokedAt = await storedRevokedAt(s, atEnd.inviteId);
    const pastEndRevokedAt = await storedRevokedAt(s, pastEnd.inviteId);

    vi.setSystemTime(atEndRevokedAt + INVITE_RESTORE_WINDOW_MS);
    await restore(s, atEnd.inviteId);
    expect(await statusOf(s, atEnd.inviteId)).toBe('pending');

    vi.setSystemTime(pastEndRevokedAt + INVITE_RESTORE_WINDOW_MS + 1);
    await expect(restore(s, pastEnd.inviteId)).rejects.toMatchObject({
      data: { code: 'windowPassed' },
    });
    expect(await statusOf(s, pastEnd.inviteId)).toBe('revoked');
    expect(INVITE_RESTORE_WINDOW_MS).toBe(10 * 60 * 1000);
  });

  test('refuses after the window and changes nothing', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com');
    const before = await allInvites(s);
    vi.setSystemTime(NOW + 60 * 60 * 1000);
    await expect(restore(s, inviteId)).rejects.toMatchObject({
      data: { code: 'windowPassed', message: INVITE_MESSAGES.restoreWindowPassed },
    });
    expect(await allInvites(s)).toEqual(before);
  });

  test('refuses an invite that has expired, even inside the window', async () => {
    const s = await setup();
    const { inviteId } = await invite(s, 'dana@example.com');
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS - 1000);
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS + 1000);
    const before = await allInvites(s);
    await expect(restore(s, inviteId)).rejects.toMatchObject({
      data: { code: 'expired', message: INVITE_MESSAGES.restoreExpired },
    });
    expect(await allInvites(s)).toEqual(before);
  });

  test('refuses when another pending invite to the address exists, as create does', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com');
    await invite(s, 'dana@example.com');
    const before = await allInvites(s);
    await expect(restore(s, inviteId)).rejects.toMatchObject({
      data: {
        field: 'email',
        code: 'alreadyInvited',
        message: INVITE_MESSAGES.alreadyInvited('dana@example.com'),
      },
    });
    expect(await allInvites(s)).toEqual(before);
  });

  test('refuses when the address now belongs to a current member, as create does', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'stranger@example.test');
    await s.t.run((ctx) =>
      ctx.db.insert('memberships', {
        userId: s.stranger.userId,
        organizationId: s.organizationA,
        role: 'admin',
        leagueIds: [],
      }),
    );
    const before = await allInvites(s);
    await expect(restore(s, inviteId)).rejects.toMatchObject({
      data: {
        field: 'email',
        code: 'alreadyMember',
        message: INVITE_MESSAGES.alreadyMember('stranger@example.test'),
      },
    });
    expect(await allInvites(s)).toEqual(before);
  });

  test('refuses a manager invite when one of its leagues no longer exists', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com', 'assigned', [s.coed, s.sand]);
    await s.t.run((ctx) => ctx.db.delete('leagues', s.sand));
    const before = await allInvites(s);
    await expect(restore(s, inviteId)).rejects.toMatchObject({
      data: { code: 'leaguesGone', message: INVITE_MESSAGES.restoreLeaguesGone },
    });
    expect(await allInvites(s)).toEqual(before);
  });

  test('refuses a manager invite when a league is no longer in the organization', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com', 'assigned', [s.coed]);
    await s.t.run((ctx) => ctx.db.patch('leagues', s.coed, { organizationId: s.organizationB }));
    await expect(restore(s, inviteId)).rejects.toMatchObject({ data: { code: 'leaguesGone' } });
    expect((await allInvites(s))[0].status).toBe('revoked');
  });

  test('refuses an invite whose tournament no longer exists, with the leagues-gone message', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(
      s,
      'dana@example.com',
      'assigned',
      [s.coed],
      [s.gulf, s.winter],
    );
    await s.t.run((ctx) => ctx.db.delete('programs', s.winter));
    const before = await allInvites(s);
    await expect(restore(s, inviteId)).rejects.toMatchObject({
      data: { code: 'leaguesGone', message: INVITE_MESSAGES.restoreLeaguesGone },
    });
    expect(await allInvites(s)).toEqual(before);
  });

  test('refuses an invite whose tournament moved to another organization', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com', 'assigned', [], [s.gulf]);
    await s.t.run((ctx) => ctx.db.patch('programs', s.gulf, { organizationId: s.organizationB }));
    await expect(restore(s, inviteId)).rejects.toMatchObject({ data: { code: 'leaguesGone' } });
    expect((await allInvites(s))[0].status).toBe('revoked');
  });

  test('a restored invite keeps its tournaments', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com', 'assigned', [], [s.gulf]);
    await restore(s, inviteId);
    expect((await allInvites(s))[0]).toMatchObject({ status: 'pending', programIds: [s.gulf] });
  });

  test('refuses an invite that is pending or accepted', async () => {
    const s = await setup();
    const pending = await invite(s, 'dana@example.com');
    await expect(restore(s, pending.inviteId)).rejects.toMatchObject({
      data: { code: 'notRevoked', message: INVITE_MESSAGES.restoreNotRevoked },
    });
    await s.t.run((ctx) => ctx.db.patch('invites', pending.inviteId, { status: 'accepted' }));
    await expect(restore(s, pending.inviteId)).rejects.toMatchObject({
      data: { code: 'notRevoked' },
    });
    expect((await allInvites(s))[0].status).toBe('accepted');
  });

  test('refuses a revoked invite with no revokedAt', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com');
    await s.t.run((ctx) => ctx.db.patch('invites', inviteId, { revokedAt: undefined }));
    const failure = await restore(s, inviteId).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain('has no revokedAt');
    expect((failure as { data?: unknown }).data).toBeUndefined();
    expect((await allInvites(s))[0].status).toBe('revoked');
  });

  test('a restored invite can be revoked again, which starts a new window', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com');
    await restore(s, inviteId);
    vi.setSystemTime(NOW + 3 * INVITE_RESTORE_WINDOW_MS);
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    expect((await allInvites(s))[0].revokedAt).toBe(NOW + 3 * INVITE_RESTORE_WINDOW_MS);
    await restore(s, inviteId);
    expect((await allInvites(s))[0].status).toBe('pending');
  });

  test('takes the organization from the stored invite; refuses the unauthenticated, a manager, a non-member, another organization’s admin, and an unknown invite', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com');
    const args = { inviteId };
    await expect(s.t.mutation(api.invites.restore, args)).rejects.toThrow(/Sign in required/);
    await expect(s.asOrganizerA.mutation(api.invites.restore, args)).rejects.toThrow(/Not allowed/);
    await expect(s.asStranger.mutation(api.invites.restore, args)).rejects.toThrow(/Not allowed/);
    await expect(s.asOwnerB.mutation(api.invites.restore, args)).rejects.toThrow(/Not allowed/);
    const gone = await revokedInvite(s, 'erin@example.com');
    await s.t.run((ctx) => ctx.db.delete('invites', gone.inviteId));
    await expect(restore(s, gone.inviteId)).rejects.toThrow(/Not allowed/);
    expect((await allInvites(s)).map((row) => row.status)).toEqual(['revoked']);
  });
});

describe('invites.restore: edge cases', () => {
  test('an expired pending invite to the address blocks both create and restore', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com');
    const stale = await s.t.run((ctx) =>
      ctx.db.insert('invites', {
        organizationId: s.organizationA,
        email: 'dana@example.com',
        role: 'admin',
        leagueIds: [],
        tokenHash: 'stale',
        expiresAt: NOW - 1,
        status: 'pending',
      }),
    );
    vi.setSystemTime(NOW + 1000);
    await expect(invite(s, 'dana@example.com')).rejects.toMatchObject({
      data: { code: 'alreadyInvited' },
    });
    await expect(restore(s, inviteId)).rejects.toMatchObject({ data: { code: 'alreadyInvited' } });
    const rows = await allInvites(s);
    expect(rows.find((row) => row._id === stale)?.status).toBe('pending');
    expect(rows.find((row) => row._id === inviteId)?.status).toBe('revoked');
  });

  test('concurrent restore and create for the same address leave exactly one pending invite', async () => {
    for (let round = 0; round < 5; round++) {
      const s = await setup();
      const { inviteId } = await revokedInvite(s, 'dana@example.com');
      const results = await Promise.allSettled([
        restore(s, inviteId),
        invite(s, 'dana@example.com'),
      ]);
      const pending = (await allInvites(s)).filter((row) => row.status === 'pending');
      expect(pending).toHaveLength(1);
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const refused = results.find((result) => result.status === 'rejected');
      expect(refused).toMatchObject({ reason: { data: { code: 'alreadyInvited' } } });
    }
  });

  test('concurrent restores of two revoked invites to one address leave exactly one pending invite', async () => {
    const s = await setup();
    const first = await revokedInvite(s, 'dana@example.com');
    const second = await revokedInvite(s, 'dana@example.com');
    const results = await Promise.allSettled([
      restore(s, first.inviteId),
      restore(s, second.inviteId),
    ]);
    expect((await allInvites(s)).filter((row) => row.status === 'pending')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  });

  test('a second restore of the same invite is refused and a refused restore keeps revokedAt', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com');
    await restore(s, inviteId);
    await expect(restore(s, inviteId)).rejects.toMatchObject({ data: { code: 'notRevoked' } });
    const secondRevokeAt = NOW + 5 * 60 * 1000;
    vi.setSystemTime(secondRevokeAt);
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    await invite(s, 'dana@example.com');
    const before = await allInvites(s);
    await expect(restore(s, inviteId)).rejects.toMatchObject({ data: { code: 'alreadyInvited' } });
    expect(await allInvites(s)).toEqual(before);
    expect(await storedRevokedAt(s, inviteId)).toBe(secondRevokeAt);
  });

  test('the same error for an unknown invite and another organization’s invite (neither reveals which exists)', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com');
    const gone = await revokedInvite(s, 'erin@example.com');
    await s.t.run((ctx) => ctx.db.delete('invites', gone.inviteId));
    const failure = async (id: Id<'invites'>): Promise<{ message: string; data?: unknown }> => {
      try {
        await s.asOwnerB.mutation(api.invites.restore, { inviteId: id });
      } catch (error) {
        return error as { message: string; data?: unknown };
      }
      throw new Error('restore should have been refused');
    };
    const other = await failure(inviteId);
    const unknown = await failure(gone.inviteId);
    expect(other.message).toContain('Not allowed');
    expect(unknown.message).toContain('Not allowed');
    expect(other.data).toBeUndefined();
    expect(unknown.data).toBeUndefined();
  });

  test('revoke then accept is refused; restore then accept joins the organization with the original token', async () => {
    const s = await setup();
    const { inviteId, token } = await revokedInvite(s, 'stranger@example.test');
    await expect(s.asStranger.mutation(api.invites.accept, { token })).rejects.toMatchObject({
      data: { code: 'invalid' },
    });
    await restore(s, inviteId);
    await expect(s.asStranger.mutation(api.invites.accept, { token })).resolves.toMatchObject({
      organizationName: 'Org A',
      role: 'admin',
    });
    expect((await allInvites(s))[0].status).toBe('accepted');
    await expect(restore(s, inviteId)).rejects.toMatchObject({ data: { code: 'notRevoked' } });
  });

  test('a restored manager invite keeps all its leagues', async () => {
    const s = await setup();
    const { inviteId } = await revokedInvite(s, 'dana@example.com', 'assigned', [s.coed, s.sand]);
    await restore(s, inviteId);
    expect((await allInvites(s))[0].leagueIds).toEqual([s.coed, s.sand]);
  });
});

describe('invites.listPending', () => {
  test('lists pending invites with league names and expiry, and no token or hash', async () => {
    const s = await setup();
    const first = await invite(s, 'dana@example.com', 'assigned', [s.sand, s.coed]);
    const second = await invite(s, 'boss@example.com', 'admin');
    const revoked = await invite(s, 'gone@example.com');
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId: revoked.inviteId });
    await s.asOwnerB.action(api.invites.create, {
      organizationId: s.organizationB,
      email: 'b-only@example.com',
      role: 'admin',
      leagueIds: [],
    });

    const rows = await s.asOwnerA.query(api.invites.listPending, {
      organizationId: s.organizationA,
    });
    expect(rows).toEqual([
      {
        inviteId: first.inviteId,
        email: 'dana@example.com',
        role: 'assigned',
        leagueNames: ['Sand 2s', 'Coed 7v7'],
        expiresAt: first.expiresAt,
      },
      {
        inviteId: second.inviteId,
        email: 'boss@example.com',
        role: 'admin',
        leagueNames: [],
        expiresAt: second.expiresAt,
      },
    ]);
    const text = JSON.stringify(rows);
    expect(text).not.toContain(first.token);
    expect(text).not.toContain(await sha256Hex(first.token));
  });

  test('lists the tournaments of an invite by name, only for an invite that has some', async () => {
    const s = await setup();
    const both = await invite(s, 'dana@example.com', 'assigned', [s.coed], [s.gulf, s.winter]);
    const only = await invite(s, 'eli@example.com', 'assigned', [], [s.winter]);
    const none = await invite(s, 'fran@example.com', 'assigned', [s.coed]);
    const rows = await s.asOwnerA.query(api.invites.listPending, {
      organizationId: s.organizationA,
    });
    const row = (inviteId: Id<'invites'>) => rows.find((r) => r.inviteId === inviteId)!;
    expect(row(both.inviteId)).toMatchObject({
      leagueNames: ['Coed 7v7'],
      tournamentNames: ['Gulf Coast Beach Open', 'Winter Classic'],
    });
    expect(row(only.inviteId)).toMatchObject({
      leagueNames: [],
      tournamentNames: ['Winter Classic'],
    });
    expect('tournamentNames' in row(none.inviteId)).toBe(false);
  });

  test('leaves out a tournament that is gone, of another organization, or of type league', async () => {
    const s = await setup();
    const created = await invite(s, 'dana@example.com', 'assigned', [], [s.gulf, s.winter]);
    await s.t.run(async (ctx) => {
      await ctx.db.delete('programs', s.winter);
      const row = (await ctx.db.get('invites', created.inviteId))!;
      await ctx.db.patch('invites', row._id, {
        programIds: [...row.programIds!, s.tournamentB, s.coedProgram],
      });
    });
    const [row] = await s.asOwnerA.query(api.invites.listPending, {
      organizationId: s.organizationA,
    });
    expect(row.tournamentNames).toEqual(['Gulf Coast Beach Open']);
  });

  test('keeps an expired invite in the list', async () => {
    const s = await setup();
    await invite(s, 'dana@example.com');
    vi.setSystemTime(NOW + INVITE_LIFETIME_MS + 1);
    const rows = await s.asOwnerA.query(api.invites.listPending, {
      organizationId: s.organizationA,
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].expiresAt).toBeLessThan(Date.now());
  });

  test('refuses the unauthenticated, a manager, a non-member, and another organization’s admin', async () => {
    const s = await setup();
    await invite(s, 'dana@example.com');
    const args = { organizationId: s.organizationA };
    await expect(s.t.query(api.invites.listPending, args)).rejects.toThrow(/Sign in required/);
    await expect(s.asOrganizerA.query(api.invites.listPending, args)).rejects.toThrow(
      /Not allowed/,
    );
    await expect(s.asStranger.query(api.invites.listPending, args)).rejects.toThrow(/Not allowed/);
    await expect(s.asOwnerB.query(api.invites.listPending, args)).rejects.toThrow(/Not allowed/);
  });
});

describe('memberships.listForOrganization', () => {
  test('lists the organization’s members with name, email, role, and league names and ids', async () => {
    const s = await setup();
    const rows = await s.asOwnerA.query(api.memberships.listForOrganization, {
      organizationId: s.organizationA,
    });
    const membershipOf = (userId: Id<'users'>) =>
      s.t.run(async (ctx) => {
        const membership = await ctx.db
          .query('memberships')
          .withIndex('by_userId_and_organizationId', (q) =>
            q.eq('userId', userId).eq('organizationId', s.organizationA),
          )
          .unique();
        return membership!._id;
      });
    expect(rows).toEqual([
      {
        membershipId: await membershipOf(s.organizerA.userId),
        name: 'organizer-a',
        email: 'organizer-a@example.test',
        role: 'assigned',
        leagueNames: ['Coed 7v7'],
        leagueIds: [s.coed],
        isYou: false,
      },
      {
        membershipId: await membershipOf(s.ownerA.userId),
        name: 'owner-a',
        email: 'owner-a@example.test',
        role: 'owner',
        leagueNames: [],
        isYou: true,
      },
    ]);
  });

  test('lists the tournaments a member runs by name, only for a member who has some', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      const membership = (await ctx.db
        .query('memberships')
        .withIndex('by_userId_and_organizationId', (q) => q.eq('userId', s.organizerA.userId))
        .unique())!;
      await ctx.db.patch('memberships', membership._id, {
        programIds: [s.winter, s.gulf, s.tournamentB],
      });
    });
    const rows = await s.asOwnerA.query(api.memberships.listForOrganization, {
      organizationId: s.organizationA,
    });
    const organizer = rows.find((row) => row.name === 'organizer-a')!;
    expect(organizer.tournamentNames).toEqual(['Winter Classic', 'Gulf Coast Beach Open']);
    expect(organizer.leagueNames).toEqual(['Coed 7v7']);
    expect('tournamentNames' in rows.find((row) => row.name === 'owner-a')!).toBe(false);
  });

  test('gives a member whose auth user is deleted an empty email, and the others their own', async () => {
    const s = await setup();
    const { organizationId, asAdmin, accounts } = await staffOf(s, 'org-c', [
      'admin-c',
      'gone-middle',
      'organizer-c',
    ]);
    await s.t.run((ctx) =>
      ctx.runMutation(components.betterAuth.adapter.deleteOne, {
        input: {
          model: 'user',
          where: [{ field: '_id', value: accounts['gone-middle'].authUserId }],
        },
      } as never),
    );
    const rows = await asAdmin.query(api.memberships.listForOrganization, { organizationId });
    expect(rows.map((row) => [row.name, row.email])).toEqual([
      ['admin-c', 'admin-c@example.test'],
      ['gone-middle', ''],
      ['organizer-c', 'organizer-c@example.test'],
    ]);
  });

  test('leaves out a member whose user record is missing and keeps the others’ emails', async () => {
    const s = await setup();
    const { organizationId, asAdmin, accounts } = await staffOf(s, 'org-d', [
      'admin-c',
      'no-record',
      'organizer-c',
    ]);
    await s.t.run((ctx) => ctx.db.delete('users', accounts['no-record'].userId));
    const rows = await asAdmin.query(api.memberships.listForOrganization, { organizationId });
    expect(rows.map((row) => [row.name, row.email])).toEqual([
      ['admin-c', 'admin-c@example.test'],
      ['organizer-c', 'organizer-c@example.test'],
    ]);
  });

  test('lists the first 200 members in name order, each with their own email', async () => {
    const s = await setup();
    const extra = Array.from(
      { length: 201 },
      (_, index) => `member-${String(index + 1).padStart(3, '0')}`,
    );
    await s.t.run(async (ctx) => {
      for (const name of extra) await addStaff(ctx, s.organizationA, name, 'assigned');
    });
    const rows = await s.asOwnerA.query(api.memberships.listForOrganization, {
      organizationId: s.organizationA,
    });
    const expected = [...extra.slice(0, 198), 'organizer-a', 'owner-a'];
    expect(rows.map((row) => row.name)).toEqual(expected);
    expect(rows.map((row) => row.email)).toEqual(expected.map((name) => `${name}@example.test`));
  });

  test('carries the membership id, which stays distinct for members with no auth user', async () => {
    const s = await setup();
    for (const who of [s.ownerA, s.organizerA]) {
      await s.t.run((ctx) =>
        ctx.runMutation(components.betterAuth.adapter.deleteOne, {
          input: { model: 'user', where: [{ field: '_id', value: who.authUserId }] },
        } as never),
      );
    }
    const rows = await s.asOwnerA.query(api.memberships.listForOrganization, {
      organizationId: s.organizationA,
    });
    expect(rows.map((row) => row.email)).toEqual(['', '']);
    const stored = await s.t.run((ctx) =>
      ctx.db
        .query('memberships')
        .withIndex('by_organizationId', (q) => q.eq('organizationId', s.organizationA))
        .collect(),
    );
    expect(rows.map((row) => row.membershipId).sort()).toEqual(stored.map((m) => m._id).sort());
    expect(new Set(rows.map((row) => row.membershipId)).size).toBe(2);
  });

  test('never lists another organization’s members', async () => {
    const s = await setup();
    const rows = await s.asOwnerB.query(api.memberships.listForOrganization, {
      organizationId: s.organizationB,
    });
    expect(rows.map((row) => row.name)).toEqual(['owner-b']);
  });

  test('refuses the unauthenticated, a manager, a non-member, and another organization’s admin', async () => {
    const s = await setup();
    const args = { organizationId: s.organizationA };
    await expect(s.t.query(api.memberships.listForOrganization, args)).rejects.toThrow(
      /Sign in required/,
    );
    await expect(s.asOrganizerA.query(api.memberships.listForOrganization, args)).rejects.toThrow(
      /Not allowed/,
    );
    await expect(s.asStranger.query(api.memberships.listForOrganization, args)).rejects.toThrow(
      /Not allowed/,
    );
    await expect(s.asOwnerB.query(api.memberships.listForOrganization, args)).rejects.toThrow(
      /Not allowed/,
    );
  });
});

describe('an invite for single seasons', () => {
  const inviteTo = (
    s: Setup,
    seasonIds: Id<'seasons'>[],
    leagueIds: Id<'leagues'>[] = [],
    email = 'new@example.test',
  ) =>
    s.asOwnerA.action(api.invites.create, {
      organizationId: s.organizationA,
      email,
      role: 'assigned',
      leagueIds,
      seasonIds,
      programIds: [],
    });
  const storedInvites = (s: Setup) => s.t.run((ctx) => ctx.db.query('invites').collect());

  test('is made for one season alone, listed with its league, revoked, and restored', async () => {
    const s = await setup();
    const { inviteId } = await inviteTo(s, [s.coedFall, s.coedFall]);
    expect(await storedInvites(s)).toMatchObject([{ leagueIds: [], seasonIds: [s.coedFall] }]);
    const listed = () =>
      s.asOwnerA.query(api.invites.listPending, { organizationId: s.organizationA });
    const row = { leagueNames: [], seasons: [{ name: 'Fall 2030', leagueName: 'Coed 7v7' }] };
    expect(await listed()).toMatchObject([row]);
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    expect(await listed()).toEqual([]);
    await restore(s, inviteId);
    expect(await listed()).toMatchObject([row]);
  });

  test('stores only the league when the season’s own league is chosen too', async () => {
    const s = await setup();
    await inviteTo(s, [s.coedFall], [s.coed]);
    await inviteTo(s, [s.coedFall], [s.sand], 'second@example.test');
    const [covered, beside] = await storedInvites(s);
    expect(covered.leagueIds).toEqual([s.coed]);
    expect(covered).not.toHaveProperty('seasonIds');
    expect(beside).toMatchObject({ leagueIds: [s.sand], seasonIds: [s.coedFall] });
  });

  test('refuses another organization’s season, a season for an admin, and nothing chosen', async () => {
    const s = await setup();
    await expect(inviteTo(s, [s.otherFall])).rejects.toThrow(/Not allowed/);
    await expect(inviteTo(s, [s.coedFall, s.otherFall])).rejects.toThrow(/Not allowed/);
    await expect(inviteTo(s, [])).rejects.toMatchObject({ data: { code: 'leaguesEmpty' } });
    await expect(
      s.asOwnerA.action(api.invites.create, {
        organizationId: s.organizationA,
        email: 'new@example.test',
        role: 'admin',
        leagueIds: [],
        seasonIds: [s.coedFall],
      }),
    ).rejects.toThrow(/carries no leagues, seasons, or programs/);
    expect(await storedInvites(s)).toEqual([]);
  });

  test('is not restored once its season is gone', async () => {
    const s = await setup();
    const { inviteId } = await inviteTo(s, [s.coedFall]);
    await s.asOwnerA.mutation(api.invites.revoke, { inviteId });
    await s.t.run((ctx) => ctx.db.delete('seasons', s.coedFall));
    await expect(restore(s, inviteId)).rejects.toMatchObject({ data: { code: 'leaguesGone' } });
  });
});
