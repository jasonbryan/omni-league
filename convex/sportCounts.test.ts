/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { describe, expect, test } from 'vitest';
import { api } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { insertLeague, insertTenant, defaultDivision } from './lib/tenantWrites';
import { PUBLIC_LIST_MAX_PAGE, PUBLIC_LIST_PAGE_SIZE } from './organizations';
import schema from './schema';
import { modules } from './test.setup';

function setup() {
  return convexTest(schema, modules);
}

type T = ReturnType<typeof setup>;

async function recount(t: T, organizationId: Id<'organizations'>) {
  return t.run(async (ctx) => {
    const leagues = await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_name', (q) => q.eq('organizationId', organizationId))
      .collect();
    const leagueCounts: Record<string, number> = {};
    const rows = new Map<string, number>();
    for (const league of leagues) {
      leagueCounts[league.sport] = (leagueCounts[league.sport] ?? 0) + 1;
      for (const id of new Set(league.locationIds)) {
        const key = `${league.sport}/${id}`;
        rows.set(key, (rows.get(key) ?? 0) + 1);
      }
    }
    const locationCounts: Record<string, number> = {};
    for (const key of rows.keys()) {
      const sport = key.split('/')[0];
      locationCounts[sport] = (locationCounts[sport] ?? 0) + 1;
    }
    return { leagueCounts, locationCounts, rows: [...rows].sort() };
  });
}

async function stored(t: T, organizationId: Id<'organizations'>) {
  return t.run(async (ctx) => {
    const organization = await ctx.db.get('organizations', organizationId);
    const rows = await ctx.db
      .query('sportLocations')
      .withIndex('by_organizationId_and_sport_and_locationId', (q) =>
        q.eq('organizationId', organizationId),
      )
      .collect();
    return {
      leagueCounts: organization?.sportLeagueCounts,
      locationCounts: organization?.sportLocationCounts,
      rows: rows.map((row) => [`${row.sport}/${row.locationId}`, row.leagueCount] as const).sort(),
    };
  });
}

describe('the sport filter at the page cap with real rows', () => {
  async function seedBig(t: T) {
    const names = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => `${prefix} ${String(i).padStart(3, '0')}`);
    await t.run((ctx) =>
      insertTenant(ctx, {
        organization: { name: 'Big', slug: 'big' },
        locations: [{ name: 'Only Field', address: '1 Field Rd' }],
        leagues: [
          ...names('Soccer', 236).map((name) => ({
            name,
            sport: 'soccer' as const,
            locations: ['Only Field'],
            division: defaultDivision('soccer' as const),
          })),
          ...names('Soft', 12).map((name) => ({
            name,
            sport: 'softball' as const,
            locations: ['Only Field'],
            division: defaultDivision('softball' as const),
          })),
        ],
      }),
    );
    return names('Soccer', 236).map((name) => name.toLowerCase());
  }

  test('total is the sport count, pageCount is capped at 40, and page 40 holds rows 196 to 200', async () => {
    const t = setup();
    const sorted = await seedBig(t);
    const last = await t.query(api.organizations.listPublicLeagues, {
      slug: 'big',
      page: PUBLIC_LIST_MAX_PAGE,
      sport: 'soccer',
    });
    expect(last).toMatchObject({
      page: PUBLIC_LIST_MAX_PAGE,
      pageCount: PUBLIC_LIST_MAX_PAGE,
      total: 236,
    });
    expect(last.rows.map((row) => row.name.toLowerCase())).toEqual(
      sorted.slice((PUBLIC_LIST_MAX_PAGE - 1) * PUBLIC_LIST_PAGE_SIZE, 200),
    );
    expect(last.rows).toHaveLength(PUBLIC_LIST_PAGE_SIZE);
    expect(last.rows.every((row) => row.sportName === 'Soccer')).toBe(true);
  });

  test.each([41, 42, 1e6, Number.MAX_SAFE_INTEGER])(
    'page %d is past the cap and returns page 1 with the first 5',
    async (page) => {
      const t = setup();
      const sorted = await seedBig(t);
      const result = await t.query(api.organizations.listPublicLeagues, {
        slug: 'big',
        page,
        sport: 'soccer',
      });
      expect(result).toMatchObject({ page: 1, pageCount: PUBLIC_LIST_MAX_PAGE, total: 236 });
      expect(result.rows.map((row) => row.name.toLowerCase())).toEqual(sorted.slice(0, 5));
    },
  );

  test('the softball list of the same organization is its own 12 leagues on 3 pages', async () => {
    const t = setup();
    await seedBig(t);
    const page3 = await t.query(api.organizations.listPublicLeagues, {
      slug: 'big',
      page: 3,
      sport: 'softball',
    });
    expect(page3).toMatchObject({ page: 3, pageCount: 3, total: 12 });
    expect(page3.rows.map((row) => row.name)).toEqual(['Soft 010', 'Soft 011']);
  });

  test('a zero sport counter returns the empty page 1 whatever the page, even with rows present', async () => {
    const t = setup();
    await seedBig(t);
    const organizationId = await t.run(async (ctx) => {
      const organization = await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'big'))
        .unique();
      return organization!._id;
    });
    await t.run((ctx) =>
      ctx.db.patch('organizations', organizationId, { sportLeagueCounts: { soccer: 0 } }),
    );
    for (const page of [1, 2, 40, 41, 0]) {
      expect(
        await t.query(api.organizations.listPublicLeagues, { slug: 'big', page, sport: 'soccer' }),
      ).toEqual({ rows: [], page: 1, pageCount: 0, total: 0 });
    }
  });
});

describe('several writes at once', () => {
  test('five concurrent insertLeague calls at one shared location count 5 leagues, 1 location, and one row of 5', async () => {
    const t = setup();
    const organizationId = await t.run((ctx) =>
      insertTenant(ctx, {
        organization: { name: 'Busy', slug: 'busy' },
        locations: [{ name: 'Shared', address: '1 Shared Rd' }],
        leagues: [],
      }),
    );
    await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map((name) =>
        t.run((ctx) =>
          insertLeague(ctx, organizationId, {
            name,
            sport: 'soccer',
            locations: ['Shared'],
            division: defaultDivision('soccer'),
          }),
        ),
      ),
    );
    const after = await stored(t, organizationId);
    expect(after.leagueCounts).toEqual({ soccer: 5 });
    expect(after.locationCounts).toEqual({ soccer: 1 });
    expect(after.rows.map(([, count]) => count)).toEqual([5]);
    const expected = await recount(t, organizationId);
    expect(after.leagueCounts).toEqual(expected.leagueCounts);
    expect(after.locationCounts).toEqual(expected.locationCounts);
    expect(after.rows.map(([key, count]) => [key, count])).toEqual(expected.rows);
    expect(await t.query(api.organizations.getPublicPage, { slug: 'busy' })).toMatchObject({
      sportCount: 1,
      sports: [{ key: 'soccer', leagueCount: 5, locationCount: 1 }],
    });
  });
});
