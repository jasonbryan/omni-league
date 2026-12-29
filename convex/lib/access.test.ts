import { convexTest } from 'convex-test';
import { describe, expect, test } from 'vitest';
import type { Id } from '../_generated/dataModel';
import schema from '../schema';
import {
  insertLeagueWithProgram,
  modules,
  leagueRequiredFields,
  tournamentProgramFields,
} from '../test.setup';
import {
  requireLeagueOrganizer,
  requireOrgAdmin,
  requireProgramOrganizer,
  requireProgramOrganizerOrForbidden,
  requireStaffOrForbidden,
} from './access';
import { isForbidden } from './forbidden';
import { insertTenant } from './tenantWrites';

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const organizationA = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [],
      leagues: [],
    });
    const organizationB = await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [],
      leagues: [],
    });
    const league = (organizationId: Id<'organizations'>, slug: string) =>
      insertLeagueWithProgram(ctx, {
        ...leagueRequiredFields('soccer', slug),
        organizationId,
        name: slug,
        slug,
        sport: 'soccer',
        locationIds: [],
        sortName: slug,
      });
    const l1 = await league(organizationA, 'l1');
    const l2 = await league(organizationA, 'l2');
    const lb = await league(organizationB, 'lb');
    const user = (authUserId: string) =>
      ctx.db.insert('users', { authUserId, name: authUserId, adultConfirmedAt: 1 });
    const ownerA = await user('owner-a');
    const adminA = await user('admin-a');
    const organizerL1 = await user('organizer-l1');
    const organizerLb = await user('organizer-lb');
    const adminB = await user('admin-b');
    await user('stranger');
    await ctx.db.insert('memberships', {
      userId: ownerA,
      organizationId: organizationA,
      role: 'owner',
      leagueIds: [],
    });
    await ctx.db.insert('memberships', {
      userId: adminA,
      organizationId: organizationA,
      role: 'admin',
      leagueIds: [],
    });
    await ctx.db.insert('memberships', {
      userId: organizerL1,
      organizationId: organizationA,
      role: 'assigned',
      leagueIds: [l1],
    });
    await ctx.db.insert('memberships', {
      userId: organizerLb,
      organizationId: organizationB,
      role: 'assigned',
      leagueIds: [lb],
    });
    await ctx.db.insert('memberships', {
      userId: adminB,
      organizationId: organizationB,
      role: 'admin',
      leagueIds: [],
    });
    return { organizationA, organizationB, l1, l2, lb, ownerA, adminA, organizerL1 };
  });
  return { t, ...ids };
}

describe('requireOrgAdmin', () => {
  test.each(['owner', 'admin'] as const)(
    'passes an %s of that organization, and returns the user and membership',
    async (role) => {
      const { t, organizationA, ownerA, adminA } = await setup();
      const result = await t
        .withIdentity(identity(`${role}-a`))
        .run((ctx) => requireOrgAdmin(ctx, organizationA, 'manageOrganization'));
      expect(result.user._id).toBe({ owner: ownerA, admin: adminA }[role]);
      expect(result.membership.role).toBe(role);
      expect(result.membership.organizationId).toBe(organizationA);
    },
  );

  test('refuses a non-member, a manager, and an admin of another organization', async () => {
    const { t, organizationA } = await setup();
    for (const caller of ['stranger', 'organizer-l1', 'organizer-lb', 'admin-b']) {
      await expect(
        t
          .withIdentity(identity(caller))
          .run((ctx) => requireOrgAdmin(ctx, organizationA, 'manageOrganization')),
        caller,
      ).rejects.toThrow('Not allowed');
    }
  });

  test('refuses a caller with no identity, and an identity with no users row', async () => {
    const { t, organizationA } = await setup();
    await expect(
      t.run((ctx) => requireOrgAdmin(ctx, organizationA, 'manageOrganization')),
    ).rejects.toThrow('Sign in required');
    await expect(
      t
        .withIdentity(identity('ghost'))
        .run((ctx) => requireOrgAdmin(ctx, organizationA, 'manageOrganization')),
    ).rejects.toThrow('Sign in required');
  });
});

describe('requireLeagueOrganizer', () => {
  test('passes the manager of L, and the owner and the admin of its organization', async () => {
    const { t, l1 } = await setup();
    const organizer = await t
      .withIdentity(identity('organizer-l1'))
      .run((ctx) => requireLeagueOrganizer(ctx, l1));
    expect(organizer.membership.role).toBe('assigned');
    for (const role of ['owner', 'admin'] as const) {
      const access = await t
        .withIdentity(identity(`${role}-a`))
        .run((ctx) => requireLeagueOrganizer(ctx, l1));
      expect(access.membership.role).toBe(role);
    }
  });

  test('refuses a manager of another league of the same organization', async () => {
    const { t, l2 } = await setup();
    await expect(
      t.withIdentity(identity('organizer-l1')).run((ctx) => requireLeagueOrganizer(ctx, l2)),
    ).rejects.toThrow('Not allowed');
  });

  test('refuses a manager and an admin of another organization', async () => {
    const { t, l1 } = await setup();
    await expect(
      t.withIdentity(identity('organizer-lb')).run((ctx) => requireLeagueOrganizer(ctx, l1)),
    ).rejects.toThrow('Not allowed');
    await expect(
      t.withIdentity(identity('admin-b')).run((ctx) => requireLeagueOrganizer(ctx, l1)),
    ).rejects.toThrow('Not allowed');
  });

  test('refuses a non-member and a caller with no identity, and a league that does not exist', async () => {
    const { t, l1, organizerL1 } = await setup();
    await expect(
      t.withIdentity(identity('stranger')).run((ctx) => requireLeagueOrganizer(ctx, l1)),
    ).rejects.toThrow('Not allowed');
    await expect(t.run((ctx) => requireLeagueOrganizer(ctx, l1))).rejects.toThrow(
      'Sign in required',
    );
    const gone = await t.run(async (ctx) => {
      const id = await insertLeagueWithProgram(ctx, {
        ...leagueRequiredFields('soccer', 'x'),
        organizationId: (await ctx.db.query('organizations').first())!._id,
        name: 'x',
        slug: 'xxx',
        sport: 'soccer',
        locationIds: [],
      });
      await ctx.db.delete('leagues', id);
      return id;
    });
    await expect(
      t.withIdentity(identity('admin-a')).run((ctx) => requireLeagueOrganizer(ctx, gone)),
    ).rejects.toThrow('Not allowed');
    expect(organizerL1).toBeTruthy();
  });
});

describe('requireLeagueOrganizer, forged assignments', () => {
  test("refuses an organizer whose leagueIds names another organization's league", async () => {
    const { t, organizationA, lb } = await setup();
    // organizer-l1 holds a membership in A only; a stray id of B's league in its assignments must
    // not open B's league, because the membership is looked up in the league's own organization.
    await t.run(async (ctx) => {
      const membership = await ctx.db
        .query('memberships')
        .withIndex('by_organizationId', (q) => q.eq('organizationId', organizationA))
        .collect();
      const organizer = membership.find((m) => m.role === 'assigned')!;
      await ctx.db.patch('memberships', organizer._id, { leagueIds: [...organizer.leagueIds, lb] });
    });
    await expect(
      t.withIdentity(identity('organizer-l1')).run((ctx) => requireLeagueOrganizer(ctx, lb)),
    ).rejects.toThrow('Not allowed');
  });

  test('refuses a manager with no assigned leagues', async () => {
    const { t, l1, organizationA } = await setup();
    await t.run(async (ctx) => {
      const user = await ctx.db.insert('users', {
        authUserId: 'empty-organizer',
        name: 'empty-organizer',
        adultConfirmedAt: 1,
      });
      await ctx.db.insert('memberships', {
        userId: user,
        organizationId: organizationA,
        role: 'assigned',
        leagueIds: [],
      });
    });
    await expect(
      t.withIdentity(identity('empty-organizer')).run((ctx) => requireLeagueOrganizer(ctx, l1)),
    ).rejects.toThrow('Not allowed');
  });
});

async function programSetup() {
  const base = await setup();
  const ids = await base.t.run(async (ctx) => {
    const tournamentA = await ctx.db.insert(
      'programs',
      tournamentProgramFields(base.organizationA, 'open-a'),
    );
    const otherTournamentA = await ctx.db.insert(
      'programs',
      tournamentProgramFields(base.organizationA, 'other-a'),
    );
    const tournamentB = await ctx.db.insert(
      'programs',
      tournamentProgramFields(base.organizationB, 'open-b'),
    );
    const leagueProgram = (await ctx.db.get('leagues', base.l1))!.programId;
    const user = (authUserId: string) =>
      ctx.db.insert('users', { authUserId, name: authUserId, adultConfirmedAt: 1 });
    const organizerT = await user('organizer-t');
    const organizerForged = await user('organizer-forged');
    await ctx.db.insert('memberships', {
      userId: organizerT,
      organizationId: base.organizationA,
      role: 'assigned',
      leagueIds: [],
      programIds: [tournamentA],
    });
    await ctx.db.insert('memberships', {
      userId: organizerForged,
      organizationId: base.organizationA,
      role: 'assigned',
      leagueIds: [],
      programIds: [tournamentB, leagueProgram],
    });
    return { tournamentA, otherTournamentA, tournamentB, leagueProgram };
  });
  return { ...base, ...ids };
}

describe('requireProgramOrganizer', () => {
  test('passes an owner and an admin of the program’s organization, and an organizer assigned to it', async () => {
    const { t, tournamentA } = await programSetup();
    for (const role of ['owner', 'admin'] as const) {
      const access = await t
        .withIdentity(identity(`${role}-a`))
        .run((ctx) => requireProgramOrganizer(ctx, tournamentA));
      expect(access.membership.role).toBe(role);
      expect(access.program._id).toBe(tournamentA);
    }
    const organizer = await t
      .withIdentity(identity('organizer-t'))
      .run((ctx) => requireProgramOrganizer(ctx, tournamentA));
    expect(organizer.membership.role).toBe('assigned');
  });

  test('refuses an organizer of the organization who is not assigned to the program, and a manager assigned only to leagues', async () => {
    const { t, otherTournamentA, tournamentA } = await programSetup();
    await expect(
      t
        .withIdentity(identity('organizer-t'))
        .run((ctx) => requireProgramOrganizer(ctx, otherTournamentA)),
    ).rejects.toThrow('Not allowed');
    await expect(
      t
        .withIdentity(identity('organizer-l1'))
        .run((ctx) => requireProgramOrganizer(ctx, tournamentA)),
    ).rejects.toThrow('Not allowed');
  });

  test('refuses a member and an admin of another organization, and a non-member', async () => {
    const { t, tournamentA, tournamentB } = await programSetup();
    for (const [caller, programId] of [
      ['organizer-lb', tournamentA],
      ['admin-b', tournamentA],
      ['stranger', tournamentA],
      ['admin-a', tournamentB],
    ] as const) {
      await expect(
        t.withIdentity(identity(caller)).run((ctx) => requireProgramOrganizer(ctx, programId)),
        `${caller} on ${programId}`,
      ).rejects.toThrow('Not allowed');
    }
  });

  test('refuses an assignment that names another organization’s program', async () => {
    const { t, tournamentB } = await programSetup();
    await expect(
      t
        .withIdentity(identity('organizer-forged'))
        .run((ctx) => requireProgramOrganizer(ctx, tournamentB)),
    ).rejects.toThrow('Not allowed');
  });

  test('refuses a league’s program, even to an owner, an admin, or an assignment that names it', async () => {
    const { t, leagueProgram } = await programSetup();
    for (const caller of ['owner-a', 'admin-a', 'organizer-forged']) {
      await expect(
        t.withIdentity(identity(caller)).run((ctx) => requireProgramOrganizer(ctx, leagueProgram)),
        caller,
      ).rejects.toThrow('Not allowed');
    }
  });

  test('refuses a caller with no identity, an identity with no users row, and a program that does not exist', async () => {
    const { t, tournamentA } = await programSetup();
    await expect(t.run((ctx) => requireProgramOrganizer(ctx, tournamentA))).rejects.toThrow(
      'Sign in required',
    );
    await expect(
      t.withIdentity(identity('ghost')).run((ctx) => requireProgramOrganizer(ctx, tournamentA)),
    ).rejects.toThrow('Sign in required');
    await t.run((ctx) => ctx.db.delete('programs', tournamentA));
    await expect(
      t.withIdentity(identity('admin-a')).run((ctx) => requireProgramOrganizer(ctx, tournamentA)),
    ).rejects.toThrow('Not allowed');
  });
});

describe('requireStaffOrForbidden and requireProgramOrganizerOrForbidden', () => {
  async function forbiddenFor(call: Promise<unknown>) {
    const failure = await call.then(
      () => null,
      (error: unknown) => error,
    );
    expect(isForbidden(failure)).toBe(true);
  }

  test('requireStaffOrForbidden passes any member of the organization and refuses the rest as forbidden', async () => {
    const { t, organizationA } = await programSetup();
    for (const caller of ['owner-a', 'admin-a', 'organizer-l1', 'organizer-t']) {
      await t
        .withIdentity(identity(caller))
        .run((ctx) => requireStaffOrForbidden(ctx, organizationA));
    }
    for (const caller of ['admin-b', 'stranger', 'ghost']) {
      await forbiddenFor(
        t.withIdentity(identity(caller)).run((ctx) => requireStaffOrForbidden(ctx, organizationA)),
      );
    }
    await forbiddenFor(t.run((ctx) => requireStaffOrForbidden(ctx, organizationA)));
  });

  test('requireProgramOrganizerOrForbidden passes an owner, an admin, and the assigned organizer, and refuses everyone else as forbidden', async () => {
    const { t, tournamentA, otherTournamentA } = await programSetup();
    const [program, other] = await t.run(async (ctx) => [
      (await ctx.db.get('programs', tournamentA))!,
      (await ctx.db.get('programs', otherTournamentA))!,
    ]);
    for (const caller of ['owner-a', 'admin-a', 'organizer-t']) {
      const { membership } = await t
        .withIdentity(identity(caller))
        .run((ctx) => requireProgramOrganizerOrForbidden(ctx, program));
      expect(membership.organizationId).toBe(program.organizationId);
    }
    for (const caller of ['organizer-l1', 'organizer-lb', 'admin-b', 'stranger', 'ghost']) {
      await forbiddenFor(
        t
          .withIdentity(identity(caller))
          .run((ctx) => requireProgramOrganizerOrForbidden(ctx, program)),
      );
    }
    await forbiddenFor(
      t
        .withIdentity(identity('organizer-t'))
        .run((ctx) => requireProgramOrganizerOrForbidden(ctx, other)),
    );
  });
});
