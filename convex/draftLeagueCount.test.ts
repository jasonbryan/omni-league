/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { describe, expect, test } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { ADMIN_LEAGUES_LIMIT } from './leagues';
import { insertLeague, insertTenant, defaultDivision } from './lib/tenantWrites';
import schema from './schema';
import { modules } from './test.setup';

const identity = (authUserId: string) => ({
  subject: authUserId,
  issuer: 'http://127.0.0.1:3211',
  email: `${authUserId}@example.test`,
  emailVerified: false,
  name: authUserId,
  sessionId: 's1',
});

const FIELD = 'Alpha Field';

async function setup() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const tenant = (name: string, slug: string) =>
      insertTenant(ctx, {
        organization: { name, slug },
        locations: [{ name: FIELD, address: '1 Alpha St' }],
        leagues: [
          {
            name: 'Published One',
            sport: 'soccer',
            locations: [FIELD],
            division: defaultDivision('soccer'),
          },
          {
            name: 'Draft One',
            sport: 'soccer',
            locations: [FIELD],
            status: 'draft',
            division: defaultDivision('soccer'),
          },
        ],
      });
    const organizationA = await tenant('Org A', 'org-a');
    const organizationB = await tenant('Org B', 'org-b');
    const member = async (
      authUserId: string,
      organizationId: Id<'organizations'> | null,
      role: 'orgAdmin' | 'leagueOrganizer' = 'orgAdmin',
    ) => {
      const userId = await ctx.db.insert('users', {
        authUserId,
        name: authUserId,
        adultConfirmedAt: 1,
      });
      if (organizationId) {
        await ctx.db.insert('memberships', { userId, organizationId, role, leagueIds: [] });
      }
    };
    await member('admin-a', organizationA);
    await member('organizer-a', organizationA, 'leagueOrganizer');
    await member('admin-b', organizationB);
    await member('stranger', null);
    const locationA = (await ctx.db
      .query('locations')
      .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', organizationA))
      .first())!._id;
    return { organizationA, organizationB, locationA };
  });
  return {
    t,
    ...ids,
    asAdminA: t.withIdentity(identity('admin-a')),
    asOrganizerA: t.withIdentity(identity('organizer-a')),
    asAdminB: t.withIdentity(identity('admin-b')),
    asStranger: t.withIdentity(identity('stranger')),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

function storedAndRecount(s: Setup, organizationId: Id<'organizations'>) {
  return s.t.run(async (ctx) => {
    const organization = await ctx.db.get('organizations', organizationId);
    const leagues = await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', organizationId))
      .collect();
    return {
      stored: organization?.draftLeagueCount,
      recount: leagues.filter((league) => league.status === 'draft').length,
    };
  });
}

async function expectCountersMatch(s: Setup): Promise<void> {
  for (const organizationId of [s.organizationA, s.organizationB]) {
    const { stored, recount } = await storedAndRecount(s, organizationId);
    expect(stored).toBe(recount);
  }
}

const newLeague = (s: Setup, slug: string) => ({
  organizationId: s.organizationA,
  name: `League ${slug}`,
  slug,
  sport: 'beachVolleyball' as const,
  locationIds: [s.locationA],
  gender: 'coed' as const,
  playersPerSide: 4,
  level: 'bb' as const,
  ageGroup: 'adult',
});

const draftIdOf = (s: Setup, organizationId: Id<'organizations'>) =>
  s.t.run(async (ctx) => {
    const draft = await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_status_and_sortName', (q) =>
        q.eq('organizationId', organizationId).eq('status', 'draft'),
      )
      .first();
    return draft!._id;
  });

describe('leagues.draftCount', () => {
  test('returns the organization’s draft count to its org admin', async () => {
    const s = await setup();
    expect(
      await s.asAdminA.query(api.leagues.draftCount, { organizationId: s.organizationA }),
    ).toBe(1);
  });

  test('refuses the unauthenticated, a league organizer, a non-member, and another organization’s admin', async () => {
    const s = await setup();
    const args = { organizationId: s.organizationA };
    await expect(s.t.query(api.leagues.draftCount, args)).rejects.toThrow(/Sign in required/);
    await expect(s.asOrganizerA.query(api.leagues.draftCount, args)).rejects.toThrow(/Not allowed/);
    await expect(s.asStranger.query(api.leagues.draftCount, args)).rejects.toThrow(/Not allowed/);
    await expect(s.asAdminB.query(api.leagues.draftCount, args)).rejects.toThrow(/Not allowed/);
  });

  test('counts past the 200 rows the league list stops at', async () => {
    const s = await setup();
    await s.t.run(async (ctx) => {
      for (let n = 0; n < ADMIN_LEAGUES_LIMIT; n++) {
        await insertLeague(ctx, s.organizationA, {
          name: `Extra ${n}`,
          sport: 'soccer',
          locations: [FIELD],
          status: 'draft',
          division: defaultDivision('soccer'),
        });
      }
    });
    const args = { organizationId: s.organizationA };
    expect(await s.asAdminA.query(api.leagues.draftCount, args)).toBe(ADMIN_LEAGUES_LIMIT + 1);
    expect(await s.asAdminA.query(api.leagues.listForAdmin, args)).toHaveLength(
      ADMIN_LEAGUES_LIMIT,
    );
  });
});

describe('the draft league counter', () => {
  test('equals a recount of the rows after every writer', async () => {
    const s = await setup();
    await expectCountersMatch(s);
    await s.asAdminA.mutation(api.leagues.create, newLeague(s, 'one'));
    await expectCountersMatch(s);
    await s.asAdminA.mutation(api.leagues.create, newLeague(s, 'two'));
    await expectCountersMatch(s);
    expect((await storedAndRecount(s, s.organizationA)).stored).toBe(3);
    await s.asAdminA.mutation(api.leagues.publish, {
      leagueId: await draftIdOf(s, s.organizationA),
    });
    await expectCountersMatch(s);
    expect((await storedAndRecount(s, s.organizationA)).stored).toBe(2);
    await s.t.run((ctx) =>
      insertLeague(ctx, s.organizationA, {
        name: 'Seeded draft',
        sport: 'soccer',
        locations: [FIELD],
        status: 'draft',
        division: defaultDivision('soccer'),
      }),
    );
    await s.t.run((ctx) =>
      insertLeague(ctx, s.organizationA, {
        name: 'Seeded published',
        sport: 'soccer',
        locations: [FIELD],
        division: defaultDivision('soccer'),
      }),
    );
    await expectCountersMatch(s);
    expect((await storedAndRecount(s, s.organizationA)).stored).toBe(3);
    expect((await storedAndRecount(s, s.organizationB)).stored).toBe(1);
  });

  test('publishing a published league changes nothing', async () => {
    const s = await setup();
    const leagueId = await draftIdOf(s, s.organizationA);
    await s.asAdminA.mutation(api.leagues.publish, { leagueId });
    await s.asAdminA.mutation(api.leagues.publish, { leagueId });
    expect(await storedAndRecount(s, s.organizationA)).toEqual({ stored: 0, recount: 0 });
  });

  test('starts at 0 for a new organization', async () => {
    const s = await setup();
    const organizationId = await s.t.run((ctx) =>
      insertTenant(ctx, {
        organization: { name: 'Org C', slug: 'org-c' },
        locations: [],
        leagues: [],
      }),
    );
    expect((await storedAndRecount(s, organizationId)).stored).toBe(0);
  });
});
