/// <reference types="vite/client" />
import { convexTest } from 'convex-test';
import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import { api } from './_generated/api';
import { insertSeason, insertTenant, type NewSeason, defaultDivision } from './lib/tenantWrites';
import schema from './schema';
import { modules, setTeamCounts } from './test.setup';

const seasonsSource = readFileSync(new URL('./seasons.ts', import.meta.url), 'utf8');

function season(slug: string, registrationDeadline: string, overrides: Partial<NewSeason> = {}) {
  return {
    name: slug.toUpperCase(),
    slug,
    startDate: '2030-06-01',
    endDate: '2030-08-30',
    registrationDeadline,
    playersPerSide: 7,
    minimumRosterSize: 7,
    ...overrides,
  } satisfies NewSeason;
}

async function setup() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await insertTenant(ctx, {
      organization: { name: 'Org A', slug: 'org-a' },
      locations: [
        { name: 'Alpha Field', address: '1 Alpha St' },
        { name: 'Beta Field', address: '2 Beta St' },
      ],
      leagues: [
        {
          name: 'Coed 7v7',
          sport: 'soccer',
          locations: ['Alpha Field', 'Beta Field'],
          division: { gender: 'coed', playersPerSide: 7, level: 'rec', ageGroup: 'adult' },
        },
        {
          name: 'Slow Pitch',
          sport: 'softball',
          locations: ['Beta Field'],
          division: defaultDivision('softball'),
        },
        {
          name: 'Draft League',
          sport: 'soccer',
          locations: ['Alpha Field'],
          status: 'draft',
          division: defaultDivision('soccer'),
        },
      ],
    });
    await insertTenant(ctx, {
      organization: { name: 'Org B', slug: 'org-b' },
      locations: [{ name: 'B Field', address: '9 B St' }],
      leagues: [
        {
          name: 'Coed 7v7',
          sport: 'soccer',
          locations: ['B Field'],
          division: defaultDivision('soccer'),
        },
      ],
    });
  });
  return t;
}

type T = Awaited<ReturnType<typeof setup>>;

async function add(
  t: T,
  orgSlug: string,
  leagueSlug: string,
  seasons: NewSeason[],
  status: 'draft' | 'published' = 'published',
): Promise<void> {
  await t.run(async (ctx) => {
    const organization = (await ctx.db
      .query('organizations')
      .withIndex('by_slug', (q) => q.eq('slug', orgSlug))
      .unique())!;
    const league = (await ctx.db
      .query('leagues')
      .withIndex('by_organizationId_and_slug', (q) =>
        q.eq('organizationId', organization._id).eq('slug', leagueSlug),
      )
      .unique())!;
    for (const next of seasons) {
      const current = (await ctx.db.get('leagues', league._id))!;
      await insertSeason(ctx, current, next, status);
    }
  });
}

const open = (t: T, orgSlug = 'org-a', sport?: 'soccer' | 'softball') =>
  t.query(api.seasons.listOpenForOrganization, { orgSlug, ...(sport && { sport }) });

describe('seasons.listOpenForOrganization', () => {
  test('returns the card fields of a published season of a published league', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [season('summer-2030', '2030-05-19')]);
    expect(await open(t)).toEqual([
      {
        name: 'SUMMER-2030',
        slug: 'summer-2030',
        startDate: '2030-06-01',
        endDate: '2030-08-30',
        registrationDeadline: '2030-05-19',
        minimumRosterSize: 7,
        isFull: false,
        teamPriceCents: 0,
        playerPriceCents: 0,
        league: {
          name: 'Coed 7v7',
          slug: 'coed-7v7',
          sportName: 'Soccer',
          divisionLabel: 'Coed · 7v7 · Rec',
          locationNames: ['Alpha Field', 'Beta Field'],
        },
      },
    ]);
  });

  test('gives a signed-out caller the prices and who pays the fee, and neither fee setting', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [
      season('priced', '2030-05-19', {
        teamPriceCents: 40000,
        playerPriceCents: 6000,
        fees: { feePercentBps: 500, feeFloorCents: 200, feeShownToPayer: true },
      }),
    ]);
    const [card] = await open(t);
    expect(card).toMatchObject({
      teamPriceCents: 40000,
      playerPriceCents: 6000,
      feeShownToPayer: true,
    });
    expect(card).not.toHaveProperty('feePercentBps');
    expect(card).not.toHaveProperty('feeFloorCents');
  });

  test('marks a season full at its maximum or with a waiting team, and not with room', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [
      season('full', '2030-05-19', { maxTeams: 2 }),
      season('waiting', '2030-05-20', { maxTeams: 4 }),
      season('room', '2030-05-21', { maxTeams: 4 }),
    ]);
    await setTeamCounts(t, {
      full: { teamCount: 2 },
      waiting: { teamCount: 2, waitlistCount: 1 },
      room: { teamCount: 2 },
    });
    expect(Object.fromEntries((await open(t)).map((card) => [card.slug, card.isFull]))).toEqual({
      full: true,
      waiting: true,
      room: false,
    });
  });

  test('carries the division label of the league', async () => {
    const t = await setup();
    await add(t, 'org-a', 'slow-pitch', [season('summer-2030', '2030-05-19')]);
    const [row] = await open(t);
    expect(row?.league.divisionLabel).toBe('Coed · 9v9 · Rec');
  });

  test('never returns a draft season or a season of a draft league', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [season('draft-season', '2030-05-30')], 'draft');
    await add(t, 'org-a', 'draft-league', [season('league-draft', '2030-05-29')]);
    await add(t, 'org-a', 'coed-7v7', [season('published', '2030-05-01')]);
    expect((await open(t)).map((row) => row.slug)).toEqual(['published']);
  });

  test("never returns another organization's season", async () => {
    const t = await setup();
    await add(t, 'org-b', 'coed-7v7', [season('b-season', '2030-05-30')]);
    await add(t, 'org-a', 'coed-7v7', [season('a-season', '2030-05-01')]);
    expect((await open(t, 'org-a')).map((row) => row.slug)).toEqual(['a-season']);
    expect((await open(t, 'org-b')).map((row) => row.slug)).toEqual(['b-season']);
  });

  test('is empty for an unknown organization and for a value that is no slug', async () => {
    const t = await setup();
    expect(await open(t, 'no-such-org')).toEqual([]);
    expect(await open(t, 'No Such')).toEqual([]);
  });

  test("with a sport, returns only that sport's seasons", async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [season('soccer-season', '2030-05-10')]);
    await add(t, 'org-a', 'slow-pitch', [season('softball-season', '2030-05-20')]);
    expect((await open(t, 'org-a', 'softball')).map((row) => row.slug)).toEqual([
      'softball-season',
    ]);
    expect((await open(t, 'org-a', 'soccer')).map((row) => row.slug)).toEqual(['soccer-season']);
    expect((await open(t)).map((row) => row.slug)).toEqual(['softball-season', 'soccer-season']);
  });

  test('returns the 50 seasons with the latest deadlines, latest first', async () => {
    const t = await setup();
    const day = (n: number) =>
      `2030-${String(1 + Math.floor((n - 1) / 28)).padStart(2, '0')}-${String(1 + ((n - 1) % 28)).padStart(2, '0')}`;
    await add(
      t,
      'org-a',
      'coed-7v7',
      Array.from({ length: 60 }, (_, i) => season(`season-${i + 1}`, day(i + 1))),
    );
    const rows = await open(t);
    expect(rows).toHaveLength(50);
    expect(rows[0]?.slug).toBe('season-60');
    expect(rows[49]?.slug).toBe('season-11');
  });

  test('reads no time, so the result stays the same as the clock moves', () => {
    const start = seasonsSource.indexOf('export const listOpenForOrganization');
    const end = seasonsSource.indexOf('\nexport const', start + 1);
    const body = seasonsSource.slice(start, end === -1 ? undefined : end);
    expect(body.length).toBeGreaterThan(0);
    expect(body).not.toMatch(/Date\.now\(|new Date\(|Date\.parse\(/);
  });
});

describe('seasons.listOpenForOrganization edge cases', () => {
  test('refuses a sport that is not one of the three', async () => {
    const t = await setup();
    await expect(
      t.query(api.seasons.listOpenForOrganization, { orgSlug: 'org-a', sport: 'cricket' as never }),
    ).rejects.toThrow();
  });

  test('is empty when the organization has no published season, and for a sport with none', async () => {
    const t = await setup();
    expect(await open(t)).toEqual([]);
    await add(t, 'org-a', 'coed-7v7', [season('only-soccer', '2030-05-19')]);
    expect(await open(t, 'org-a', 'softball')).toEqual([]);
  });

  test('never names a league of another organization when a season points at it', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [season('crossed', '2030-05-19')]);
    await t.run(async (ctx) => {
      const orgB = (await ctx.db
        .query('organizations')
        .withIndex('by_slug', (q) => q.eq('slug', 'org-b'))
        .unique())!;
      const orgBLeague = (await ctx.db
        .query('leagues')
        .withIndex('by_organizationId_and_slug', (q) =>
          q.eq('organizationId', orgB._id).eq('slug', 'coed-7v7'),
        )
        .unique())!;
      const [crossed] = await ctx.db.query('seasons').collect();
      await ctx.db.patch('seasons', crossed._id, { leagueId: orgBLeague._id });
    });
    expect(await open(t, 'org-a')).toEqual([]);
    expect(await open(t, 'org-b')).toEqual([]);
  });

  test('skips a season whose league no longer exists instead of failing the page', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [season('kept', '2030-05-01')]);
    await add(t, 'org-a', 'slow-pitch', [season('orphaned', '2030-05-30')]);
    await t.run(async (ctx) => {
      const league = (await ctx.db.query('leagues').collect()).find(
        (row) => row.slug === 'slow-pitch',
      )!;
      await ctx.db.delete('leagues', league._id);
    });
    expect((await open(t)).map((row) => row.slug)).toEqual(['kept']);
  });

  test('returns the same cards whatever the clock says, and leaves the filtering to the page', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [
      season('past-deadline', '2001-01-01', { startDate: '2001-02-01', endDate: '2001-03-01' }),
      season('future-deadline', '2099-01-01', { startDate: '2099-02-01', endDate: '2099-03-01' }),
    ]);
    vi.useFakeTimers();
    try {
      const results: string[] = [];
      for (const now of ['1990-01-01T00:00:00Z', '2030-01-01T00:00:00Z', '2200-01-01T00:00:00Z']) {
        vi.setSystemTime(new Date(now));
        results.push(JSON.stringify(await open(t)));
      }
      expect(new Set(results).size).toBe(1);
      expect((JSON.parse(results[0]) as { slug: string }[]).map((row) => row.slug)).toEqual([
        'future-deadline',
        'past-deadline',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('seasons.listOpenForOrganization with more seasons than one read holds', () => {
  const deadlineOf = (n: number) =>
    `2030-${String(1 + Math.floor((n - 1) / 28)).padStart(2, '0')}-${String(1 + ((n - 1) % 28)).padStart(2, '0')}`;
  const numbered = (prefix: string, from: number, count: number) =>
    Array.from({ length: count }, (_, i) => season(`${prefix}-${from + i}`, deadlineOf(from + i)));

  test('lists the only season of a sport when the other sports fill the read with later deadlines', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [season('early-soccer', '2030-01-01')]);
    await add(t, 'org-a', 'slow-pitch', numbered('softball', 2, 51));
    expect((await open(t, 'org-a', 'soccer')).map((row) => row.slug)).toEqual(['early-soccer']);
  });

  test("returns a sport's 50 latest deadlines, latest first, whatever order the seasons were created in", async () => {
    const t = await setup();
    const all = numbered('soccer', 1, 51);
    await add(
      t,
      'org-a',
      'coed-7v7',
      all.map((_, i) => all[(i * 7) % all.length]),
    );
    const rows = await open(t, 'org-a', 'soccer');
    expect(rows).toHaveLength(50);
    expect(rows[0]?.slug).toBe('soccer-51');
    expect(rows[49]?.slug).toBe('soccer-2');
  });

  test('without a sport, returns the 50 latest deadlines across every sport', async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', numbered('soccer', 1, 26));
    await add(t, 'org-a', 'slow-pitch', numbered('softball', 27, 25));
    const rows = await open(t);
    expect(rows).toHaveLength(50);
    expect(rows[0]?.slug).toBe('softball-51');
    expect(rows[49]?.slug).toBe('soccer-2');
  });

  test("returns another organization's later season under neither sport", async () => {
    const t = await setup();
    await add(t, 'org-a', 'coed-7v7', [season('a-soccer', '2030-01-01')]);
    await add(t, 'org-b', 'coed-7v7', [season('b-soccer', '2030-03-01')]);
    expect((await open(t, 'org-a', 'soccer')).map((row) => row.slug)).toEqual(['a-soccer']);
    expect(await open(t, 'org-a', 'softball')).toEqual([]);
  });
});
