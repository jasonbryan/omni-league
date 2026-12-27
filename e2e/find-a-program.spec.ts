import type { APIRequestContext } from '@playwright/test';
import { remoteBaseUrl } from './support/env';
import { expect, test } from './support/fixtures';
import { fetchRawHtml } from './support/raw-html';
import { dateFromToday, seedSeasons, seedTenant, type Tenant } from './support/tenant';
import { seedTournament } from './support/tournament';

test.skip(remoteBaseUrl !== undefined, 'E2E_BASE_URL is set: no local Convex backend to seed');

const PUBLIC_PAGE_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';
/** Netlify removes the spaces after the commas. */
const noSpaces = (value: string | undefined) => value?.replace(/\s+/g, '');

const SUNDAY = 'Sunday Reverse Coed 4s';
const THURSDAY = 'Thursday Night Coed 2s';
const DRAFT = 'Coed Draft Night';
const NORTH_BEACH = 'North Beach Sand Courts';
const HARBOR = 'Harbor Fields';
const ADDRESS = '3500 Sandcourt Ln, Corpus Christi, TX 78402';

const OPEN_SEASON = {
  name: 'Open Season',
  slug: 'open-season',
  startDate: dateFromToday(30),
  endDate: dateFromToday(100),
  registrationDeadline: dateFromToday(10),
};

interface Seeded {
  tenant: Tenant;
  /** The unique word in the organization's name, which finds only this tenant's leagues. */
  id: string;
}

/** Local runs only. Each test seeds its own organization, whose name holds a word no other organization has. */
async function seed(): Promise<Seeded> {
  const tenant = await seedTenant({
    name: 'Gulf Coast Sport & Social',
    cityState: 'Corpus Christi, TX',
    locations: [
      { name: NORTH_BEACH, address: ADDRESS },
      { name: HARBOR, address: '10 Harbor Rd, Corpus Christi, TX 78401' },
    ],
    leagues: [
      {
        name: SUNDAY,
        sport: 'beachVolleyball',
        locations: [NORTH_BEACH],
        division: { gender: 'coed', playersPerSide: 4, level: 'bb', ageGroup: 'adult' },
      },
      {
        name: THURSDAY,
        sport: 'beachVolleyball',
        locations: [NORTH_BEACH, HARBOR],
        division: { gender: 'coed', playersPerSide: 2, level: 'b', ageGroup: 'adult' },
      },
      { name: DRAFT, sport: 'soccer', locations: [HARBOR], status: 'draft' },
    ],
  });
  await seedSeasons(tenant, 'sunday-reverse-coed-4s', [OPEN_SEASON]);
  return { tenant, id: tenant.slug.replace(/^e2e-/, '') };
}

const url = (q: string) => `/programs?q=${encodeURIComponent(q)}`;

function resultsSection(html: string): string {
  return (
    /<section\b[^>]*aria-labelledby="results-heading"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ??
    ''
  );
}

function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resultNames(html: string): string[] {
  return [...resultsSection(html).matchAll(/<h3\b[^>]*>\s*<a\b[^>]*>([^<]*)<\/a>/g)].map(
    ([, name]) => name.trim(),
  );
}

async function raw(request: APIRequestContext, path: string) {
  const response = await fetchRawHtml(request, path);
  expect(response.status, path).toBe(200);
  return response;
}

test.describe('find a program: raw server HTML', () => {
  test('?q: the leagues of a published organization with their organization, division, and status, the count line, noindex, and the canonical /programs', async ({
    request,
  }) => {
    const { tenant, id } = await seed();
    const { headers, html } = await raw(request, url(`coed ${id}`));
    expect(noSpaces(headers['cache-control'])).toBe(noSpaces(PUBLIC_PAGE_CACHE));
    expect(resultNames(html).slice(0, 2).sort()).toEqual([SUNDAY, THURSDAY]);
    expect(resultNames(html)).not.toContain(DRAFT);

    const section = plainText(resultsSection(html));
    expect(section).toMatch(/^Results (?:\d+ programs? match|Showing the first 50)/);
    const sunday = plainText(
      resultsSection(html)
        .split('</li>')
        .find((row) => row.includes(SUNDAY)) ?? '',
    );
    expect(sunday).toContain('Coed · 4v4 · BB');
    expect(sunday).toContain(`${tenant.name} · ${NORTH_BEACH}`);
    expect(sunday).toContain('Registration open');
    expect(sunday).toContain('Open Season · closes');
    const thursday = plainText(
      resultsSection(html)
        .split('</li>')
        .find((row) => row.includes(THURSDAY)) ?? '',
    );
    expect(thursday).toContain(`${tenant.name} · ${NORTH_BEACH}, ${HARBOR}`);
    expect(thursday).toContain('No upcoming season');
    expect(html).toContain(`href="${tenant.path}/leagues/sunday-reverse-coed-4s"`);

    expect(html).toMatch(/<meta\b[^>]*name="robots"[^>]*content="noindex"/);
    const exact = await raw(request, url(id));
    expect(plainText(resultsSection(exact.html))).toContain(`2 programs match “${id}”`);
    const canonicals = [...html.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/g)].map(
      ([tag]) => /\bhref="([^"]*)"/.exec(tag)?.[1] ?? '',
    );
    expect(canonicals).toHaveLength(1);
    expect(canonicals[0].endsWith('/programs')).toBe(true);
  });
});

const FIELD = 'Larkspur Turf Center';
const FIELD_ADDRESS = '455 Larkspur Mesa Dr, Lakewood, CO 80228';

/** Names that sort before any other tenant's, so a sport view lists them among its first rows. */
const GIRLS_ROOKIES = '00 Girls Rookies';
const GIRLS_SELECT = '00 Girls Select';
const BOYS_ROOKIES = '00 Boys Rookies';
const WOMEN_ELEVEN = '00 Women Eleven';
const GIRLS_SANDS = '00 Girls Sands';

/** A test that reads live rows takes an age group no other test seeds (u10 is shared by the raw-HTML tests and `seedDivisions`), so another test's leagues never crowd or re-sort its list. */
async function seedYouth(
  ageGroup: 'u10' | 'over30' | 'over35' | 'over40' | 'over50' = 'u10',
): Promise<Tenant> {
  return seedTenant({
    name: 'Front Range Youth',
    locations: [{ name: FIELD, address: FIELD_ADDRESS }],
    leagues: [
      {
        name: GIRLS_ROOKIES,
        sport: 'soccer',
        locations: [FIELD],
        division: { gender: 'womens', playersPerSide: 7, level: 'rec', ageGroup },
      },
      {
        name: GIRLS_SELECT,
        sport: 'soccer',
        locations: [FIELD],
        division: { gender: 'womens', playersPerSide: 7, level: 'competitive', ageGroup },
      },
      {
        name: BOYS_ROOKIES,
        sport: 'soccer',
        locations: [FIELD],
        division: { gender: 'mens', playersPerSide: 7, level: 'rec', ageGroup },
      },
      {
        name: WOMEN_ELEVEN,
        sport: 'soccer',
        locations: [FIELD],
        division: {
          gender: 'womens',
          playersPerSide: 11,
          level: 'intermediate',
          ageGroup: 'adult',
        },
      },
      {
        name: GIRLS_SANDS,
        sport: 'beachVolleyball',
        locations: [FIELD],
        division: { gender: 'womens', playersPerSide: 2, level: 'a', ageGroup: 'u10' },
      },
    ],
  });
}

function filterBar(html: string): string {
  return /<form\b[^>]*aria-label="Filter programs"[^>]*>([\s\S]*?)<\/form>/.exec(html)?.[1] ?? '';
}

function currentChip(html: string): string {
  const chips = /<nav\b[^>]*aria-label="Sport"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
  return plainText(/<a\b[^>]*aria-current="page"[^>]*>([\s\S]*?)<\/a>/.exec(chips)?.[1] ?? '');
}

test.describe('find a program: sport chips and division filters, raw server HTML', () => {
  test('?sport=soccer&age=u10&gender=girls lists only the soccer U10 womens leagues, with the Soccer chip current, the pills, and the count', async ({
    request,
  }) => {
    await seedYouth();
    const { headers, html } = await raw(request, '/programs?sport=soccer&age=u10&gender=girls');
    expect(noSpaces(headers['cache-control'])).toBe(noSpaces(PUBLIC_PAGE_CACHE));
    const names = resultNames(html);
    expect(names).toEqual(expect.arrayContaining([GIRLS_ROOKIES, GIRLS_SELECT]));
    for (const other of [BOYS_ROOKIES, WOMEN_ELEVEN, GIRLS_SANDS]) {
      expect(names).not.toContain(other);
    }
    // A camp has no division, so the filters leave it listed.
    for (const row of resultsSection(html)
      .split('</li>')
      .filter((part) => part.includes('<h3') && !/>\s*Camp\s*</.test(part))) {
      expect(plainText(row)).toMatch(/Girls · \d+v\d+ · [A-Za-z]+ · U10/);
    }
    expect(currentChip(html)).toBe('Soccer');
    const bar = filterBar(html);
    const pills = /<ul\b[^>]*aria-label="Active filters"[^>]*>([\s\S]*?)<\/ul>/.exec(bar)?.[1];
    expect(plainText(pills ?? '')).toContain('Gender: Girls');
    expect(plainText(pills ?? '')).toContain('U10');
    const count = /<p\b[^>]*role="status"[^>]*>([\s\S]*?)<\/p>/.exec(bar)?.[1] ?? '';
    expect(plainText(count)).toMatch(/^\d+ of \d+ soccer programs?$/);
  });
});

const BEACH_OPEN_DIVISION = {
  gender: 'coed',
  playersPerSide: 4,
  level: 'bb',
  ageGroup: 'adult',
} as const;

const tournamentName = (id: string) => `Beach Open ${id}`;

async function seedWithTournament(): Promise<Seeded & { tournamentPath: string }> {
  const seeded = await seed();
  const tournamentPath = await seedTournament(seeded.tenant, {
    name: tournamentName(seeded.id),
    slug: 'beach-open',
    locations: [NORTH_BEACH],
    division: BEACH_OPEN_DIVISION,
    startDate: dateFromToday(40),
    endDate: dateFromToday(41),
    registrationDeadline: dateFromToday(30),
  });
  return { ...seeded, tournamentPath };
}

const rowOf = (html: string, name: string) =>
  plainText(
    resultsSection(html)
      .split('</li>')
      .find((row) => row.includes(name)) ?? '',
  );

const typeChipLinks = (html: string) =>
  [
    ...(
      /<nav\b[^>]*aria-label="Program type"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? ''
    ).matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g),
  ].map(([, attributes, name]) => ({
    name: name.trim(),
    href: /\bhref="([^"]*)"/.exec(attributes)?.[1]?.replace(/&amp;/g, '&'),
    current: attributes.includes('aria-current="page"'),
  }));

test.describe('find a program: leagues and tournaments', () => {
  test('a search finds leagues and a tournament, each with its type, and the tournament shows its dates and status', async ({
    request,
  }) => {
    const { tenant, id, tournamentPath } = await seedWithTournament();
    const { html } = await raw(request, url(id));
    expect(resultNames(html).sort()).toEqual([tournamentName(id), SUNDAY, THURSDAY].sort());
    expect(plainText(resultsSection(html))).toContain(`3 programs match “${id}”`);
    expect(rowOf(html, SUNDAY)).toContain(`${SUNDAY} League Coed`);
    expect(rowOf(html, tournamentName(id))).toContain(`${tournamentName(id)} Tournament Coed`);
    const tournament = rowOf(html, tournamentName(id));
    expect(tournament).toContain('Registration open');
    expect(tournament).toMatch(/[A-Z][a-z]{2} \d{1,2}(?: – [A-Z][a-z]{2} \d{1,2})?, \d{4}/);
    expect(tournament).toContain('closes');
    expect(html).toContain(`href="${tournamentPath}"`);
    expect(html).toContain(`href="${tenant.path}/leagues/sunday-reverse-coed-4s"`);
    expect(typeChipLinks(html)).toEqual([
      { name: 'All', href: url(id), current: true },
      { name: 'Leagues', href: `/programs?type=league&q=${id}`, current: false },
      { name: 'Tournaments', href: `/programs?type=tournament&q=${id}`, current: false },
    ]);
  });
});

// WebKit records no layout-shift entries, so the layout tests that watch them run in Chromium only.

// The start view offers Camps and Training, which leave the row when nothing of theirs matches, after the chips before them.
// The count bar is a 224px placeholder and the loaded line is a block, so only their width differs.
