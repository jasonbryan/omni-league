/// <reference types="vite/client" />
import betterAuthTest from '@convex-dev/better-auth/test';
import { convexTest } from 'convex-test';
import { describe, expect, test } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { requireLeagueOrganizer, requireProgramOrganizer } from './lib/access';
import { insertMembership } from './lib/memberships';
import type { Role } from './lib/roles';
import { defaultDivision, insertSeason, insertTenant } from './lib/tenantWrites';
import schema from './schema';
import { insertCampProgram, insertTournamentProgram, modules } from './test.setup';

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

const league = (name: string, location: string) => ({
  name,
  sport: 'soccer' as const,
  locations: [location],
  division: defaultDivision('soccer'),
});

async function setup() {
  const t = convexTest(schema, modules);
  betterAuthTest.register(t, 'betterAuth');
  const ids = await t.run(async (ctx) => {
    const organizationA = await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [{ name: 'Alpha Field', address: '1 Alpha St' }],
      leagues: [league('Coed 7v7', 'Alpha Field'), league('Sunday 4s', 'Alpha Field')],
    });
    const organizationB = await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [{ name: 'B Field', address: '9 B St' }],
      leagues: [league('B League', 'B Field')],
    });
    const leagueNamed = async (name: string) => {
      const row = (await ctx.db.query('leagues').collect()).find((l) => l.name === name)!;
      return { leagueId: row._id, programId: row.programId };
    };
    // No Better Auth user stands behind these rows; the list then shows an empty email.
    const person = async (
      authUserId: string,
      organizationId: Id<'organizations'>,
      role: Role,
      leagueIds: Id<'leagues'>[] = [],
      programIds: Id<'programs'>[] = [],
    ) => {
      const userId = await ctx.db.insert('users', {
        authUserId,
        name: authUserId,
        adultConfirmedAt: 1,
      });
      const membershipId = await insertMembership(ctx, userId, organizationId, role, {
        leagueIds,
        programIds,
      });
      return { authUserId, userId, membershipId };
    };
    const coed = await leagueNamed('Coed 7v7');
    const sunday = await leagueNamed('Sunday 4s');
    const leagueB = await leagueNamed('B League');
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
          playersPerSide: 7,
          minimumRosterSize: 7,
        },
        'published',
      );
    return {
      coedFall: await seasonOf(coed.leagueId, 'Fall 2030', 'fall-2030'),
      coedWinter: await seasonOf(coed.leagueId, 'Winter 2030', 'winter-2030'),
      seasonB: await seasonOf(leagueB.leagueId, 'B Season', 'b-season'),
      organizationA,
      organizationB,
      coed: coed.leagueId,
      coedProgram: coed.programId,
      sunday: sunday.leagueId,
      leagueB: leagueB.leagueId,
      gulf: await insertTournamentProgram(ctx, organizationA, 'Gulf Coast Beach Open', 'gulf'),
      junior: await insertCampProgram(ctx, organizationA, 'Junior Camp', 'junior'),
      tournamentB: await insertTournamentProgram(ctx, organizationB, 'B Open', 'b-open'),
      ownerA: await person('owner-a', organizationA, 'owner'),
      adminA2: await person('admin-a2', organizationA, 'admin'),
      organizerA: await person('organizer-a', organizationA, 'assigned', [coed.leagueId]),
      ownerB: await person('owner-b', organizationB, 'owner'),
    };
  });
  const as = (who: { authUserId: string }) => t.withIdentity(identity(who.authUserId));
  return {
    t,
    ...ids,
    asOwnerA: as(ids.ownerA),
    asAdminA2: as(ids.adminA2),
    asOrganizerA: as(ids.organizerA),
    asOwnerB: as(ids.ownerB),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const membership = (s: Setup, id: Id<'memberships'>) =>
  s.t.run((ctx) => ctx.db.get('memberships', id));

const stored = (s: Setup) =>
  s.t.run(async (ctx) => ({
    memberships: await ctx.db.query('memberships').collect(),
    organizations: await ctx.db.query('organizations').collect(),
  }));

const staffCountOf = (s: Setup, organizationId: Id<'organizations'>) =>
  s.t.run(async (ctx) => (await ctx.db.get('organizations', organizationId))!.staffCount);

const promote = (membershipId: Id<'memberships'>) => ({
  membershipId,
  fromRole: 'assigned' as const,
  role: 'admin' as const,
  leagueIds: [],
  programIds: [],
});

const demote = (
  membershipId: Id<'memberships'>,
  leagueIds: Id<'leagues'>[],
  programIds: Id<'programs'>[] = [],
) => ({
  membershipId,
  fromRole: 'admin' as const,
  role: 'assigned' as const,
  leagueIds,
  programIds,
});

describe('memberships.setRole', () => {
  test('makes a manager an admin with no leagues or programs, and keeps the staff count', async () => {
    const s = await setup();
    const before = await staffCountOf(s, s.organizationA);
    expect(
      await s.asOwnerA.mutation(api.memberships.setRole, promote(s.organizerA.membershipId)),
    ).toBeNull();
    const row = await membership(s, s.organizerA.membershipId);
    expect(row).toMatchObject({ role: 'admin', leagueIds: [] });
    expect(row).not.toHaveProperty('programIds');
    expect(await staffCountOf(s, s.organizationA)).toBe(before);
    await expect(
      s.asOrganizerA.query(api.memberships.listForOrganization, {
        organizationId: s.organizationA,
      }),
    ).resolves.toHaveLength(3);
  });

  test('makes an admin a manager of exactly the league and tournament given', async () => {
    const s = await setup();
    const before = await staffCountOf(s, s.organizationA);
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      demote(s.adminA2.membershipId, [s.coed, s.coed], [s.gulf]),
    );
    expect(await membership(s, s.adminA2.membershipId)).toMatchObject({
      role: 'assigned',
      leagueIds: [s.coed],
      programIds: [s.gulf],
    });
    expect(await staffCountOf(s, s.organizationA)).toBe(before);
    await s.asAdminA2.run(async (ctx) => {
      await expect(requireLeagueOrganizer(ctx, s.coed)).resolves.toBeDefined();
      await expect(requireLeagueOrganizer(ctx, s.sunday)).rejects.toThrow(/Not allowed/);
      await expect(requireProgramOrganizer(ctx, s.gulf)).resolves.toBeDefined();
      await expect(requireProgramOrganizer(ctx, s.junior)).rejects.toThrow(/Not allowed/);
    });
    await expect(
      s.asAdminA2.query(api.memberships.listForOrganization, { organizationId: s.organizationA }),
    ).rejects.toThrow(/Not allowed/);
  });

  test('a manager made one of leagues only stores no programIds', async () => {
    const s = await setup();
    await s.asOwnerA.mutation(api.memberships.setRole, demote(s.adminA2.membershipId, [s.coed]));
    expect(await membership(s, s.adminA2.membershipId)).not.toHaveProperty('programIds');
  });

  test('refuses the signed-out, a manager, another organization’s admin, and an unknown id, and writes nothing', async () => {
    const s = await setup();
    const gone = await s.t.run(async (ctx) => {
      const userId = await ctx.db.insert('users', {
        authUserId: 'x',
        name: 'x',
        adultConfirmedAt: 1,
      });
      const id = await ctx.db.insert('memberships', {
        userId,
        organizationId: s.organizationA,
        role: 'assigned',
        leagueIds: [s.coed],
      });
      await ctx.db.delete('memberships', id);
      return id;
    });
    const before = await stored(s);
    const args = promote(s.organizerA.membershipId);
    await expect(s.t.mutation(api.memberships.setRole, args)).rejects.toThrow(/Sign in required/);
    for (const caller of [s.asOrganizerA, s.asOwnerB]) {
      await expect(caller.mutation(api.memberships.setRole, args)).rejects.toThrow(/Not allowed/);
      await expect(
        caller.mutation(api.memberships.setRole, demote(s.adminA2.membershipId, [s.coed])),
      ).rejects.toThrow(/Not allowed/);
    }
    await expect(s.asOwnerA.mutation(api.memberships.setRole, promote(gone))).rejects.toThrow(
      /Not allowed/,
    );
    expect(await stored(s)).toEqual(before);
  });

  test('refuses the caller’s own membership for either role with ownRole', async () => {
    const s = await setup();
    const before = await stored(s);
    const own = s.ownerA.membershipId;
    await expect(
      s.asOwnerA.mutation(api.memberships.setRole, demote(own, [s.coed])),
    ).rejects.toMatchObject({ data: { code: 'ownRole' } });
    await expect(
      s.asOwnerA.mutation(api.memberships.setRole, {
        membershipId: own,
        fromRole: 'admin',
        role: 'admin',
        leagueIds: [],
        programIds: [],
      }),
    ).rejects.toMatchObject({ data: { code: 'ownRole' } });
    expect(await stored(s)).toEqual(before);
  });

  test('refuses a fromRole that is not the stored role with roleChanged, and writes nothing', async () => {
    const s = await setup();
    const before = await stored(s);
    await expect(
      s.asOwnerA.mutation(api.memberships.setRole, promote(s.adminA2.membershipId)),
    ).rejects.toMatchObject({ data: { code: 'roleChanged' } });
    await expect(
      s.asOwnerA.mutation(api.memberships.setRole, demote(s.organizerA.membershipId, [s.sunday])),
    ).rejects.toMatchObject({ data: { code: 'roleChanged' } });
    expect(await stored(s)).toEqual(before);
  });

  test('an admin made a manager can no longer change the role of the owner who did it', async () => {
    const s = await setup();
    await s.asOwnerA.mutation(api.memberships.setRole, demote(s.adminA2.membershipId, [s.coed]));
    await expect(
      s.asAdminA2.mutation(api.memberships.setRole, demote(s.ownerA.membershipId, [s.coed])),
    ).rejects.toThrow(/Not allowed/);
    expect(await membership(s, s.ownerA.membershipId)).toMatchObject({ role: 'owner' });
  });

  describe('assignments', () => {
    test('refuses a manager with no assignment with the invite’s message for the organization’s program types', async () => {
      const s = await setup();
      const before = await stored(s);
      await expect(
        s.asOwnerA.mutation(api.memberships.setRole, demote(s.adminA2.membershipId, [])),
      ).rejects.toMatchObject({
        data: {
          field: 'leagues',
          code: 'leaguesEmpty',
          message: 'Choose at least one league, season, tournament, or camp.',
        },
      });
      expect(await stored(s)).toEqual(before);
    });

    test('names only leagues when the organization offers no other program', async () => {
      const s = await setup();
      await s.t.run(async (ctx) => {
        await ctx.db.delete('programs', s.gulf);
        await ctx.db.delete('programs', s.junior);
      });
      await expect(
        s.asOwnerA.mutation(api.memberships.setRole, demote(s.adminA2.membershipId, [])),
      ).rejects.toMatchObject({
        data: { code: 'leaguesEmpty', message: 'Choose at least one league or season.' },
      });
    });

    test('refuses another organization’s league or tournament, and a league’s program, with assignmentGone', async () => {
      const s = await setup();
      const before = await stored(s);
      const cases: [Id<'leagues'>[], Id<'programs'>[]][] = [
        [[s.leagueB], []],
        [[s.coed, s.leagueB], []],
        [[s.coed], [s.tournamentB]],
        [[], [s.coedProgram]],
        [[s.coed], [s.gulf, s.coedProgram]],
      ];
      for (const [leagueIds, programIds] of cases) {
        await expect(
          s.asOwnerA.mutation(
            api.memberships.setRole,
            demote(s.adminA2.membershipId, leagueIds, programIds),
          ),
        ).rejects.toMatchObject({ data: { code: 'assignmentGone' } });
      }
      expect(await stored(s)).toEqual(before);
    });

    test('refuses a deleted league or program with assignmentGone', async () => {
      const s = await setup();
      await s.t.run(async (ctx) => {
        await ctx.db.delete('leagues', s.sunday);
        await ctx.db.delete('programs', s.junior);
      });
      for (const [leagueIds, programIds] of [
        [[s.sunday], []],
        [[s.coed], [s.junior]],
      ] as [Id<'leagues'>[], Id<'programs'>[]][]) {
        await expect(
          s.asOwnerA.mutation(
            api.memberships.setRole,
            demote(s.adminA2.membershipId, leagueIds, programIds),
          ),
        ).rejects.toMatchObject({ data: { code: 'assignmentGone' } });
      }
    });

    test('throws for an admin given a league, a season, or a program, and writes nothing', async () => {
      const s = await setup();
      const before = await stored(s);
      for (const extra of [
        { leagueIds: [s.coed] },
        { seasonIds: [s.coedFall] },
        { programIds: [s.gulf] },
      ]) {
        await expect(
          s.asOwnerA.mutation(api.memberships.setRole, {
            ...promote(s.organizerA.membershipId),
            ...extra,
          }),
        ).rejects.toThrow(/An owner or admin carries no leagues, seasons, or programs/);
      }
      expect(await stored(s)).toEqual(before);
    });
  });

  describe('the same role', () => {
    test('replaces a manager’s assignments and keeps the staff count', async () => {
      const s = await setup();
      const before = await staffCountOf(s, s.organizationA);
      await s.asOwnerA.mutation(api.memberships.setRole, {
        membershipId: s.organizerA.membershipId,
        fromRole: 'assigned',
        role: 'assigned',
        leagueIds: [s.sunday],
        programIds: [],
      });
      expect(await membership(s, s.organizerA.membershipId)).toMatchObject({
        role: 'assigned',
        leagueIds: [s.sunday],
      });
      expect(await staffCountOf(s, s.organizationA)).toBe(before);
    });

    test('leaves another admin unchanged', async () => {
      const s = await setup();
      const before = await stored(s);
      expect(
        await s.asOwnerA.mutation(api.memberships.setRole, {
          membershipId: s.adminA2.membershipId,
          fromRole: 'admin',
          role: 'admin',
          leagueIds: [],
          programIds: [],
        }),
      ).toBeNull();
      expect(await stored(s)).toEqual(before);
    });
  });
});

describe('memberships.listForOrganization ids', () => {
  test('returns a manager’s league and program ids, leaving out a deleted or foreign one as its name is', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.patch('memberships', s.organizerA.membershipId, {
        leagueIds: [s.coed, s.sunday, s.leagueB],
        programIds: [s.junior, s.tournamentB, s.gulf],
      });
      await ctx.db.delete('leagues', s.sunday);
      await ctx.db.delete('programs', s.gulf);
    });
    const rows = await s.asOwnerA.query(api.memberships.listForOrganization, {
      organizationId: s.organizationA,
    });
    const organizer = rows.find((row) => row.name === 'organizer-a')!;
    expect(organizer).toMatchObject({
      leagueNames: ['Coed 7v7'],
      leagueIds: [s.coed],
      campNames: ['Junior Camp'],
      programIds: [s.junior],
    });
    expect(organizer).not.toHaveProperty('tournamentNames');
    const admin = rows.find((row) => row.name === 'owner-a')!;
    expect(admin).not.toHaveProperty('leagueIds');
    expect(admin).not.toHaveProperty('programIds');
  });
});

describe('memberships.setRole: tenancy and stale pages', () => {
  test('an admin of one organization who is a manager of another cannot change a role there', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await insertMembership(ctx, s.ownerA.userId, s.organizationB, 'assigned', {
        leagueIds: [s.leagueB],
      });
    });
    const before = await stored(s);
    await expect(
      s.asOwnerA.mutation(api.memberships.setRole, demote(s.ownerB.membershipId, [s.leagueB])),
    ).rejects.toThrow(/Not allowed/);
    expect(await stored(s)).toEqual(before);
  });

  test('an Undo with the listed ids puts back the manager’s leagues, seasons, and programs exactly', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.patch('memberships', s.organizerA.membershipId, {
        programIds: [s.gulf, s.junior],
      });
    });
    const original = await membership(s, s.organizerA.membershipId);
    const rows = await s.asOwnerA.query(api.memberships.listForOrganization, {
      organizationId: s.organizationA,
    });
    const row = rows.find((r) => r.membershipId === s.organizerA.membershipId)!;
    await s.asOwnerA.mutation(api.memberships.setRole, promote(s.organizerA.membershipId));
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      demote(s.organizerA.membershipId, row.leagueIds ?? [], row.programIds ?? []),
    );
    expect(await membership(s, s.organizerA.membershipId)).toEqual(original);
  });

  test('a late Undo after another owner changed the role again refuses roleChanged and keeps that change', async () => {
    const s = await setup();
    await s.asOwnerA.mutation(api.memberships.setRole, promote(s.organizerA.membershipId));
    await s.t.run((ctx) => ctx.db.patch('memberships', s.adminA2.membershipId, { role: 'owner' }));
    await s.asAdminA2.mutation(
      api.memberships.setRole,
      demote(s.organizerA.membershipId, [s.sunday]),
    );
    await expect(
      s.asOwnerA.mutation(api.memberships.setRole, demote(s.organizerA.membershipId, [s.coed])),
    ).rejects.toMatchObject({ data: { code: 'roleChanged' } });
    expect(await membership(s, s.organizerA.membershipId)).toMatchObject({
      role: 'assigned',
      leagueIds: [s.sunday],
    });
  });

  test('stores a program given twice once', async () => {
    const s = await setup();
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      demote(s.adminA2.membershipId, [], [s.gulf, s.gulf]),
    );
    expect(await membership(s, s.adminA2.membershipId)).toMatchObject({
      role: 'assigned',
      leagueIds: [],
      programIds: [s.gulf],
    });
  });
});

describe('memberships.setRole: stale assignments', () => {
  const change = (
    membershipId: Id<'memberships'>,
    leagueIds: Id<'leagues'>[],
    programIds: Id<'programs'>[],
    fromAssignments: { leagueIds: Id<'leagues'>[]; programIds: Id<'programs'>[] },
  ) => ({
    membershipId,
    fromRole: 'assigned' as const,
    role: 'assigned' as const,
    leagueIds,
    programIds,
    fromAssignments,
  });

  async function organizerOfCoedAndGulf() {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.patch('memberships', s.organizerA.membershipId, { programIds: [s.gulf] });
    });
    return s;
  }

  test('replaces the assignments when fromAssignments matches, in any order or repeated, and keeps the staff count', async () => {
    const s = await organizerOfCoedAndGulf();
    const before = await staffCountOf(s, s.organizationA);
    expect(
      await s.asOwnerA.mutation(
        api.memberships.setRole,
        change(s.organizerA.membershipId, [s.sunday, s.sunday], [s.junior], {
          leagueIds: [s.coed, s.coed],
          programIds: [s.gulf, s.gulf],
        }),
      ),
    ).toBeNull();
    expect(await membership(s, s.organizerA.membershipId)).toMatchObject({
      role: 'assigned',
      leagueIds: [s.sunday],
      programIds: [s.junior],
    });
    expect(await staffCountOf(s, s.organizationA)).toBe(before);
  });

  test('compares the ids as sets, whatever their order', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.patch('memberships', s.organizerA.membershipId, {
        leagueIds: [s.coed, s.sunday],
        programIds: [s.gulf, s.junior],
      });
    });
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      change(s.organizerA.membershipId, [s.coed], [], {
        leagueIds: [s.sunday, s.coed],
        programIds: [s.junior, s.gulf],
      }),
    );
    expect(await membership(s, s.organizerA.membershipId)).toMatchObject({
      leagueIds: [s.coed],
    });
  });

  test('refuses fromAssignments that differs from the stored assignments with assignmentsChanged, and writes nothing', async () => {
    const s = await organizerOfCoedAndGulf();
    const before = await stored(s);
    const stale: { leagueIds: Id<'leagues'>[]; programIds: Id<'programs'>[] }[] = [
      { leagueIds: [s.sunday], programIds: [s.gulf] },
      { leagueIds: [s.coed], programIds: [] },
      { leagueIds: [s.coed, s.sunday], programIds: [s.gulf] },
      { leagueIds: [s.coed], programIds: [s.gulf, s.junior] },
    ];
    for (const fromAssignments of stale) {
      await expect(
        s.asOwnerA.mutation(
          api.memberships.setRole,
          change(s.organizerA.membershipId, [s.sunday], [], fromAssignments),
        ),
      ).rejects.toMatchObject({ data: { code: 'assignmentsChanged' } });
    }
    expect(await stored(s)).toEqual(before);
  });

  test('refuses a stored role other than fromRole with roleChanged, before comparing the assignments', async () => {
    const s = await setup();
    const before = await stored(s);
    await expect(
      s.asOwnerA.mutation(
        api.memberships.setRole,
        change(s.adminA2.membershipId, [s.sunday], [], { leagueIds: [s.coed], programIds: [] }),
      ),
    ).rejects.toMatchObject({ data: { code: 'roleChanged' } });
    expect(await stored(s)).toEqual(before);
  });

  test('ignores a deleted or foreign league or program in the stored assignments', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.patch('memberships', s.organizerA.membershipId, {
        leagueIds: [s.coed, s.sunday, s.leagueB],
        programIds: [s.gulf, s.junior, s.tournamentB, s.coedProgram],
      });
      await ctx.db.delete('leagues', s.sunday);
      await ctx.db.delete('programs', s.junior);
    });
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      change(s.organizerA.membershipId, [s.coed], [], {
        leagueIds: [s.coed],
        programIds: [s.gulf],
      }),
    );
    expect(await membership(s, s.organizerA.membershipId)).toMatchObject({
      leagueIds: [s.coed],
    });
  });

  test('ignores a deleted or foreign league or program in fromAssignments', async () => {
    const s = await organizerOfCoedAndGulf();
    await s.t.run(async (ctx) => {
      await ctx.db.delete('leagues', s.sunday);
      await ctx.db.delete('programs', s.junior);
    });
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      change(s.organizerA.membershipId, [s.coed], [], {
        leagueIds: [s.coed, s.sunday, s.leagueB],
        programIds: [s.gulf, s.junior, s.tournamentB, s.coedProgram],
      }),
    );
    expect(await membership(s, s.organizerA.membershipId)).toMatchObject({
      leagueIds: [s.coed],
    });
  });

  test('a league deleted since, in both fromAssignments and the chosen ids, refuses assignmentGone', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      await ctx.db.patch('memberships', s.organizerA.membershipId, {
        leagueIds: [s.coed, s.sunday],
      });
      await ctx.db.delete('leagues', s.sunday);
    });
    const before = await stored(s);
    await expect(
      s.asOwnerA.mutation(
        api.memberships.setRole,
        change(s.organizerA.membershipId, [s.coed, s.sunday], [], {
          leagueIds: [s.coed, s.sunday],
          programIds: [],
        }),
      ),
    ).rejects.toMatchObject({ data: { code: 'assignmentGone' } });
    expect(await stored(s)).toEqual(before);
  });

  test('refuses an empty choice with leaguesEmpty once fromAssignments matches', async () => {
    const s = await setup();
    await expect(
      s.asOwnerA.mutation(
        api.memberships.setRole,
        change(s.organizerA.membershipId, [], [], { leagueIds: [s.coed], programIds: [] }),
      ),
    ).rejects.toMatchObject({ data: { code: 'leaguesEmpty' } });
  });

  test('the manager then runs the new league and tournament only', async () => {
    const s = await organizerOfCoedAndGulf();
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      change(s.organizerA.membershipId, [s.sunday], [s.junior], {
        leagueIds: [s.coed],
        programIds: [s.gulf],
      }),
    );
    await s.asOrganizerA.run(async (ctx) => {
      await expect(requireLeagueOrganizer(ctx, s.coed)).rejects.toThrow(/Not allowed/);
      await expect(requireLeagueOrganizer(ctx, s.sunday)).resolves.toBeDefined();
      await expect(requireProgramOrganizer(ctx, s.gulf)).rejects.toThrow(/Not allowed/);
      await expect(requireProgramOrganizer(ctx, s.junior)).resolves.toBeDefined();
    });
  });

  test('refuses the signed-out, and a manager on their own or another manager’s membership, and writes nothing', async () => {
    const s = await setup();
    const other = await s.t.run(async (ctx) => {
      const userId = await ctx.db.insert('users', {
        authUserId: 'organizer-a2',
        name: 'organizer-a2',
        adultConfirmedAt: 1,
      });
      return insertMembership(ctx, userId, s.organizationA, 'assigned', { leagueIds: [s.sunday] });
    });
    const before = await stored(s);
    const own = change(s.organizerA.membershipId, [s.coed, s.sunday], [s.gulf], {
      leagueIds: [s.coed],
      programIds: [],
    });
    await expect(s.t.mutation(api.memberships.setRole, own)).rejects.toThrow(/Sign in required/);
    await expect(s.asOrganizerA.mutation(api.memberships.setRole, own)).rejects.toThrow(
      /Not allowed/,
    );
    await expect(
      s.asOrganizerA.mutation(
        api.memberships.setRole,
        change(other, [s.coed], [], { leagueIds: [s.sunday], programIds: [] }),
      ),
    ).rejects.toThrow(/Not allowed/);
    expect(await stored(s)).toEqual(before);
  });

  test('an admin of another organization cannot change a manager, even one who is also staff there', async () => {
    const s = await setup();
    const organizerB = await s.t.run((ctx) =>
      insertMembership(ctx, s.organizerA.userId, s.organizationB, 'assigned', {
        leagueIds: [s.leagueB],
      }),
    );
    const before = await stored(s);
    await expect(
      s.asOwnerB.mutation(
        api.memberships.setRole,
        change(s.organizerA.membershipId, [s.sunday], [], { leagueIds: [s.coed], programIds: [] }),
      ),
    ).rejects.toThrow(/Not allowed/);
    await expect(
      s.asOwnerA.mutation(
        api.memberships.setRole,
        change(organizerB, [s.leagueB], [], { leagueIds: [s.leagueB], programIds: [] }),
      ),
    ).rejects.toThrow(/Not allowed/);
    expect(await stored(s)).toEqual(before);
  });

  test('refuses another organization’s league or tournament in the chosen ids with assignmentGone', async () => {
    const s = await setup();
    const before = await stored(s);
    for (const [leagueIds, programIds] of [
      [[s.coed, s.leagueB], []],
      [[s.coed], [s.tournamentB]],
    ] as [Id<'leagues'>[], Id<'programs'>[]][]) {
      await expect(
        s.asOwnerA.mutation(
          api.memberships.setRole,
          change(s.organizerA.membershipId, leagueIds, programIds, {
            leagueIds: [s.coed],
            programIds: [],
          }),
        ),
      ).rejects.toMatchObject({ data: { code: 'assignmentGone' } });
    }
    expect(await stored(s)).toEqual(before);
  });
});

describe('memberships.setRole: two admins change the same manager', () => {
  const change = (
    membershipId: Id<'memberships'>,
    leagueIds: Id<'leagues'>[],
    fromLeagueIds: Id<'leagues'>[],
  ) => ({
    membershipId,
    fromRole: 'assigned' as const,
    role: 'assigned' as const,
    leagueIds,
    programIds: [],
    fromAssignments: { leagueIds: fromLeagueIds, programIds: [] },
  });

  test('the second Save from the same page read refuses assignmentsChanged and keeps the first Save', async () => {
    const s = await setup();
    const { coed, sunday, gulf } = s;
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      change(s.organizerA.membershipId, [sunday], [coed]),
    );
    await expect(
      s.asAdminA2.mutation(api.memberships.setRole, {
        ...change(s.organizerA.membershipId, [coed], [coed]),
        programIds: [gulf],
      }),
    ).rejects.toMatchObject({ data: { code: 'assignmentsChanged' } });
    const kept = await membership(s, s.organizerA.membershipId);
    expect(kept?.leagueIds).toEqual([sunday]);
    expect(kept?.programIds ?? []).toEqual([]);
  });

  test('a late Undo refuses assignmentsChanged once another admin saved over the change', async () => {
    const s = await setup();
    const { coed, sunday } = s;
    await s.asOwnerA.mutation(
      api.memberships.setRole,
      change(s.organizerA.membershipId, [sunday], [coed]),
    );
    await s.asAdminA2.mutation(
      api.memberships.setRole,
      change(s.organizerA.membershipId, [coed, sunday], [sunday]),
    );
    await expect(
      s.asOwnerA.mutation(
        api.memberships.setRole,
        change(s.organizerA.membershipId, [coed], [sunday]),
      ),
    ).rejects.toMatchObject({ data: { code: 'assignmentsChanged' } });
    expect(await membership(s, s.organizerA.membershipId)).toMatchObject({
      leagueIds: [coed, sunday],
    });
  });

  test('an admin changing their own membership is refused ownRole before the assignments are compared', async () => {
    const s = await setup();
    const before = await stored(s);
    await expect(
      s.asOwnerA.mutation(api.memberships.setRole, {
        ...change(s.ownerA.membershipId, [s.coed], [s.sunday]),
        fromRole: 'admin',
      }),
    ).rejects.toMatchObject({ data: { code: 'ownRole' } });
    expect(await stored(s)).toEqual(before);
  });
});

describe('memberships.setRole: single seasons', () => {
  const seasonManager = (
    s: Setup,
    seasonIds: Id<'seasons'>[],
    leagueIds: Id<'leagues'>[] = [],
  ) => ({ ...demote(s.adminA2.membershipId, leagueIds), seasonIds });

  test('makes an admin a manager of one season alone, which the staff list names with its league', async () => {
    const s = await setup();
    await s.asOwnerA.mutation(api.memberships.setRole, seasonManager(s, [s.coedFall, s.coedFall]));
    expect(await membership(s, s.adminA2.membershipId)).toMatchObject({
      role: 'assigned',
      leagueIds: [],
      seasonIds: [s.coedFall],
    });
    const rows = await s.asOwnerA.query(api.memberships.listForOrganization, {
      organizationId: s.organizationA,
    });
    expect(rows.find(({ name }) => name === 'admin-a2')).toMatchObject({
      leagueNames: [],
      seasons: [
        { seasonId: s.coedFall, name: 'Fall 2030', leagueId: s.coed, leagueName: 'Coed 7v7' },
      ],
    });
    await s.asAdminA2.run(async (ctx) => {
      await expect(requireLeagueOrganizer(ctx, s.coed)).rejects.toThrow(/Not allowed/);
    });
  });

  test('stores only the league when a season of it is given beside it, and keeps a season of another league', async () => {
    const s = await setup();
    await s.asOwnerA.mutation(api.memberships.setRole, seasonManager(s, [s.coedFall], [s.coed]));
    const covered = await membership(s, s.adminA2.membershipId);
    expect(covered).toMatchObject({ leagueIds: [s.coed] });
    expect(covered).not.toHaveProperty('seasonIds');

    await s.asOwnerA.mutation(api.memberships.setRole, {
      ...seasonManager(s, [s.coedFall], [s.sunday]),
      fromRole: 'assigned',
    });
    expect(await membership(s, s.adminA2.membershipId)).toMatchObject({
      leagueIds: [s.sunday],
      seasonIds: [s.coedFall],
    });
  });

  test('refuses another organization’s season and a deleted one with assignmentGone, and writes nothing', async () => {
    const s = await setup();
    await s.t.run((ctx) => ctx.db.delete('seasons', s.coedWinter));
    const before = await stored(s);
    for (const seasonIds of [[s.seasonB], [s.coedFall, s.seasonB], [s.coedWinter]]) {
      await expect(
        s.asOwnerA.mutation(api.memberships.setRole, seasonManager(s, seasonIds)),
      ).rejects.toMatchObject({ data: { code: 'assignmentGone' } });
    }
    expect(await stored(s)).toEqual(before);
  });

  test('refuses a save from a page that shows other seasons than the stored ones, and Undo puts them back', async () => {
    const s = await setup();
    await s.asOwnerA.mutation(api.memberships.setRole, seasonManager(s, [s.coedFall]));
    const before = await stored(s);
    const save = (seasonIds: Id<'seasons'>[], shown: { seasonIds?: Id<'seasons'>[] }) =>
      s.asOwnerA.mutation(api.memberships.setRole, {
        ...seasonManager(s, seasonIds),
        fromRole: 'assigned',
        fromAssignments: { leagueIds: [], programIds: [], ...shown },
      });
    for (const shown of [{ seasonIds: [s.coedWinter] }, { seasonIds: [] }, {}]) {
      await expect(save([s.coedWinter], shown)).rejects.toMatchObject({
        data: { code: 'assignmentsChanged' },
      });
    }
    expect(await stored(s)).toEqual(before);

    await save([s.coedWinter], { seasonIds: [s.coedFall] });
    await save([s.coedFall], { seasonIds: [s.coedWinter] });
    expect(await stored(s)).toEqual(before);
  });

  test('a manager made an admin keeps no season', async () => {
    const s = await setup();
    await s.asOwnerA.mutation(api.memberships.setRole, seasonManager(s, [s.coedFall]));
    await s.asOwnerA.mutation(api.memberships.setRole, promote(s.adminA2.membershipId));
    expect(await membership(s, s.adminA2.membershipId)).not.toHaveProperty('seasonIds');
  });
});
